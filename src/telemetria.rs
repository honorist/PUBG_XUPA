// Resume a telemetria de uma partida para os jogadores do trio.
// O arquivo bruto (5 a 30 MB) é lido evento por evento, sem montar tudo na memória, e descartado: só o resumo fica.
use crate::{dicionarios::{nome_causador, nome_item}, util::*};
use indexmap::IndexMap;
use serde::de::{DeserializeSeed, Deserializer, SeqAccess, Visitor};
use serde_json::{json, Map, Value};
use std::collections::HashMap;

pub const VERSAO_TELE: i64 = 6; // 6: bot não conta em nada; o que foi em bot fica à parte, em "bot"

// granadas arremessadas e o dano de cada tipo (bonecos de festa e sinalizadores ficam de fora)
const GRANADAS: [&str; 8] = ["Grenade", "SmokeBomb", "FlashBang", "Molotov", "C4", "BluezoneGrenade", "StickyGrenade", "DecoyGrenade"];
const PARTES: [&str; 5] = ["cabeca", "tronco", "pelvis", "braco", "perna"];

fn dano_granada(cat: &str) -> Option<&'static str> {
    Some(match cat {
        "Damage_Explosion_Grenade" => "Grenade", "Damage_Molotov" => "Molotov", "Damage_BlueZoneGrenade" => "BluezoneGrenade",
        "Damage_Explosion_C4" => "C4", "Damage_Explosion_StickyBomb" => "StickyGrenade", _ => return None,
    })
}
fn parte(razao: &str) -> Option<usize> { ["HeadShot", "TorsoShot", "PelvisShot", "ArmShot", "LegShot"].iter().position(|r| *r == razao) }
fn eh_bot(c: &Value) -> bool { txt(&c["accountId"]).starts_with("ai.") }
// itens da categoria Weapon que não são armas de verdade ficam de fora
fn eh_arma(it: &Value) -> bool { it["category"] == "Weapon" && !txt(&it["itemId"]).contains("IntegratedRepair") }
fn metros(v: &Value) -> f64 { arred(f(v) / 100.0) }
fn xy(c: &Value) -> Option<[f64; 2]> { let l = &c["location"]; l.is_object().then(|| [metros(&l["x"]), metros(&l["y"])]) }
// nome vazio na telemetria é o mesmo que sem nome
fn nome(c: &Value) -> Value { if txt(&c["name"]).is_empty() { Value::Null } else { c["name"].clone() } }
fn pos(c: &Value) -> Value { xy(c).map_or(Value::Null, |p| json!([num(p[0]), num(p[1])])) }

#[derive(Default)]
struct Arma { k: u32, d: u32, dano: f64, hs: u32, p: u32, e: u32 }
#[derive(Default)]
struct Jogador {
    armas: IndexMap<String, Arma>, kh: u32, kb: u32, pegas: u32, morto_por: Value, recebido: [f64; 3], quedas: Vec<Value>,
    levantou: IndexMap<String, u32>, levantado_por: IndexMap<String, u32>, granadas: IndexMap<String, (u32, f64)>,
    lado: [u32; 4], bot: (f64, u32, u32), pouso: Value, kp: Vec<Value>, rota: Vec<Value>, hits: [u32; 5],
}
impl Jogador {
    fn arma(&mut self, a: String) -> &mut Arma { self.armas.entry(a).or_default() }
    fn granada(&mut self, tipo: &str) -> &mut (u32, f64) { self.granadas.entry(nome_item(&format!("Item_Weapon_{tipo}_C"))).or_default() }
    fn json(self) -> Value {
        let armas: Map<String, Value> = self.armas.into_iter().map(|(n, a)| (n, json!({ "k": a.k, "d": a.d, "dano": num(arred(a.dano)), "hs": a.hs, "p": a.p, "e": a.e }))).collect();
        let granadas: Map<String, Value> = self.granadas.into_iter().map(|(n, (q, d))| (n, json!({ "n": q, "dano": num(arred(d)) }))).collect();
        let hits: Map<String, Value> = PARTES.iter().zip(self.hits).map(|(p, q)| (p.to_string(), q.into())).collect();
        let [inimigo, zona, outros] = self.recebido.map(|x| num(arred(x)));
        let [pe, um, so, so_mortos] = self.lado;
        json!({ "armas": armas, "kh": self.kh, "kb": self.kb, "pegas": self.pegas, "mortoPor": self.morto_por,
            "recebido": { "inimigo": inimigo, "zona": zona, "outros": outros }, "quedas": self.quedas,
            "levantou": self.levantou, "levantadoPor": self.levantado_por, "granadas": granadas,
            "lado": { "pe": pe, "um": um, "so": so, "soMortos": so_mortos },
            "bot": { "dano": num(arred1(self.bot.0)), "dbnos": self.bot.1, "assists": self.bot.2 },
            "pouso": self.pouso, "kp": self.kp, "rota": self.rota, "hits": hits })
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Fora { Caido, Morto }

struct Resumo<'a> {
    trio: &'a [String], t0: i64, j: IndexMap<String, Jogador>, feed: Vec<Value>, zona: Vec<Value>,
    // quem do time está fora de combate em cada momento, para saber em que situação saiu cada kill
    times: HashMap<String, Vec<String>>, fora: HashMap<String, Fora>, contas: HashMap<String, String>,
}
impl Resumo<'_> {
    fn nosso(&self, c: &Value) -> Option<String> { let n = c["name"].as_str()?; self.trio.iter().any(|t| t == n).then(|| n.to_string()) }
    fn pj(&mut self, n: &str) -> &mut Jogador { self.j.entry(n.to_string()).or_default() }
    fn seg(&self, e: &Value) -> i64 { data_ms(txt(&e["_D"])).map_or(0, |t| (arred((t - self.t0) as f64 / 1000.0) as i64).max(0)) }

    fn situacao(&mut self, nome: &str, time: &Value) {
        let outros: Vec<Option<Fora>> = self.times.get(&time.to_string()).map(|l| l.iter().filter(|n| *n != nome).map(|n| self.fora.get(n).copied()).collect()).unwrap_or_default();
        if outros.is_empty() { return; }
        let q = outros.iter().flatten().count();
        let mortos = outros.iter().all(|x| *x == Some(Fora::Morto));
        let l = &mut self.pj(nome).lado;
        if q == 0 { l[0] += 1 } else if q < outros.len() { l[1] += 1 } else { l[2] += 1; if mortos { l[3] += 1 } }
    }

    fn evento(&mut self, e: &Value) {
        let (vitima, atacante, quem) = (&e["victim"], &e["attacker"], &e["character"]);
        let zona_azul = e["damageTypeCategory"] == "Damage_BlueZone";
        match txt(&e["_T"]) {
            "LogPlayerKillV2" => {
                let fim = &e["finishDamageInfo"];
                let inf = if e["killerDamageInfo"].is_object() { &e["killerDamageInfo"] } else { fim };
                let causa = txt(&inf["damageCauserName"]);
                let a = if !causa.is_empty() { nome_causador(causa) } else if fim["damageTypeCategory"] == "Damage_BlueZone" { "Zona azul".into() } else { "?".into() };
                let k = &e["killer"];
                let (t, vb, dist, hs) = (self.seg(e), eh_bot(vitima), num(arred(f(&inf["distance"]) / 100.0)), inf["damageReason"] == "HeadShot");
                self.feed.push(json!({ "t": t, "m": nome(k), "mt": k["teamId"], "mb": eh_bot(k), "v": vitima["name"], "vt": vitima["teamId"], "vb": vb,
                    "a": a, "dist": dist, "hs": hs, "mp": pos(k), "vp": pos(vitima) }));
                if vb {
                    for id in e["assists_AccountId"].as_array().into_iter().flatten() {
                        if let Some(n) = self.contas.get(txt(id)).cloned() { self.pj(&n).bot.2 += 1; }
                    }
                }
                if let Some(n) = self.nosso(k) {
                    let p = self.pj(&n);
                    let s = p.arma(a.clone());
                    s.k += 1; if hs { s.hs += 1 }
                    if vb { p.kb += 1 } else { p.kh += 1 }
                    if !vb && vitima["teamId"] != k["teamId"] { self.situacao(&n, &k["teamId"]); }
                    let vp = pos(vitima);
                    if !vp.is_null() { self.pj(&n).kp.push(vp); }
                }
                if let Some(n) = vitima["name"].as_str() { self.fora.insert(n.into(), Fora::Morto); }
                if let Some(n) = self.nosso(vitima) {
                    self.pj(&n).morto_por = json!({ "nome": nome(k), "arma": a, "dist": dist, "bot": eh_bot(k), "t": t, "pos": pos(vitima) });
                }
            }
            "LogPlayerMakeGroggy" => {
                if let Some(n) = vitima["name"].as_str() { self.fora.insert(n.into(), Fora::Caido); }
                let causa = nome_causador(txt(&e["damageCauserName"]));
                if let Some(n) = self.nosso(atacante) {
                    if eh_bot(vitima) { self.pj(&n).bot.1 += 1 } else { self.pj(&n).arma(causa.clone()).d += 1 }
                }
                if let Some(n) = self.nosso(vitima) {
                    let q = json!({ "nome": nome(atacante), "arma": if zona_azul { "Zona azul".to_string() } else { causa }, "bot": eh_bot(atacante), "t": self.seg(e) });
                    self.pj(&n).quedas.push(q);
                }
            }
            "LogPlayerRevive" => {
                let quem_levantou = &e["reviver"];
                if let Some(n) = vitima["name"].as_str() { self.fora.remove(n); }
                if let (Some(n), Some(v)) = (self.nosso(quem_levantou), vitima["name"].as_str()) { *self.pj(&n).levantou.entry(v.into()).or_default() += 1; }
                if let (Some(n), Some(r)) = (self.nosso(vitima), quem_levantou["name"].as_str()) { *self.pj(&n).levantado_por.entry(r.into()).or_default() += 1; }
            }
            "LogPlayerUseThrowable" => {
                let id = txt(&e["weapon"]["itemId"]);
                let tipo = id.strip_prefix("Item_Weapon_").and_then(|x| x.strip_suffix("_C")).filter(|x| GRANADAS.contains(x));
                if let (Some(n), Some(tipo)) = (self.nosso(atacante), tipo) { if f(&e["common"]["isGame"]) > 0.0 { self.pj(&n).granada(tipo).0 += 1; } }
            }
            "LogPlayerTakeDamage" => {
                let (dano, cat) = (f(&e["damage"]), txt(&e["damageTypeCategory"]));
                if dano <= 0.0 { return; }
                let outro_time = atacante["teamId"] != vitima["teamId"];
                // Damage_DBNO é o sangramento de quem já caiu: não entra no dano recebido
                if let (Some(n), true) = (self.nosso(vitima), cat != "Damage_DBNO") {
                    let de = if !txt(&atacante["accountId"]).is_empty() && outro_time { 0 } else if zona_azul { 1 } else { 2 };
                    self.pj(&n).recebido[de] += dano;
                }
                let Some(n) = self.nosso(atacante) else { return };
                if !vitima.is_object() || !outro_time { return; }
                let p = self.pj(&n);
                if eh_bot(vitima) { p.bot.0 += dano; return; }
                if let Some(g) = dano_granada(cat) { p.granada(g).1 += dano; }
                p.arma(nome_causador(txt(&e["damageCauserName"]))).dano += dano;
                if cat.starts_with("Damage_Gun") { if let Some(i) = parte(txt(&e["damageReason"])) { p.hits[i] += 1; } }
            }
            // rota a cada ~10 s (inclui o avião); elapsedTime 0 é o lobby de espera
            "LogPlayerPosition" => if let (Some(n), true, Some([x, y])) = (self.nosso(quem), f(&e["elapsedTime"]) > 0.0, xy(quem)) {
                self.pj(&n).rota.push(json!([e["elapsedTime"], num(x), num(y)]));
            },
            "LogParachuteLanding" => if let (Some(n), Some([x, y])) = (self.nosso(quem), xy(quem)) {
                let t = self.seg(e);
                let p = self.pj(&n);
                if p.pouso.is_null() { p.pouso = json!([num(x), num(y), t]); }
            },
            "LogGameStatePeriodic" => {
                // zona azul (atual) e círculo branco (próxima), em metros
                let g = &e["gameState"];
                let (s, w) = (&g["safetyZonePosition"], &g["poisonGasWarningPosition"]);
                let m = |v: &Value| num(metros(v));
                self.zona.push(json!([g["elapsedTime"], m(&s["x"]), m(&s["y"]), m(&g["safetyZoneRadius"]), m(&w["x"]), m(&w["y"]), m(&g["poisonGasWarningRadius"])]));
            }
            "LogItemEquip" => if let (Some(n), true) = (self.nosso(quem), eh_arma(&e["item"])) {
                self.pj(&n).arma(nome_item(txt(&e["item"]["itemId"]))).e += 1;
            },
            "LogItemPickup" | "LogItemPickupFromLootBox" | "LogItemPickupFromCarepackage" => if let (Some(n), true) = (self.nosso(quem), eh_arma(&e["item"])) {
                let p = self.pj(&n);
                p.arma(nome_item(txt(&e["item"]["itemId"]))).p += 1;
                p.pegas += 1;
            },
            _ => {}
        }
    }
}

/// Percorre a lista de eventos entregando um de cada vez; para quando a função devolve false.
fn percorrer(bytes: &[u8], cada: impl FnMut(Value) -> bool) -> Result<(), serde_json::Error> {
    struct Lista<F>(F);
    impl<'de, F: FnMut(Value) -> bool> Visitor<'de> for Lista<F> {
        type Value = bool;
        fn expecting(&self, s: &mut std::fmt::Formatter) -> std::fmt::Result { s.write_str("lista de eventos") }
        fn visit_seq<A: SeqAccess<'de>>(mut self, mut s: A) -> Result<bool, A::Error> {
            while let Some(e) = s.next_element::<Value>()? { if !(self.0)(e) { return Ok(false); } }
            Ok(true)
        }
    }
    impl<'de, F: FnMut(Value) -> bool> DeserializeSeed<'de> for Lista<F> {
        type Value = bool;
        fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<bool, D::Error> { d.deserialize_seq(self) }
    }
    let mut parou = false;
    let mut cada = cada;
    let r = Lista(|e| { let segue = cada(e); parou = !segue; segue }).deserialize(&mut serde_json::Deserializer::from_slice(bytes));
    // parar antes do fim da lista faz o leitor reclamar do resto; isso é esperado
    if parou { Ok(()) } else { r.map(|_| ()) }
}

pub fn resumir(bytes: &[u8], trio: &[String]) -> Result<Value, Erro> {
    let falha = |_| Erro::novo(0, "telemetria ilegível");
    let (mut primeiro, mut inicio) = (None, None);
    percorrer(bytes, |e| {
        if primeiro.is_none() { primeiro = data_ms(txt(&e["_D"])); }
        if e["_T"] == "LogMatchStart" { inicio = Some(e); return false; }
        true
    }).map_err(falha)?;
    let inicio = inicio.unwrap_or(Value::Null);
    let t0 = data_ms(txt(&inicio["_D"])).or(primeiro).ok_or_else(|| Erro::novo(0, "telemetria vazia"))?;
    let mut r = Resumo { trio, t0, j: IndexMap::new(), feed: vec![], zona: vec![], times: HashMap::new(), fora: HashMap::new(), contas: HashMap::new() };
    for x in inicio["characters"].as_array().into_iter().flatten() {
        let c = if x["character"].is_object() { &x["character"] } else { x };
        if let Some(n) = c["name"].as_str() { r.times.entry(c["teamId"].to_string()).or_default().push(n.into()); }
        if let Some(n) = r.nosso(c) { r.contas.insert(txt(&c["accountId"]).into(), n); }
    }
    percorrer(bytes, |e| { r.evento(&e); true }).map_err(falha)?;
    let j: Map<String, Value> = r.j.into_iter().map(|(n, x)| (n, x.json())).collect();
    Ok(json!({ "versao": VERSAO_TELE, "mapa": inicio["mapName"], "jogadores": j, "feed": r.feed, "zona": r.zona }))
}

#[cfg(test)]
mod testes {
    use super::*;
    fn c(nome: &str, time: i64, id: &str) -> Value { json!({ "name": nome, "teamId": time, "accountId": id, "location": { "x": 100, "y": 250 } }) }
    fn kill(m: Value, v: Value) -> Value { json!({ "_T": "LogPlayerKillV2", "_D": "2026-12-12T10:00:10.000Z", "killer": m, "victim": v, "killerDamageInfo": { "damageCauserName": "WeapM24_C", "distance": 1234, "damageReason": "HeadShot" } }) }
    #[test]
    fn situacao_do_trio_e_bot() {
        let trio: Vec<String> = ["A", "B", "C"].map(String::from).to_vec();
        let (a, b, cc, x, bot) = (c("A", 1, "a"), c("B", 1, "b"), c("C", 1, "c"), c("X", 2, "x"), c("Bot", 3, "ai.1"));
        let cai = |v: &Value| json!({ "_T": "LogPlayerMakeGroggy", "_D": "2026-12-12T10:00:05.000Z", "attacker": x, "victim": v, "damageCauserName": "WeapM24_C" });
        let ev = json!([
            { "_T": "LogMatchDefinition", "_D": "2026-12-12T09:59:00.000Z" },
            { "_T": "LogMatchStart", "_D": "2026-12-12T10:00:00.000Z", "mapName": "Baltic_Main", "characters": [{ "character": a }, { "character": b }, { "character": cc }] },
            kill(a.clone(), x.clone()), kill(a.clone(), bot.clone()), cai(&b), kill(a.clone(), x.clone()), kill(x.clone(), cc.clone()), kill(a.clone(), x.clone()),
            { "_T": "LogPlayerRevive", "victim": b, "reviver": a }, kill(a.clone(), x.clone()), kill(x.clone(), b.clone()), kill(a.clone(), x.clone())
        ]);
        let r = resumir(ev.to_string().as_bytes(), &trio).unwrap();
        let j = &r["jogadores"]["A"];
        assert_eq!(j["lado"], json!({ "pe": 1, "um": 2, "so": 2, "soMortos": 1 }));
        assert_eq!((j["kh"].as_i64(), j["kb"].as_i64()), (Some(5), Some(1)));
        assert_eq!(j["levantou"]["B"], 1);
        assert_eq!((&r["feed"][0]["t"], &r["feed"][0]["dist"], &r["feed"][0]["vp"]), (&json!(10), &json!(12), &json!([1, 3])));
    }
    #[test]
    fn telemetria_estragada_da_erro() { assert!(resumir(b"[{\"_T\":", &[]).is_err()); assert!(resumir(b"[]", &[]).is_err()); }
}
