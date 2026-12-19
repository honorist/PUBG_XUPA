// Conversa com a API oficial do PUBG e guarda tudo o que baixa: a API só tem 14 dias de partidas, o cache vai acumulando.
use crate::{dicionarios::{self, nome_item}, telemetria::{resumir, VERSAO_TELE}, util::*, App};
use futures::future::{join_all, BoxFuture};
use serde_json::{json, Map, Value};
use std::{collections::{HashMap, HashSet}, path::PathBuf, sync::Arc, time::Duration};
use tokio::time::sleep;

const VERSAO_PARTIDA: i64 = 3;
const LENTO_TTL: i64 = 6 * 3600 * 1000; // conta, maestria e nível
// a telemetria some do servidor da PUBG pouco depois dos 14 dias; passado isso, não adianta tentar completar o resumo antigo
const JANELA: i64 = 21 * 24 * 3600 * 1000;

#[derive(Default)]
pub struct Progresso { rodando: bool, etapa: String, feito: usize, total: usize, avisos: Vec<String>, erro: Option<String>, fim: i64, espera: i64 }
impl Progresso {
    pub fn json(&self) -> Value {
        json!({ "rodando": self.rodando, "etapa": self.etapa, "feito": self.feito, "total": self.total, "avisos": self.avisos, "erro": self.erro, "fim": self.fim, "espera": self.espera })
    }
}

pub fn ler_chave() -> Option<String> {
    if let Some(c) = std::env::var("PUBG_API_KEY").ok().map(|c| c.trim().to_string()).filter(|c| !c.is_empty()) { return Some(c); }
    // setx grava no registro; um processo aberto antes não enxerga. Lê de lá.
    #[cfg(windows)]
    if let Ok(o) = std::process::Command::new("reg").args(["query", r"HKCU\Environment", "/v", "PUBG_API_KEY"]).output() {
        let s = String::from_utf8_lossy(&o.stdout).into_owned();
        return s.lines().find(|l| l.contains("PUBG_API_KEY")).and_then(|l| l.split_whitespace().nth(2)).map(String::from);
    }
    None
}

fn na_janela(p: &Value) -> bool { data_ms(txt(&p["data"])).is_some_and(|d| agora() - d < JANELA) }
fn precisa_partida(c: &Option<Value>) -> bool { c.as_ref().is_none_or(|c| c["versao"] != VERSAO_PARTIDA && na_janela(c)) }
fn precisa_tele(p: &Value, c: &Option<Value>) -> bool { c.as_ref().is_none_or(|c| c["versao"] != VERSAO_TELE && na_janela(p)) }

fn resumir_partida(j: &Value) -> Value {
    let a = &j["data"]["attributes"];
    let vazio = vec![];
    let inc = j["included"].as_array().unwrap_or(&vazio);
    let do_tipo = |t: &'static str| inc.iter().filter(move |it| it["type"] == t);
    let part: HashMap<&str, Value> = do_tipo("participant").map(|it| {
        let s = &it["attributes"]["stats"];
        let (ape, carro, nado) = (f(&s["walkDistance"]), f(&s["rideDistance"]), f(&s["swimDistance"]));
        (txt(&it["id"]), json!({
            "nome": s["name"], "bot": txt(&s["playerId"]).starts_with("ai."), "kills": s["kills"], "assists": s["assists"], "dbnos": s["DBNOs"],
            "dano": num(arred1(f(&s["damageDealt"]))), "headshots": s["headshotKills"], "revives": s["revives"],
            "tempoVivo": num(arred(f(&s["timeSurvived"]))), "colocacao": s["winPlace"], "maiorKill": num(arred(f(&s["longestKill"]))),
            "distancia": num(arred(ape + carro + nado)), "aPe": num(arred(ape)), "carro": num(arred(carro)), "nado": num(arred(nado)), "atropelou": num(f(&s["roadKills"])),
            "heals": s["heals"], "boosts": s["boosts"], "armasPegas": s["weaponsAcquired"], "morte": s["deathType"] }))
    }).collect();
    let mut rosters: Vec<Value> = do_tipo("roster").map(|it| json!({
        "rank": it["attributes"]["stats"]["rank"], "venceu": it["attributes"]["won"] == "true",
        "jogadores": it["relationships"]["participants"]["data"].as_array().into_iter().flatten().filter_map(|p| part.get(txt(&p["id"])).cloned()).collect::<Vec<_>>(),
    })).collect();
    rosters.sort_by_key(|r| r["rank"].as_i64().unwrap_or(i64::MAX));
    let asset = &j["data"]["relationships"]["assets"]["data"][0]["id"];
    let url = do_tipo("asset").find(|it| !asset.is_null() && it["id"] == *asset).map_or(Value::Null, |it| it["attributes"]["URL"].clone());
    json!({ "versao": VERSAO_PARTIDA, "id": j["data"]["id"], "data": a["createdAt"], "duracao": a["duration"], "modo": a["gameMode"], "mapa": a["mapName"],
        "tipo": a["matchType"], "totalTimes": rosters.len(), "jogadoresNoLobby": part.len(), "bots": part.values().filter(|p| p["bot"] == true).count(),
        "telemetria": url, "rosters": rosters })
}

impl App {
    fn arq(&self, pasta: &str, id: &str) -> PathBuf {
        let limpo: String = id.chars().filter(|c| c.is_ascii_hexdigit() || *c == '-').collect();
        self.cache.join(pasta).join(limpo + ".json")
    }
    pub fn arq_partida(&self, id: &str) -> PathBuf { self.arq("partidas", id) }
    pub fn arq_tele(&self, id: &str) -> PathBuf { self.arq("telemetria", id) }
    pub fn estado(&self) -> Map<String, Value> {
        let mut e = json!({ "ultimaAtualizacao": 0, "jogadores": {}, "lifetime": {}, "maestria": {}, "sobrevivencia": {}, "lentoEm": 0, "avisos": [] }).as_object().cloned().unwrap_or_default();
        if let Some(Value::Object(g)) = ler_json(&self.cache.join("estado.json")) { e.extend(g); }
        e
    }
    fn etapa(&self, nome: &str, total: usize) {
        let mut p = self.prog.lock().unwrap();
        (p.etapa, p.feito, p.total) = (nome.into(), 0, total);
    }

    // fila: no máximo 10 consultas por minuto (partidas e telemetria não contam)
    async fn vaga_na_fila(&self) {
        loop {
            let espera = {
                let mut c = self.chamadas.lock().unwrap();
                let t = agora();
                while c.front().is_some_and(|x| t - x > 61000) { c.pop_front(); }
                if c.len() < 10 { c.push_back(t); return; }
                61300 - (t - c[0])
            };
            self.prog.lock().unwrap().espera = (espera + 999) / 1000;
            sleep(Duration::from_millis(espera.clamp(1, 1000) as u64)).await;
        }
    }

    async fn api(&self, rota: &str) -> Result<Value, Erro> {
        let mut tentativa = 0;
        loop {
            let chave = ler_chave().ok_or_else(Erro::sem_chave)?;
            if !rota.starts_with("/matches") { self.vaga_na_fila().await; }
            self.prog.lock().unwrap().espera = 0;
            let r = self.http.get(format!("{}{rota}", self.api)).bearer_auth(chave).header("Accept", "application/vnd.api+json").send().await.map_err(Erro::rede)?;
            let st = r.status().as_u16();
            match st {
                429 if tentativa < 2 => {
                    let reset = r.headers().get("x-ratelimit-reset").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
                    let ms = if reset > 0 { (reset * 1000 - agora() + 500).clamp(1000, 120_000) } else { 60_000 };
                    sleep(Duration::from_millis(ms as u64)).await;
                    tentativa += 1;
                }
                401 => return Err(Erro::novo(401, "Chave da API recusada (401). Confira a PUBG_API_KEY.")),
                404 => return Err(Erro::novo(404, "Não encontrado na API (404).")),
                200..=299 => return serde_json::from_slice(&r.bytes().await.map_err(Erro::rede)?).map_err(|_| Erro::novo(0, "resposta ilegível da API")),
                _ => return Err(Erro::novo(st, format!("Erro da API: HTTP {st}"))),
            }
        }
    }

    pub async fn obter_partida(&self, id: &str) -> Result<Value, Erro> {
        let c = ler_json(&self.arq_partida(id));
        if !precisa_partida(&c) { return Ok(c.unwrap_or_default()); }
        match self.api(&format!("/matches/{id}")).await {
            Ok(j) => { let r = resumir_partida(&j); gravar_json(&self.arq_partida(id), &r)?; Ok(r) }
            Err(e) => c.ok_or(e), // passou dos 14 dias: fica a versão antiga, sem bots/telemetria
        }
    }

    pub async fn obter_telemetria(&self, p: &Value) -> Result<Option<Value>, Erro> {
        let arq = self.arq_tele(txt(&p["id"]));
        let c = ler_json(&arq);
        let url = txt(&p["telemetria"]);
        if !precisa_tele(p, &c) || url.is_empty() { return Ok(c); }
        match self.baixar_telemetria(url).await {
            Ok(r) => { gravar_json(&arq, &r)?; Ok(Some(r)) }
            Err(e) => c.map(Some).ok_or(e), // saiu do ar: fica a versão antiga
        }
    }
    async fn baixar_telemetria(&self, url: &str) -> Result<Value, Erro> {
        let r = self.http.get(url).send().await.map_err(Erro::rede)?;
        if !r.status().is_success() { return Err(Erro::novo(0, format!("telemetria HTTP {}", r.status().as_u16()))); }
        let (b, trio) = (r.bytes().await.map_err(Erro::rede)?, self.trio.clone());
        tokio::task::spawn_blocking(move || resumir(&b, &trio)).await.map_err(|_| Erro::novo(0, "falha ao resumir a telemetria"))?
    }

    /// Roda em lotes de n e devolve quantos falharam.
    async fn em_lotes<'a>(&'a self, itens: &'a [Value], n: usize, faz: impl Fn(&'a Value) -> BoxFuture<'a, Result<(), Erro>>) -> usize {
        let mut falhas = 0;
        for lote in itens.chunks(n) {
            falhas += join_all(lote.iter().map(&faz)).await.iter().filter(|r| r.is_err()).count();
            self.prog.lock().unwrap().feito += lote.len();
        }
        falhas
    }

    /// Guarda o resultado; falha vira aviso (404 é só "não tem"), menos a falta da chave, que para tudo.
    fn anota(&self, rotulo: String, r: Result<Value, Erro>, avisos: &mut Vec<String>, guarda: impl FnOnce(Value)) -> Result<(), Erro> {
        self.prog.lock().unwrap().feito += 1;
        match r {
            Ok(v) => guarda(v),
            Err(e) if e.msg == "SEM_CHAVE" => return Err(e),
            Err(e) if e.status == 404 => {}
            Err(e) => avisos.push(format!("{rotulo}: {}", e.msg)),
        }
        Ok(())
    }

    async fn executar(&self) -> Result<(), Erro> {
        let mut e = Value::Object(self.estado());
        let mut avisos = vec![];

        // 1) jogadores e partidas dos últimos 14 dias
        self.etapa("Buscando jogadores", 1);
        let pj = self.api(&format!("/players?filter[playerNames]={}", self.trio.join(","))).await?;
        for p in pj["data"].as_array().into_iter().flatten() {
            let nome = txt(&p["attributes"]["name"]);
            let antigas = e["jogadores"][nome]["partidas"].as_array().cloned().unwrap_or_default();
            let mut vistas = HashSet::new();
            let partidas: Vec<Value> = p["relationships"]["matches"]["data"].as_array().into_iter().flatten().map(|m| m["id"].clone()).chain(antigas)
                .filter(|id| vistas.insert(txt(id).to_string())).collect();
            e["jogadores"][nome] = json!({ "id": p["id"], "partidas": partidas });
        }
        for n in &self.trio {
            if !pj["data"].as_array().into_iter().flatten().any(|p| p["attributes"]["name"] == n.as_str()) { avisos.push(format!("Jogador não encontrado: {n}")); }
        }
        let ids: Vec<(String, String)> = e["jogadores"].as_object().into_iter().flatten().filter(|(n, _)| self.trio.contains(n)).map(|(n, j)| (n.clone(), txt(&j["id"]).to_string())).collect();

        // 2) dados que mudam devagar: no máximo a cada 6 h
        if agora() - e["lentoEm"].as_i64().unwrap_or(0) > LENTO_TTL {
            self.etapa("Conta, armas e nível (devagar por causa do limite da API)", ids.len() * 3);
            for (n, id) in &ids {
                let r = self.api(&format!("/players/{id}/seasons/lifetime")).await;
                self.anota(format!("Total da conta de {n}"), r, &mut avisos, |j| e["lifetime"][n] = j["data"]["attributes"]["gameModeStats"].clone())?;
                let r = self.api(&format!("/players/{id}/weapon_mastery")).await;
                self.anota(format!("Armas de {n}"), r, &mut avisos, |j| e["maestria"][n] = maestria(&j["data"]["attributes"]["weaponSummaries"]))?;
                let r = self.api(&format!("/players/{id}/survival_mastery")).await;
                self.anota(format!("Nível de {n}"), r, &mut avisos, |j| {
                    let s = &j["data"]["attributes"];
                    e["sobrevivencia"][n] = json!({ "nivel": s["level"], "tier": s["tier"], "xp": s["xp"], "partidas": s["totalMatchesPlayed"] });
                })?;
            }
            e["lentoEm"] = agora().into();
        }

        // 3) partidas novas (e as antigas sem bots/telemetria, se ainda estiverem nos 14 dias)
        let mut vistas = HashSet::new();
        let todas: Vec<Value> = e["jogadores"].as_object().into_iter().flatten().flat_map(|(_, j)| j["partidas"].as_array().cloned().unwrap_or_default())
            .filter(|id| vistas.insert(txt(id).to_string())).collect();
        let faltam: Vec<Value> = todas.iter().filter(|id| precisa_partida(&ler_json(&self.arq_partida(txt(id))))).cloned().collect();
        self.etapa("Baixando partidas", faltam.len());
        let falhas = self.em_lotes(&faltam, 6, |id| Box::pin(async move { self.obter_partida(txt(id)).await.map(|_| ()) })).await;
        if falhas > 0 { avisos.push(format!("{falhas} partida(s) já saíram dos 14 dias da API: ficam sem bots e armas.")); }

        // 4) telemetria das partidas que ainda não têm resumo
        let sem_tele: Vec<Value> = todas.iter().filter_map(|id| ler_json(&self.arq_partida(txt(id))))
            .filter(|p| !txt(&p["telemetria"]).is_empty() && precisa_tele(p, &ler_json(&self.arq_tele(txt(&p["id"])))))
            .map(|p| json!({ "id": p["id"], "data": p["data"], "telemetria": p["telemetria"] })).collect();
        self.etapa("Baixando telemetria (armas, bots, quem matou)", sem_tele.len());
        let falhas = self.em_lotes(&sem_tele, 3, |p| Box::pin(async move { self.obter_telemetria(p).await.map(|_| ()) })).await;
        if falhas > 0 { avisos.push(format!("{falhas} telemetria(s) não baixaram; tento de novo no próximo Atualizar.")); }

        e["ultimaAtualizacao"] = agora().into();
        e["avisos"] = json!(avisos);
        gravar_json(&self.cache.join("estado.json"), &e)?;
        self.prog.lock().unwrap().avisos = avisos;
        Ok(())
    }

    /// Começa a atualização em segundo plano; devolve false se já tem uma rodando.
    pub fn iniciar_atualizacao(self: &Arc<Self>) -> bool {
        {
            let mut p = self.prog.lock().unwrap();
            if p.rodando { return false; }
            *p = Progresso { rodando: true, etapa: "Começando".into(), fim: p.fim, ..Default::default() };
        }
        let app = self.clone();
        tokio::spawn(async move {
            // em tarefa própria: se algo quebrar no meio, o "rodando" ainda é desligado
            let a = app.clone();
            let r = tokio::spawn(async move { dicionarios::carregar(&a.http, &a.cache).await; a.executar().await }).await;
            let mut p = app.prog.lock().unwrap_or_else(|e| e.into_inner());
            p.erro = match r { Ok(Ok(())) => None, Ok(Err(e)) => Some(e.msg), Err(_) => Some("A atualização parou por um erro interno.".into()) };
            p.rodando = false;
            p.espera = 0;
            p.fim = agora();
        });
        true
    }
}

fn maestria(ws: &Value) -> Value {
    let mut l: Vec<Value> = ws.as_object().into_iter().flatten().map(|(cod, w)| {
        let s = if w["OfficialStatsTotal"].is_object() { &w["OfficialStatsTotal"] } else { &w["StatsTotal"] };
        let n = |k: &str| num(f(&s[k]));
        let maior = if f(&s["LongestKill"]) != 0.0 { f(&s["LongestKill"]) } else { f(&s["LongestDefeat"]) };
        json!({ "arma": nome_item(cod), "nivel": w["LevelCurrent"], "xp": w["XPTotal"], "kills": n("Kills"), "derrubadas": n("Groggies"),
            "dano": num(arred(f(&s["DamagePlayer"]))), "hs": n("HeadShots"), "maiorKill": num(arred(maior)), "maisKillsPartida": n("MostKillsInAGame"),
            "medalhas": w["Medals"].as_array().map_or(0, Vec::len) })
    }).filter(|w| ["kills", "dano", "xp"].iter().any(|k| f(&w[*k]) != 0.0)).collect();
    l.sort_by(|a, b| f(&b["kills"]).total_cmp(&f(&a["kills"])));
    Value::Array(l)
}
