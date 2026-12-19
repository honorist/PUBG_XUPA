// Nomes legíveis de armas e itens, pelos dicionários públicos da PUBG (repositório pubg/api-assets).
// Baixa uma vez e guarda em cache/dicionarios; se não conseguir, limpa o código (WeapM24_C -> M24).
use crate::util::gravar;
use indexmap::IndexMap;
use regex::Regex;
use std::{fs, path::Path, sync::{LazyLock, RwLock}, time::Duration};

const BASE: &str = "https://raw.githubusercontent.com/pubg/api-assets/master/dictionaries/telemetry/";
const EXTRA: [(&str, &str); 4] = [("Item_Weapon_FAMASG2_C", "FAMAS"), ("Item_Weapon_RPD_C", "RPD"), ("PlayerMale_A_C", "Soco"), ("PlayerFemale_A_C", "Soco")];
type Dic = IndexMap<String, String>;
static CAUSADOR: LazyLock<RwLock<Dic>> = LazyLock::new(Default::default);
static ITEM: LazyLock<RwLock<Dic>> = LazyLock::new(Default::default);
static PREFIXO: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^Item_Weapon_|^Weap|^Proj").unwrap());
static SUFIXO: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"_C(_[0-9]+)?$").unwrap());

pub async fn carregar(http: &reqwest::Client, cache: &Path) {
    let pasta = cache.join("dicionarios");
    let _ = fs::create_dir_all(&pasta);
    for (rel, nome, dic) in [("damageCauserName.json", "damageCauserName.json", &CAUSADOR), ("item/itemId.json", "itemId.json", &ITEM)] {
        let arq = pasta.join(nome);
        let nova = fs::metadata(&arq).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|i| i < Duration::from_secs(7 * 24 * 3600));
        if !nova {
            if let Ok(r) = http.get(format!("{BASE}{rel}")).send().await {
                if r.status().is_success() {
                    // só troca o arquivo se o que veio for um dicionário de verdade
                    if let Ok(b) = r.bytes().await { if serde_json::from_slice::<Dic>(&b).is_ok() { let _ = gravar(&arq, &b); } }
                }
            }
        }
        if let Some(d) = fs::read(&arq).ok().and_then(|b| serde_json::from_slice::<Dic>(&b).ok()) { *dic.write().unwrap() = d; }
    }
}

fn limpar(codigo: &str) -> String {
    let c = if codigo.is_empty() { "?" } else { codigo };
    let c = PREFIXO.replace(c, "");
    SUFIXO.replace(&c, "").replace('_', " ")
}
fn extra(c: &str) -> Option<String> { EXTRA.iter().find(|(id, _)| *id == c).map(|(_, n)| n.to_string()) }
fn no_dic(dic: &RwLock<Dic>, c: &str) -> Option<String> { dic.read().unwrap().get(c).filter(|n| !n.is_empty()).cloned() }
pub fn nome_causador(c: &str) -> String { extra(c).or_else(|| no_dic(&CAUSADOR, c)).or_else(|| no_dic(&ITEM, c)).unwrap_or_else(|| limpar(c)) }
pub fn nome_item(c: &str) -> String { extra(c).or_else(|| no_dic(&ITEM, c)).unwrap_or_else(|| limpar(c)) }

/// Caminho contrário: nome legível -> códigos de item (para achar a imagem da arma).
pub fn ids_do_nome(nome: &str) -> Vec<String> {
    let mut ids: Vec<String> = EXTRA.iter().filter(|(_, n)| *n == nome).map(|(id, _)| id.to_string()).collect();
    ids.extend(ITEM.read().unwrap().iter().filter(|(_, n)| *n == nome).map(|(id, _)| id.clone()));
    ids.extend(CAUSADOR.read().unwrap().iter().filter(|(_, n)| *n == nome).map(|(id, _)| match id.strip_prefix("Weap") { Some(r) => format!("Item_Weapon_{r}"), None => id.clone() }));
    let mut vistos = std::collections::HashSet::new();
    ids.retain(|id| id.starts_with("Item_") && vistos.insert(id.clone()));
    ids
}

#[cfg(test)]
mod testes {
    use super::limpar;
    #[test]
    fn limpa_codigos() {
        assert_eq!(limpar("WeapM24_C"), "M24");
        assert_eq!(limpar("Item_Weapon_Foo_Bar_C"), "Foo Bar");
        assert_eq!(limpar("ProjGrenade_C_12"), "Grenade");
        assert_eq!(limpar(""), "?");
    }
}
