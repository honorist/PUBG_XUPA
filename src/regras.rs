// Regras do MVP: pontuação editável pela aba Regras, com senha.
// A senha vem da variável SENHA_REGRAS (o código é público, ela nunca fica aqui). Sem a variável, ninguém edita.
use crate::{util::*, App};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};

const PONTOS_PADRAO: [(&str, i64); 8] = [("kill", 100), ("umFora", 25), ("sozinho", 50), ("dano", 50), ("assist", 40), ("revive", 40), ("derrubada", 30), ("vitoria", 500)];
const ERROS_MAX: usize = 5;
const ERROS_JANELA: i64 = 15 * 60 * 1000;

fn senha() -> Option<String> { std::env::var("SENHA_REGRAS").ok().filter(|s| !s.is_empty()) }
fn resumo(s: &str) -> [u8; 32] { Sha256::digest(s.trim().as_bytes()).into() }

impl App {
    pub fn regras(&self) -> Value {
        let g = ler_json(&self.cache.join("regras.json")).unwrap_or_default();
        let mut pontos: Map<String, Value> = PONTOS_PADRAO.iter().map(|(k, v)| (k.to_string(), (*v).into())).collect();
        if let Some(p) = g["pontos"].as_object() { pontos.extend(p.clone()); }
        json!({ "pontos": pontos, "alteradoEm": g["alteradoEm"], "podeEditar": senha().is_some() })
    }

    pub fn salvar_regras(&self, ip: &str, corpo: &[u8]) -> Result<(u16, Value), Erro> {
        let erro = |st, m: &str| Ok((st, json!({ "erro": m })));
        let Some(certa) = senha() else { return erro(403, "Edição desligada: falta a variável SENHA_REGRAS no servidor.") };
        let b: Value = serde_json::from_slice(corpo).unwrap_or_default();
        let t = agora();
        {
            let mut erros = self.erros.lock().unwrap();
            erros.retain(|_, l| { l.retain(|x| t - *x < ERROS_JANELA); !l.is_empty() });
            if erros.get(ip).is_some_and(|l| l.len() >= ERROS_MAX) { return erro(429, "Muitas senhas erradas. Tente de novo em 15 minutos."); }
            // compara os resumos inteiros, sem parar no primeiro byte diferente
            let dif = resumo(txt(&b["senha"])).iter().zip(resumo(&certa)).fold(0u8, |d, (x, y)| d | (x ^ y));
            if dif != 0 {
                erros.entry(ip.into()).or_default().push(t);
                return erro(401, "Senha errada.");
            }
            erros.remove(ip);
        }
        let mut pontos = Map::new();
        for (k, _) in PONTOS_PADRAO {
            match b["pontos"][k].as_f64() {
                Some(n) if (0.0..=1000.0).contains(&n) => pontos.insert(k.into(), num(n)),
                _ => return erro(400, "Cada pontuação precisa ser um número de 0 a 1000."),
            };
        }
        gravar_json(&self.cache.join("regras.json"), &json!({ "pontos": pontos, "alteradoEm": t }))?;
        Ok((200, self.regras()))
    }
}
