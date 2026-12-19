// Ajudantes: leitura e gravação de JSON, relógio e contas iguais às do JavaScript.
use serde_json::Value;
use std::{fs, path::Path, sync::atomic::{AtomicU64, Ordering}, time::{SystemTime, UNIX_EPOCH}};

pub static VAZIO: Value = Value::Null;
/// Sobe a cada gravação no cache; diz se a resposta pronta de /api/dados ainda vale.
pub static GERACAO: AtomicU64 = AtomicU64::new(1);
static TEMP: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone)]
pub struct Erro { pub status: u16, pub msg: String }
impl Erro {
    pub fn novo(status: u16, msg: impl Into<String>) -> Self { Erro { status, msg: msg.into() } }
    pub fn sem_chave() -> Self { Erro::novo(0, "SEM_CHAVE") }
    pub fn rede(e: reqwest::Error) -> Self { Erro::novo(0, format!("falha de rede: {}", e.without_url())) }
}
impl From<std::io::Error> for Erro { fn from(e: std::io::Error) -> Self { Erro::novo(0, format!("falha no disco: {e}")) } }

pub fn agora() -> i64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0) }
pub fn data_ms(iso: &str) -> Option<i64> { chrono::DateTime::parse_from_rfc3339(iso).ok().map(|d| d.timestamp_millis()) }

pub fn ler_json(arq: &Path) -> Option<Value> { serde_json::from_slice(&fs::read(arq).ok()?).ok() }
/// Grava num arquivo ao lado e troca de nome: se o servidor cair no meio, o arquivo antigo continua inteiro.
pub fn gravar(arq: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let tmp = arq.with_extension(format!("tmp{}", TEMP.fetch_add(1, Ordering::Relaxed)));
    fs::write(&tmp, bytes)?;
    fs::rename(&tmp, arq)
}
pub fn gravar_json(arq: &Path, v: &Value) -> std::io::Result<()> {
    gravar(arq, v.to_string().as_bytes())?;
    GERACAO.fetch_add(1, Ordering::SeqCst);
    Ok(())
}

pub fn f(v: &Value) -> f64 { v.as_f64().unwrap_or(0.0) }
/// Math.round do JavaScript (meio sempre para cima).
pub fn arred(x: f64) -> f64 { (x + 0.5).floor() }
pub fn arred1(x: f64) -> f64 { arred(x * 10.0) / 10.0 }
/// Número sem ".0" quando é inteiro.
pub fn num(x: f64) -> Value {
    if x.fract() == 0.0 && x.abs() < 9e15 { Value::from(x as i64) } else { Value::from(x) }
}
pub fn txt(v: &Value) -> &str { v.as_str().unwrap_or("") }
