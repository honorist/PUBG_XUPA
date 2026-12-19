// PUBG Status: servidor local que conversa com a API oficial do PUBG.
// A chave fica só aqui (variável PUBG_API_KEY); o navegador nunca a vê.
// Guarda tudo o que baixa: a API só tem 14 dias de partidas, o cache vai acumulando o histórico.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');
const { carregarDicionarios, nomeItem, idsDoNome } = require('./dicionarios');
const { baixarTelemetria, resumirTelemetria, VERSAO_TELE } = require('./telemetria');

const RAIZ = __dirname;
const CONFIG = JSON.parse(fs.readFileSync(path.join(RAIZ, 'config.json'), 'utf8'));
const TRIO = CONFIG.jogadores;
// no Railway o cache fica num volume (CACHE_DIR); no PC, na pasta do app
const CACHE = process.env.CACHE_DIR || path.join(RAIZ, 'cache');
const C_PARTIDAS = path.join(CACHE, 'partidas');
const C_TELE = path.join(CACHE, 'telemetria');
fs.mkdirSync(C_PARTIDAS, { recursive: true });
fs.mkdirSync(C_TELE, { recursive: true });
const C_MAPAS = path.join(CACHE, 'mapas');
const C_ARMAS = path.join(CACHE, 'armas');
fs.mkdirSync(C_ARMAS, { recursive: true });
fs.mkdirSync(C_MAPAS, { recursive: true });
// imagens oficiais dos mapas (pubg/api-assets) e o tamanho de cada mapa em metros
const MAPA_IMG = { Baltic_Main: 'Erangel_Main_Low_Res', Erangel_Main: 'Erangel_Main_Low_Res', Desert_Main: 'Miramar_Main_Low_Res',
  Savage_Main: 'Sanhok_Main_Low_Res', DihorOtok_Main: 'Vikendi_Main_Low_Res', Summerland_Main: 'Karakin_Main_Low_Res',
  Chimera_Main: 'Paramo_Main_Low_Res', Heaven_Main: 'Haven_Main_Low_Res', Tiger_Main: 'Taego_Main_Low_Res',
  Kiki_Main: 'Deston_Main_Low_Res', Neon_Main: 'Rondo_Main_No_Text_Low_Res', Range_Main: 'Camp_Jackal_Main_Low_Res' };

const API = 'https://api.pubg.com/shards/' + CONFIG.shard;
const SEASONS_TTL = 24 * 3600 * 1000;
const LENTO_TTL = 6 * 3600 * 1000;     // lifetime, maestria, sobrevivência e ranked
const VERSAO_PARTIDA = 3;
// a telemetria some do servidor da PUBG pouco depois dos 14 dias; passado isso, não adianta tentar completar o resumo antigo
const JANELA = 21 * 24 * 3600 * 1000;
const naJanela = p => Date.now() - Date.parse(p.data) < JANELA;
const precisaPartida = c => !c || (c.versao !== VERSAO_PARTIDA && naJanela(c));
const precisaTele = (p, c) => !c || (c.versao !== VERSAO_TELE && naJanela(p));

const sleep = ms => new Promise(r => setTimeout(r, ms));

function lerChave() {
  if (process.env.PUBG_API_KEY) return process.env.PUBG_API_KEY.trim();
  // setx grava no registro; um processo aberto antes não enxerga. Lê de lá.
  try {
    const out = execSync('reg query HKCU\\Environment /v PUBG_API_KEY', { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    const m = out.match(/PUBG_API_KEY\s+REG_\w+\s+(.+)/);
    if (m) return m[1].trim();
  } catch (_) { /* sem chave */ }
  return null;
}

function lerJson(arq, padrao) {
  try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch (_) { return padrao; }
}
const gravarJson = (arq, obj) => fs.writeFileSync(arq, JSON.stringify(obj));

class ErroApi extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}

// ---------- progresso da atualização (a página consulta a cada segundo) ----------
const prog = { rodando: false, etapa: '', feito: 0, total: 0, avisos: [], erro: null, fim: 0 };
const etapa = (txt, total = 0) => { prog.etapa = txt; prog.feito = 0; prog.total = total; };

// ---------- fila: no máximo 10 consultas por minuto (partidas e telemetria não contam) ----------
const chamadas = [];
async function vagaNaFila() {
  for (;;) {
    const agora = Date.now();
    while (chamadas.length && agora - chamadas[0] > 61000) chamadas.shift();
    if (chamadas.length < 10) { chamadas.push(agora); return; }
    const espera = 61000 - (agora - chamadas[0]) + 300;
    prog.espera = Math.ceil(espera / 1000);
    await sleep(Math.min(espera, 1000));
  }
}

async function api(rota, tentativa = 0) {
  const chave = lerChave();
  if (!chave) throw new ErroApi(0, 'SEM_CHAVE');
  const limitada = !rota.startsWith('/matches');
  if (limitada) await vagaNaFila();
  prog.espera = 0;
  const r = await fetch(API + rota, { headers: { Authorization: 'Bearer ' + chave, Accept: 'application/vnd.api+json' } });
  if (r.status === 429 && tentativa < 2) {
    const reset = Number(r.headers.get('x-ratelimit-reset')) || 0;
    await sleep(reset ? Math.max(1000, reset * 1000 - Date.now() + 500) : 60000);
    return api(rota, tentativa + 1);
  }
  if (r.status === 401) throw new ErroApi(401, 'Chave da API recusada (401). Confira a PUBG_API_KEY.');
  if (r.status === 404) throw new ErroApi(404, 'Não encontrado na API (404).');
  if (!r.ok) throw new ErroApi(r.status, 'Erro da API: HTTP ' + r.status);
  return r.json();
}

// ---------- partidas ----------
function resumirPartida(j) {
  const a = j.data.attributes;
  const part = {};
  for (const it of j.included || []) {
    if (it.type !== 'participant') continue;
    const s = it.attributes.stats;
    part[it.id] = {
      nome: s.name, bot: String(s.playerId || '').startsWith('ai.'), kills: s.kills, assists: s.assists, dbnos: s.DBNOs,
      dano: Math.round(s.damageDealt * 10) / 10, headshots: s.headshotKills, revives: s.revives,
      tempoVivo: Math.round(s.timeSurvived), colocacao: s.winPlace, maiorKill: Math.round(s.longestKill),
      distancia: Math.round((s.walkDistance || 0) + (s.rideDistance || 0) + (s.swimDistance || 0)),
      aPe: Math.round(s.walkDistance || 0), carro: Math.round(s.rideDistance || 0), nado: Math.round(s.swimDistance || 0), atropelou: s.roadKills || 0,
      heals: s.heals, boosts: s.boosts, armasPegas: s.weaponsAcquired, morte: s.deathType,
    };
  }
  const rosters = (j.included || []).filter(it => it.type === 'roster').map(it => ({
    rank: it.attributes.stats.rank, venceu: it.attributes.won === 'true',
    jogadores: it.relationships.participants.data.map(p => part[p.id]).filter(Boolean),
  })).sort((x, y) => x.rank - y.rank);
  const assetId = j.data.relationships?.assets?.data?.[0]?.id;
  const asset = (j.included || []).find(it => it.type === 'asset' && it.id === assetId);
  const todos = Object.values(part);
  return {
    versao: VERSAO_PARTIDA, id: j.data.id, data: a.createdAt, duracao: a.duration, modo: a.gameMode, mapa: a.mapName,
    tipo: a.matchType, totalTimes: rosters.length, jogadoresNoLobby: todos.length, bots: todos.filter(p => p.bot).length,
    telemetria: asset?.attributes?.URL || null, rosters,
  };
}

const arqPartida = id => path.join(C_PARTIDAS, id.replace(/[^a-f0-9-]/gi, '') + '.json');
const arqTele = id => path.join(C_TELE, id.replace(/[^a-f0-9-]/gi, '') + '.json');

async function obterPartida(id, { forcar = false } = {}) {
  const c = lerJson(arqPartida(id), null);
  if (!precisaPartida(c) && !forcar) return c;
  try {
    const resumo = resumirPartida(await api('/matches/' + encodeURIComponent(id)));
    gravarJson(arqPartida(id), resumo);
    return resumo;
  } catch (e) {
    if (c) return c;          // passou dos 14 dias: fica a versão antiga, sem bots/telemetria
    throw e;
  }
}

async function obterTelemetria(p) {
  const c = lerJson(arqTele(p.id), null);
  if (!precisaTele(p, c)) return c;
  if (c && !p.telemetria) return c;
  if (!p.telemetria) return null;
  let r;
  try { r = resumirTelemetria(await baixarTelemetria(p.telemetria), TRIO); }
  catch (e) { if (c) return c; throw e; }       // saiu do ar: fica a versão antiga
  gravarJson(arqTele(p.id), r);
  return r;
}

async function emLotes(itens, n, fn) {
  const saida = [];
  for (let i = 0; i < itens.length; i += n) {
    saida.push(...await Promise.all(itens.slice(i, i + n).map(x => fn(x).catch(e => ({ erro: e.message, id: x })))));
    prog.feito = Math.min(prog.total, i + n);
  }
  return saida;
}

// ---------- estado ----------
const ARQ_ESTADO = path.join(CACHE, 'estado.json');
const estado = () => Object.assign({ ultimaAtualizacao: 0, jogadores: {}, temporada: null, seasonsEm: 0, stats: {}, ranked: {},
  lifetime: {}, maestria: {}, sobrevivencia: {}, lentoEm: 0, avisos: [] }, lerJson(ARQ_ESTADO, {}));

async function executarAtualizacao() {
  const e = estado();
  const avisos = [];
  const tenta = async (rotulo, fn) => { try { await fn(); } catch (err) { if (err.message === 'SEM_CHAVE') throw err; if (err.status !== 404) avisos.push(rotulo + ': ' + err.message); } prog.feito++; };

  // 1) jogadores e partidas dos últimos 14 dias
  etapa('Buscando jogadores', 1);
  const pj = await api('/players?filter[playerNames]=' + TRIO.map(encodeURIComponent).join(','));
  for (const p of pj.data) {
    const nome = p.attributes.name;
    const ant = e.jogadores[nome] || { partidas: [] };
    e.jogadores[nome] = { id: p.id, partidas: [...new Set([...p.relationships.matches.data.map(m => m.id), ...ant.partidas])] };
  }
  for (const n of TRIO) if (!pj.data.find(p => p.attributes.name === n)) avisos.push('Jogador não encontrado: ' + n);
  const ids = Object.entries(e.jogadores).filter(([n]) => TRIO.includes(n)).map(([n, j]) => [n, j.id]);

  // 2) temporada atual e estatísticas dela
  if (!e.temporada || Date.now() - e.seasonsEm > SEASONS_TTL) {
    const s = await api('/seasons');
    e.temporada = s.data.find(x => x.attributes.isCurrentSeason)?.id || null;
    e.seasonsEm = Date.now();
  }
  if (e.temporada) {
    etapa('Temporada atual', ids.length);
    for (const [n, id] of ids) await tenta('Temporada de ' + n, async () => { e.stats[n] = (await api(`/players/${id}/seasons/${e.temporada}`)).data.attributes.gameModeStats; });
  }

  // 3) dados que mudam devagar: no máximo a cada 6 h
  if (Date.now() - e.lentoEm > LENTO_TTL) {
    etapa('Conta, armas e nível (devagar por causa do limite da API)', ids.length * 4);
    for (const [n, id] of ids) {
      await tenta('Total da conta de ' + n, async () => { e.lifetime[n] = (await api(`/players/${id}/seasons/lifetime`)).data.attributes.gameModeStats; });
      await tenta('Armas de ' + n, async () => {
        const ws = (await api(`/players/${id}/weapon_mastery`)).data.attributes.weaponSummaries || {};
        e.maestria[n] = Object.entries(ws).map(([cod, w]) => {
          const s = w.OfficialStatsTotal || w.StatsTotal || {};
          return { arma: nomeItem(cod), nivel: w.LevelCurrent, xp: w.XPTotal, kills: s.Kills || 0, derrubadas: s.Groggies || 0,
            dano: Math.round(s.DamagePlayer || 0), hs: s.HeadShots || 0, maiorKill: Math.round(s.LongestKill || s.LongestDefeat || 0),
            maisKillsPartida: s.MostKillsInAGame || 0, medalhas: (w.Medals || []).length };
        }).filter(w => w.kills || w.dano || w.xp).sort((a, b) => b.kills - a.kills);
      });
      await tenta('Nível de ' + n, async () => {
        const s = (await api(`/players/${id}/survival_mastery`)).data.attributes;
        e.sobrevivencia[n] = { nivel: s.level, tier: s.tier, xp: s.xp, partidas: s.totalMatchesPlayed };
      });
      if (e.temporada) await tenta('Ranked de ' + n, async () => { e.ranked[n] = (await api(`/players/${id}/seasons/${e.temporada}/ranked`)).data.attributes.rankedGameModeStats; });
    }
    e.lentoEm = Date.now();
  }

  // 4) partidas novas (e as antigas sem bots/telemetria, se ainda estiverem nos 14 dias)
  const todas = [...new Set(Object.values(e.jogadores).flatMap(j => j.partidas))];
  const faltam = todas.filter(id => precisaPartida(lerJson(arqPartida(id), null)));
  etapa('Baixando partidas', faltam.length);
  const rp = await emLotes(faltam, 6, id => obterPartida(id));
  const semV2 = rp.filter(r => r.erro).length;
  if (semV2) avisos.push(semV2 + ' partida(s) já saíram dos 14 dias da API: ficam sem bots e armas.');

  // 5) telemetria das partidas que ainda não têm resumo
  const semTele = todas.map(id => lerJson(arqPartida(id), null)).filter(p => p?.telemetria && precisaTele(p, lerJson(arqTele(p.id), null)));
  etapa('Baixando telemetria (armas, bots, quem matou)', semTele.length);
  const rt = await emLotes(semTele, 3, obterTelemetria);
  const falhaT = rt.filter(r => r?.erro).length;
  if (falhaT) avisos.push(falhaT + ' telemetria(s) não baixaram; tento de novo no próximo Atualizar.');

  e.ultimaAtualizacao = Date.now();
  e.avisos = avisos;
  gravarJson(ARQ_ESTADO, e);
  prog.avisos = avisos;
}

function iniciarAtualizacao() {
  if (prog.rodando) return false;
  Object.assign(prog, { rodando: true, etapa: 'Começando', feito: 0, total: 0, avisos: [], erro: null, espera: 0 });
  carregarDicionarios(CACHE)
    .then(executarAtualizacao)
    .catch(err => { prog.erro = err.message === 'SEM_CHAVE' ? 'SEM_CHAVE' : err.message; })
    .finally(() => { prog.rodando = false; prog.fim = Date.now(); });
  return true;
}

// ---------- regras do MVP: pontuação editável pela aba Regras, com senha ----------
// A senha vem da variável SENHA_REGRAS (o código é público, ela nunca fica aqui). Sem a variável, ninguém edita.
const ARQ_REGRAS = path.join(CACHE, 'regras.json');
const PONTOS_PADRAO = { kill: 100, umFora: 25, sozinho: 50, dano: 50, assist: 40, revive: 40, derrubada: 30 };
function regras() {
  const g = lerJson(ARQ_REGRAS, {});
  return { pontos: { ...PONTOS_PADRAO, ...g.pontos }, alteradoEm: g.alteradoEm || null, podeEditar: !!process.env.SENHA_REGRAS };
}
const erros = new Map();                // ip -> horários das senhas erradas
const ERROS_MAX = 5, ERROS_JANELA = 15 * 60 * 1000;
function lerCorpo(req) {
  return new Promise((ok, falha) => {
    let s = '';
    req.on('data', c => { s += c; if (s.length > 4000) { falha(new Error('corpo grande demais')); req.destroy(); } });
    req.on('end', () => { try { ok(JSON.parse(s)); } catch (_) { ok(null); } });
    req.on('error', falha);
  });
}
async function salvarRegras(req) {
  if (!process.env.SENHA_REGRAS) return [403, { erro: 'Edição desligada: falta a variável SENHA_REGRAS no servidor.' }];
  const ip = String(req.headers['x-real-ip'] || req.socket.remoteAddress), agora = Date.now();
  const recentes = (erros.get(ip) || []).filter(t => agora - t < ERROS_JANELA);
  if (recentes.length >= ERROS_MAX) return [429, { erro: 'Muitas senhas erradas. Tente de novo em 15 minutos.' }];
  const b = await lerCorpo(req);
  const h = x => crypto.createHash('sha256').update(String(x ?? '').trim()).digest();
  if (!crypto.timingSafeEqual(h(b?.senha), h(process.env.SENHA_REGRAS))) {
    erros.set(ip, [...recentes, agora]);
    return [401, { erro: 'Senha errada.' }];
  }
  erros.delete(ip);
  const pontos = {};
  for (const k of Object.keys(PONTOS_PADRAO)) {
    const n = b.pontos?.[k];
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1000) return [400, { erro: 'Cada pontuação precisa ser um número de 0 a 1000.' }];
    pontos[k] = n;
  }
  gravarJson(ARQ_REGRAS, { pontos, alteradoEm: agora });
  return [200, regras()];
}

// ---------- dados para a página ----------
// Bot nunca conta: os números ficam só com humanos e killsBot guarda as kills de bot (null sem telemetria).
// O cache continua com o total da API; a separação é feita aqui, na saída. Kills, headshots e distância saem do feed
// (todas as partidas); dano, derrubadas e assistências, do resumo novo da telemetria (semBot diz se ele existe).
function separarBots(x, tel) {
  if (!tel?.feed) return { ...x, killsBot: null, semBot: false };
  const minhas = tel.feed.filter(f => f.m === x.nome), bots = minhas.filter(f => f.vb), b = tel.jogadores?.[x.nome]?.bot;
  const killsBot = Math.min(x.kills, bots.length), menos = (a, q) => Math.max(0, a - (q || 0));
  return { ...x, kills: x.kills - killsBot, killsBot, semBot: !!b, headshots: menos(x.headshots, bots.filter(f => f.hs).length),
    maiorKill: killsBot ? Math.max(0, ...minhas.filter(f => !f.vb).map(f => f.dist)) : x.maiorKill,
    dano: Math.round(menos(x.dano, b?.dano) * 10) / 10, dbnos: menos(x.dbnos, b?.dbnos), assists: menos(x.assists, b?.assists) };
}
function armasSemBots(armas, nome, feed) {
  return Object.fromEntries(Object.entries(armas).map(([a, s]) => {
    const bots = (feed || []).filter(f => f.m === nome && f.vb && f.a === a), kb = Math.min(s.k, bots.length);
    return [a, { ...s, k: s.k - kb, kb, hs: Math.max(0, s.hs - bots.filter(f => f.hs).length) }];
  }));
}
// Uma linha por partida com os jogadores do trio que estavam nela (e a telemetria resumida deles).
function montarDados() {
  const e = estado();
  const partidas = [];
  for (const f of fs.readdirSync(C_PARTIDAS)) {
    const p = lerJson(path.join(C_PARTIDAS, f), null);
    if (!p) continue;
    const tel = lerJson(arqTele(p.id), null);
    const j = {};
    for (const r of p.rosters) {
      const nossos = r.jogadores.filter(x => TRIO.includes(x.nome)).map(x => x.nome);
      for (const x of r.jogadores) {
        if (!TRIO.includes(x.nome)) continue;
        const t = tel?.jogadores?.[x.nome];
        j[x.nome] = { ...separarBots(x, tel), colocacao: r.rank, venceu: r.venceu, comTrio: nossos,
          tel: t ? { armas: armasSemBots(t.armas, x.nome, tel.feed), kh: t.kh, kb: t.kb, pegas: t.pegas, mortoPor: t.mortoPor, pouso: t.pouso || null, kp: t.kp || [], hits: t.hits || null,
            recebido: t.recebido || null, quedas: t.quedas || null, levantou: t.levantou || null, levantadoPor: t.levantadoPor || null, granadas: t.granadas || null, lado: t.lado || null } : null };
      }
    }
    if (!Object.keys(j).length) continue;
    partidas.push({ id: p.id, data: p.data, modo: p.modo, mapa: p.mapa, tipo: p.tipo, totalTimes: p.totalTimes, duracao: p.duracao,
      lobby: p.jogadoresNoLobby ?? null, bots: p.bots ?? null, temTele: !!tel, j });
  }
  partidas.sort((a, b) => b.data.localeCompare(a.data));
  return {
    temChave: !!lerChave(), jogadores: TRIO, ultimaAtualizacao: e.ultimaAtualizacao, temporada: e.temporada,
    stats: e.stats, ranked: e.ranked, lifetime: e.lifetime, maestria: e.maestria, sobrevivencia: e.sobrevivencia,
    lentoEm: e.lentoEm, regras: regras(), partidas, avisos: e.avisos || [],
  };
}

// ---------- HTTP ----------
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
function enviar(res, status, corpo, tipo = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': tipo, 'Cache-Control': 'no-store' });
  res.end(typeof corpo === 'string' || Buffer.isBuffer(corpo) ? corpo : JSON.stringify(corpo));
}

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'GET' && (url.pathname === '/' || /^\/[\w-]+\.(html|js|css)$/.test(url.pathname))) {
      const arq = path.join(RAIZ, 'public', url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
      if (fs.existsSync(arq)) return enviar(res, 200, fs.readFileSync(arq), TIPOS[path.extname(arq)]);
    }
    const mg = url.pathname.match(/^\/guia\/([\w-]+)\.jpg$/);
    if (req.method === 'GET' && mg) {
      const arq = path.join(RAIZ, 'public', 'guia', mg[1] + '.jpg');
      if (fs.existsSync(arq)) {
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=604800' });
        return res.end(fs.readFileSync(arq));
      }
    }
    const mm = url.pathname.match(/^\/mapa\/(\w+)\.png$/);
    if (mm && MAPA_IMG[mm[1]]) {
      const arq = path.join(C_MAPAS, MAPA_IMG[mm[1]] + '.png');
      if (!fs.existsSync(arq)) {
        const r = await fetch('https://raw.githubusercontent.com/pubg/api-assets/master/Assets/Maps/' + MAPA_IMG[mm[1]] + '.png');
        if (!r.ok) return enviar(res, 404, { erro: 'mapa indisponível' });
        fs.writeFileSync(arq, Buffer.from(await r.arrayBuffer()));
      }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=604800' });
      return res.end(fs.readFileSync(arq));
    }
    // imagem da arma (arte do pubg/api-assets): procura uma vez e guarda, inclusive quando não existe
    const ma = url.pathname.match(/^\/arma\/(.+)\.png$/);
    if (ma) {
      const nome = decodeURIComponent(ma[1]);
      const arq = path.join(C_ARMAS, nome.replace(/[^\w.-]+/g, '_') + '.png');
      if (!fs.existsSync(arq) && !fs.existsSync(arq + '.nao')) {
        const base = 'https://raw.githubusercontent.com/pubg/api-assets/master/Assets/';
        const tentativas = [];
        for (const id of idsDoNome(nome)) for (const pasta of ['Item/Weapon/Main', 'Item/Weapon/Handgun', 'Item/Weapon/Melee', 'Item/Equipment/Throwable'])
          tentativas.push(base + pasta + '/' + id + '_h.png', base + pasta + '/' + id + '.png');
        let ok = false;
        for (const u of tentativas) {
          const r = await fetch(u).catch(() => null);
          if (r?.ok) { fs.writeFileSync(arq, Buffer.from(await r.arrayBuffer())); ok = true; break; }
        }
        if (!ok) fs.writeFileSync(arq + '.nao', '');
      }
      if (!fs.existsSync(arq)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=604800' });
      return res.end(fs.readFileSync(arq));
    }
    if (url.pathname === '/api/dados' && req.method === 'GET') return enviar(res, 200, montarDados());
    if (url.pathname === '/api/regras' && req.method === 'POST') return enviar(res, ...await salvarRegras(req));
    if (url.pathname === '/api/atualizar' && req.method === 'POST') {
      if (!lerChave()) return enviar(res, 400, { erro: 'SEM_CHAVE' });
      return enviar(res, 200, { iniciado: iniciarAtualizacao() });
    }
    if (url.pathname === '/api/progresso' && req.method === 'GET') return enviar(res, 200, prog);
    const m = url.pathname.match(/^\/api\/partida\/([a-f0-9-]{36})$/i);
    if (m && req.method === 'GET') {
      await carregarDicionarios(CACHE);
      const p = await obterPartida(m[1]);
      let tel = null;
      try { tel = await obterTelemetria(p); } catch (_) { /* sem telemetria */ }
      const rotas = tel?.jogadores ? Object.fromEntries(Object.entries(tel.jogadores).map(([n, x]) => [n, { rota: x.rota || [], pouso: x.pouso, kp: x.kp, morte: x.mortoPor }])) : null;
      const rosters = p.rosters.map(r => ({ ...r, jogadores: r.jogadores.map(x => separarBots(x, tel)) }));
      return enviar(res, 200, { ...p, rosters, feed: tel?.feed || null, rotas, zona: tel?.zona || null });
    }
    enviar(res, 404, { erro: 'rota inexistente' });
  } catch (err) {
    if (err.message === 'SEM_CHAVE') return enviar(res, 400, { erro: 'SEM_CHAVE' });
    enviar(res, 502, { erro: err.message });
  }
});

// no Railway a porta vem de PORT e precisa ouvir em todas as interfaces; no PC, só localhost
const PORTA = Number(process.env.PORT) || CONFIG.porta;
carregarDicionarios(CACHE).catch(() => {});
servidor.listen(PORTA, process.env.PORT ? '0.0.0.0' : '127.0.0.1', () => {
  console.log('PUBG Status na porta ' + PORTA + (lerChave() ? '' : '  (sem PUBG_API_KEY configurada)'));
});
