// Monta o que a página lê. Bot nunca conta: os números ficam só com humanos e killsBot guarda as kills de bot (null sem telemetria).
// O cache continua com o total da API; a separação é feita aqui, na saída. Kills, headshots e distância saem do feed
// (todas as partidas); dano, derrubadas e assistências, do resumo novo da telemetria (semBot diz se ele existe).
use crate::{coleta::ler_chave, util::*, App};
use serde_json::{json, Map, Value};
use std::fs;

fn menos(a: &Value, q: f64) -> f64 { (f(a) - q).max(0.0) }

pub fn separar_bots(x: &Value, tel: Option<&Value>) -> Value {
    let mut r = x.clone();
    let Some(feed) = tel.and_then(|t| t["feed"].as_array()) else {
        r["killsBot"] = Value::Null;
        r["semBot"] = false.into();
        return r;
    };
    let minhas = || feed.iter().filter(|k| !x["nome"].is_null() && k["m"] == x["nome"]);
    let bots = || minhas().filter(|k| k["vb"] == true);
    let b = tel.map_or(&VAZIO, |t| &t["jogadores"][txt(&x["nome"])]["bot"]);
    let kills_bot = f(&x["kills"]).min(bots().count() as f64);
    r["kills"] = num(f(&x["kills"]) - kills_bot);
    r["killsBot"] = num(kills_bot);
    r["semBot"] = b.is_object().into();
    r["headshots"] = num(menos(&x["headshots"], bots().filter(|k| k["hs"] == true).count() as f64));
    if kills_bot > 0.0 { r["maiorKill"] = num(minhas().filter(|k| k["vb"] != true).map(|k| f(&k["dist"])).fold(0.0, f64::max)); }
    r["dano"] = num(arred1(menos(&x["dano"], f(&b["dano"]))));
    r["dbnos"] = num(menos(&x["dbnos"], f(&b["dbnos"])));
    r["assists"] = num(menos(&x["assists"], f(&b["assists"])));
    r
}

fn armas_sem_bots(armas: &Value, nome: &str, feed: &Value) -> Value {
    Value::Object(armas.as_object().into_iter().flatten().map(|(a, s)| {
        let bots = || feed.as_array().into_iter().flatten().filter(|k| k["m"] == nome && k["vb"] == true && k["a"] == a.as_str());
        let kb = f(&s["k"]).min(bots().count() as f64);
        let mut r = s.clone();
        r["k"] = num(f(&s["k"]) - kb);
        r["kb"] = num(kb);
        r["hs"] = num(menos(&s["hs"], bots().filter(|k| k["hs"] == true).count() as f64));
        (a.clone(), r)
    }).collect())
}

impl App {
    /// Uma linha por partida com os jogadores do trio que estavam nela (e a telemetria resumida deles).
    pub fn montar_dados(&self) -> Result<Value, Erro> {
        let e = self.estado();
        let mut arqs: Vec<_> = fs::read_dir(self.cache.join("partidas"))?.flatten().map(|d| d.path()).filter(|p| p.extension().is_some_and(|x| x == "json")).collect();
        arqs.sort();
        let nosso = |x: &Value| self.trio.iter().any(|n| x["nome"] == n.as_str());
        let mut partidas = vec![];
        for arq in arqs {
            let Some(p) = ler_json(&arq) else { continue };
            let tel = ler_json(&self.arq_tele(txt(&p["id"])));
            let mut j = Map::new();
            for r in p["rosters"].as_array().into_iter().flatten() {
                let js = || r["jogadores"].as_array().into_iter().flatten().filter(|x| nosso(x));
                let com: Vec<&Value> = js().map(|x| &x["nome"]).collect();
                for x in js() {
                    let nome = txt(&x["nome"]);
                    let mut l = separar_bots(x, tel.as_ref());
                    l["colocacao"] = r["rank"].clone();
                    l["venceu"] = r["venceu"].clone();
                    l["comTrio"] = json!(com);
                    let t = tel.as_ref().map_or(&VAZIO, |t| &t["jogadores"][nome]);
                    l["tel"] = if t.is_object() {
                        let mut s = Map::new();
                        s.insert("armas".into(), armas_sem_bots(&t["armas"], nome, tel.as_ref().map_or(&VAZIO, |t| &t["feed"])));
                        for k in ["kh", "kb", "pegas", "mortoPor", "pouso", "kp", "hits", "recebido", "quedas", "levantou", "levantadoPor", "granadas", "lado"] {
                            s.insert(k.into(), if k == "kp" && t[k].is_null() { json!([]) } else { t[k].clone() });
                        }
                        Value::Object(s)
                    } else { Value::Null };
                    j.insert(nome.into(), l);
                }
            }
            if j.is_empty() { continue; }
            partidas.push(json!({ "id": p["id"], "data": p["data"], "modo": p["modo"], "mapa": p["mapa"], "tipo": p["tipo"], "totalTimes": p["totalTimes"], "duracao": p["duracao"],
                "lobby": p["jogadoresNoLobby"], "bots": p["bots"], "temTele": tel.is_some(), "j": j }));
        }
        partidas.sort_by(|a, b| txt(&b["data"]).cmp(txt(&a["data"])));
        Ok(json!({ "temChave": ler_chave().is_some(), "jogadores": self.trio, "ultimaAtualizacao": e["ultimaAtualizacao"], "lifetime": e["lifetime"], "maestria": e["maestria"],
            "sobrevivencia": e["sobrevivencia"], "lentoEm": e["lentoEm"], "regras": self.regras(), "partidas": partidas, "avisos": e["avisos"] }))
    }

    /// Uma partida inteira: todos os times, o feed, as rotas do trio e a zona.
    pub async fn partida(&self, id: &str) -> Result<Value, Erro> {
        let mut p = self.obter_partida(id).await?;
        let tel = self.obter_telemetria(&p).await.ok().flatten();
        for r in p["rosters"].as_array_mut().into_iter().flatten() {
            for x in r["jogadores"].as_array_mut().into_iter().flatten() { *x = separar_bots(x, tel.as_ref()); }
        }
        let t = tel.as_ref().unwrap_or(&VAZIO);
        p["feed"] = t["feed"].clone();
        p["rotas"] = t["jogadores"].as_object().map_or(Value::Null, |j| Value::Object(j.iter().map(|(n, x)| (n.clone(),
            json!({ "rota": if x["rota"].is_null() { json!([]) } else { x["rota"].clone() }, "pouso": x["pouso"], "kp": x["kp"], "morte": x["mortoPor"] }))).collect()));
        p["zona"] = t["zona"].clone();
        Ok(p)
    }
}
