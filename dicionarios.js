// Nomes legíveis de armas e itens, pelos dicionários públicos da PUBG (repositório pubg/api-assets).
// Baixa uma vez e guarda em cache/dicionarios; se não conseguir, limpa o código (WeapM24_C -> M24).
const fs = require('fs');
const path = require('path');

const BASE = 'https://raw.githubusercontent.com/pubg/api-assets/master/dictionaries/telemetry/';
const ARQS = { causer: 'damageCauserName.json', item: 'item/itemId.json' };
const EXTRA = { Item_Weapon_FAMASG2_C: 'FAMAS', Item_Weapon_RPD_C: 'RPD', PlayerMale_A_C: 'Soco', PlayerFemale_A_C: 'Soco' };

let dic = { causer: {}, item: {} };

async function carregarDicionarios(pastaCache) {
  const pasta = path.join(pastaCache, 'dicionarios');
  fs.mkdirSync(pasta, { recursive: true });
  for (const [k, rel] of Object.entries(ARQS)) {
    const arq = path.join(pasta, path.basename(rel));
    const idade = fs.existsSync(arq) ? Date.now() - fs.statSync(arq).mtimeMs : Infinity;
    if (idade > 7 * 24 * 3600 * 1000) {
      try {
        const r = await fetch(BASE + rel);
        if (r.ok) fs.writeFileSync(arq, await r.text());
      } catch (_) { /* fica com o que tiver */ }
    }
    try { dic[k] = JSON.parse(fs.readFileSync(arq, 'utf8')); } catch (_) { dic[k] = {}; }
  }
}

function limpar(codigo) {
  return String(codigo || '?').replace(/^Item_Weapon_|^Weap|^Proj/, '').replace(/_C(_\d+)?$/, '').replace(/_/g, ' ');
}
const nomeCausador = c => EXTRA[c] || dic.causer[c] || dic.item[c] || limpar(c);
const nomeItem = i => EXTRA[i] || dic.item[i] || limpar(i);

// caminho contrário: nome legível -> códigos de item (para achar a imagem da arma)
function idsDoNome(nome) {
  const ids = Object.entries(EXTRA).filter(([, n]) => n === nome).map(([id]) => id);
  for (const [id, n] of Object.entries(dic.item)) if (n === nome) ids.push(id);
  for (const [id, n] of Object.entries(dic.causer)) if (n === nome) ids.push(id.replace(/^Weap/, 'Item_Weapon_'));
  return [...new Set(ids)].filter(id => id.startsWith('Item_'));
}

module.exports = { carregarDicionarios, nomeCausador, nomeItem, idsDoNome };
