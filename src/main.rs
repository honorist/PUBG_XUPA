// PUBG XUPA: servidor que conversa com a API oficial do PUBG e entrega a página.
// A chave fica só aqui (variável PUBG_API_KEY); o navegador nunca a vê.
mod coleta;
mod dados;
mod dicionarios;
mod regras;
mod telemetria;
mod util;

use axum::{body::{Body, Bytes}, extract::{ConnectInfo, DefaultBodyLimit, Path as Rota, State}, http::{header, HeaderMap, StatusCode}, response::{IntoResponse, Response}, routing::{get, post}, Router};
use serde_json::{json, Value};
use std::{collections::{HashMap, VecDeque}, fs, net::SocketAddr, path::{Path, PathBuf}, sync::{atomic::Ordering, Arc, LazyLock, Mutex}, time::Duration};
use util::*;

pub struct App {
    publico: PathBuf,
    cache: PathBuf,
    trio: Vec<String>,
    api: String,
    http: reqwest::Client,
    prog: Mutex<coleta::Progresso>,
    chamadas: Mutex<VecDeque<i64>>,
    erros: Mutex<HashMap<String, Vec<i64>>>, // ip -> horários das senhas erradas
    pronto: Mutex<Option<(u64, Bytes)>>,     // /api/dados já montado, e de qual geração do cache
}
type Estado = State<Arc<App>>;

const ASSETS: &str = "https://raw.githubusercontent.com/pubg/api-assets/master/Assets/";
const SEMANA: &str = "public, max-age=604800";
static FORA_DO_NOME: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new(r"[^A-Za-z0-9_.-]+").unwrap());

// imagens oficiais dos mapas (pubg/api-assets)
fn imagem_do_mapa(m: &str) -> Option<&'static str> {
    Some(match m {
        "Baltic_Main" | "Erangel_Main" => "Erangel_Main_Low_Res",
        "Desert_Main" => "Miramar_Main_Low_Res",
        "Savage_Main" => "Sanhok_Main_Low_Res",
        "DihorOtok_Main" => "Vikendi_Main_Low_Res",
        "Summerland_Main" => "Karakin_Main_Low_Res",
        "Chimera_Main" => "Paramo_Main_Low_Res",
        "Heaven_Main" => "Haven_Main_Low_Res",
        "Tiger_Main" => "Taego_Main_Low_Res",
        "Kiki_Main" => "Deston_Main_Low_Res",
        "Neon_Main" => "Rondo_Main_No_Text_Low_Res",
        "Range_Main" => "Camp_Jackal_Main_Low_Res",
        _ => return None,
    })
}

fn corpo(status: u16, tipo: &str, guarda: &str, b: impl Into<Body>) -> Response {
    let st = StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    (st, [(header::CONTENT_TYPE, tipo), (header::CACHE_CONTROL, guarda)], b.into()).into_response()
}
fn json_resp(status: u16, v: &Value) -> Response { corpo(status, "application/json; charset=utf-8", "no-store", v.to_string()) }
fn nao_existe() -> Response { json_resp(404, &json!({ "erro": "rota inexistente" })) }
impl IntoResponse for Erro {
    fn into_response(self) -> Response { json_resp(if self.msg == "SEM_CHAVE" { 400 } else { 502 }, &json!({ "erro": self.msg })) }
}

/// Arquivo da pasta public: nome simples, sem pasta nem "..".
fn arquivo(base: &Path, nome: &str, guarda: &str) -> Response {
    let (miolo, ext) = nome.rsplit_once('.').unwrap_or((nome, ""));
    let tipo = match ext {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "webmanifest" => "application/manifest+json; charset=utf-8",
        "png" => "image/png",
        "jpg" => "image/jpeg",
        _ => return nao_existe(),
    };
    if miolo.is_empty() || !miolo.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') { return nao_existe(); }
    fs::read(base.join(nome)).map_or_else(|_| nao_existe(), |b| corpo(200, tipo, guarda, b))
}
async fn inicio(State(a): Estado) -> Response { arquivo(&a.publico, "index.html", "no-cache") }
async fn estatico(State(a): Estado, Rota(nome): Rota<String>) -> Response { arquivo(&a.publico, &nome, "no-cache") }
async fn guia(State(a): Estado, Rota(nome): Rota<String>) -> Response { arquivo(&a.publico.join("guia"), &nome, SEMANA) }
async fn miniatura(State(a): Estado, Rota(nome): Rota<String>) -> Response { arquivo(&a.publico.join("mapas-mini"), &nome, SEMANA) }

async fn baixar(a: &App, url: &str) -> Option<Bytes> {
    let r = a.http.get(url).send().await.ok().filter(|r| r.status().is_success())?;
    r.bytes().await.ok()
}
async fn mapa(State(a): Estado, Rota(nome): Rota<String>) -> Response {
    let Some(img) = nome.strip_suffix(".png").and_then(imagem_do_mapa) else { return nao_existe() };
    let arq = a.cache.join("mapas").join(format!("{img}.png"));
    if !arq.exists() {
        let Some(b) = baixar(&a, &format!("{ASSETS}Maps/{img}.png")).await else { return json_resp(404, &json!({ "erro": "mapa indisponível" })) };
        let _ = gravar(&arq, &b);
    }
    fs::read(&arq).map_or_else(|_| nao_existe(), |b| corpo(200, "image/png", SEMANA, b))
}
// imagem da arma (arte do pubg/api-assets): procura uma vez e guarda, inclusive quando não existe
async fn arma(State(a): Estado, Rota(nome): Rota<String>) -> Response {
    let sem_imagem = || StatusCode::NOT_FOUND.into_response();
    let Some(nome) = nome.strip_suffix(".png") else { return nao_existe() };
    let (pasta, limpo) = (a.cache.join("armas"), FORA_DO_NOME.replace_all(nome, "_"));
    let (arq, nao) = (pasta.join(format!("{limpo}.png")), pasta.join(format!("{limpo}.png.nao")));
    if !arq.exists() && !nao.exists() {
        let ids = dicionarios::ids_do_nome(nome);
        if ids.is_empty() { return sem_imagem(); } // nome que o jogo não tem: nem procura nem guarda
        let mut achou = false;
        'busca: for id in ids {
            for p in ["Item/Weapon/Main", "Item/Weapon/Handgun", "Item/Weapon/Melee", "Item/Equipment/Throwable"] {
                for fim in ["_h.png", ".png"] {
                    if let Some(b) = baixar(&a, &format!("{ASSETS}{p}/{id}{fim}")).await {
                        let _ = gravar(&arq, &b);
                        achou = true;
                        break 'busca;
                    }
                }
            }
        }
        if !achou { let _ = fs::write(&nao, ""); }
    }
    fs::read(&arq).map_or_else(|_| sem_imagem(), |b| corpo(200, "image/png", SEMANA, b))
}

async fn api_dados(State(a): Estado) -> Result<Response, Erro> {
    let g = GERACAO.load(Ordering::SeqCst);
    let guardado = a.pronto.lock().unwrap().clone().filter(|(x, _)| *x == g);
    let b = match guardado {
        Some((_, b)) => b,
        None => {
            let app = a.clone();
            let b = tokio::task::spawn_blocking(move || app.montar_dados().map(|v| Bytes::from(v.to_string()))).await.map_err(|_| Erro::novo(0, "falha ao montar os dados"))??;
            *a.pronto.lock().unwrap() = Some((g, b.clone()));
            b
        }
    };
    Ok(corpo(200, "application/json; charset=utf-8", "no-store", b))
}
async fn api_partida(State(a): Estado, Rota(id): Rota<String>) -> Result<Response, Erro> {
    if id.len() != 36 || !id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') { return Ok(nao_existe()); }
    Ok(json_resp(200, &a.partida(&id).await?))
}
async fn api_atualizar(State(a): Estado) -> Result<Response, Erro> {
    coleta::ler_chave().ok_or_else(Erro::sem_chave)?;
    Ok(json_resp(200, &json!({ "iniciado": a.iniciar_atualizacao() })))
}
async fn api_progresso(State(a): Estado) -> Response {
    let v = a.prog.lock().unwrap().json();
    json_resp(200, &v)
}
async fn api_regras(State(a): Estado, ConnectInfo(de): ConnectInfo<SocketAddr>, h: HeaderMap, b: Bytes) -> Result<Response, Erro> {
    let ip = h.get("x-real-ip").and_then(|v| v.to_str().ok()).map_or_else(|| de.ip().to_string(), String::from);
    let (st, v) = a.salvar_regras(&ip, &b)?;
    Ok(json_resp(st, &v))
}

#[cfg(unix)]
async fn parar() {
    let mut t = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("sinal de parada");
    tokio::select! { _ = t.recv() => {}, _ = tokio::signal::ctrl_c() => {} }
}
#[cfg(not(unix))]
async fn parar() { let _ = tokio::signal::ctrl_c().await; }

#[tokio::main]
async fn main() {
    let raiz = PathBuf::from(std::env::var("RAIZ").unwrap_or_else(|_| ".".into()));
    let cfg = ler_json(&raiz.join("config.json")).expect("config.json não encontrado ou inválido");
    // no Railway o cache fica num volume (CACHE_DIR); no PC, na pasta do app
    let cache = std::env::var("CACHE_DIR").map_or_else(|_| raiz.join("cache"), PathBuf::from);
    for p in ["partidas", "telemetria", "mapas", "armas"] { fs::create_dir_all(cache.join(p)).expect("não consegui criar o cache"); }
    let app = Arc::new(App {
        publico: raiz.join("public"),
        cache,
        trio: cfg["jogadores"].as_array().into_iter().flatten().map(|n| txt(n).to_string()).collect(),
        api: format!("https://api.pubg.com/shards/{}", txt(&cfg["shard"])),
        http: reqwest::Client::builder().connect_timeout(Duration::from_secs(15)).timeout(Duration::from_secs(180)).build().expect("cliente HTTP"),
        prog: Default::default(),
        chamadas: Default::default(),
        erros: Default::default(),
        pronto: Default::default(),
    });
    // espera os nomes das armas antes de atender, mas não trava a subida se o GitHub estiver fora
    let _ = tokio::time::timeout(Duration::from_secs(20), dicionarios::carregar(&app.http, &app.cache)).await;

    let rotas = Router::new()
        .route("/", get(inicio))
        .route("/{arq}", get(estatico))
        .route("/guia/{arq}", get(guia))
        .route("/mapas-mini/{arq}", get(miniatura))
        .route("/mapa/{arq}", get(mapa))
        .route("/arma/{arq}", get(arma))
        .route("/api/dados", get(api_dados))
        .route("/api/partida/{id}", get(api_partida))
        .route("/api/progresso", get(api_progresso))
        .route("/api/atualizar", post(api_atualizar))
        .route("/api/regras", post(api_regras))
        .fallback(|| async { nao_existe() })
        .layer(DefaultBodyLimit::max(4000))
        .layer(tower_http::compression::CompressionLayer::new())
        .with_state(app);

    // no Railway a porta vem de PORT e precisa ouvir em todas as interfaces; no PC, só localhost
    let onde = match std::env::var("PORT").ok().and_then(|p| p.parse::<u16>().ok()) {
        Some(p) => SocketAddr::from(([0, 0, 0, 0], p)),
        None => SocketAddr::from(([127, 0, 0, 1], cfg["porta"].as_u64().unwrap_or(8089) as u16)),
    };
    let ouvir = tokio::net::TcpListener::bind(onde).await.expect("porta ocupada");
    println!("PUBG XUPA na porta {}{}", onde.port(), if coleta::ler_chave().is_some() { "" } else { "  (sem PUBG_API_KEY configurada)" });
    axum::serve(ouvir, rotas.into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(parar()).await.expect("servidor parou");
}
