// PUBG Status do trio: página. Os dados vêm do servidor local (/api/dados), que guarda tudo no cache.
const MAPAS = { Baltic_Main: 'Erangel', Erangel_Main: 'Erangel', Desert_Main: 'Miramar', Savage_Main: 'Sanhok',
  DihorOtok_Main: 'Vikendi', Summerland_Main: 'Karakin', Chimera_Main: 'Paramo', Heaven_Main: 'Haven',
  Tiger_Main: 'Taego', Kiki_Main: 'Deston', Neon_Main: 'Rondo', Range_Main: 'Camp Jackal', Hacienda_M_Main: 'Hacienda' };
const CORES = ['var(--j0)', 'var(--j1)', 'var(--j2)'];
const ABAS = ['geral', 'partidas', 'armas', 'mapa', 'dia', 'mvp', 'regras', 'guia'];
const PERIODOS = [[7, '7 dias'], [30, '30 dias'], [180, '6 meses'], [0, 'Tudo']];
const CRITERIOS = [['k', 'Kills'], ['d', 'Derrubadas'], ['dano', 'Dano'], ['p', 'Mais pegas'], ['e', 'Mais equipadas']];

let dados = null, carregadoEm = 0, aba = 'mvp', partidaAtual = null, filtroDia = 'todos', periodo = 0;
let selJog = null, selModo = 'todos', selMapas = null, criterio = 'k', feedTodo = false;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// mapa fora da lista vira nome legível: "PillarCompound_Main" -> "Pillar Compound"
const mapa = m => MAPAS[m] || String(m || '').replace(/_Main$/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
const modo = m => String(m || '').replace('-fpp', ' FPP').replace(/^tdm/, 'TDM').replace(/^./, c => c.toUpperCase());
const tempo = s => { s = Math.round(s || 0); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const dataBR = iso => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const horaBR = iso => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const fmt = (n, d = 0) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (a, b) => b ? a / b * 100 : 0;
const cor = nome => CORES[dados.jogadores.indexOf(nome)] || 'var(--fraco)';
const ponto = n => `<span class="ponto" style="background:${cor(n)}"></span>`;
// kill de bot não soma: aparece ao lado, "7 (+2 bots)"
const maisBot = (b, d = 0) => Number((b || 0).toFixed(d)) ? ` <span class="bk">(+${fmt(b, d)} ${b === 1 ? 'bot' : 'bots'})</span>` : '';
const comBot = (k, b) => fmt(k) + maisBot(b);
const somaDe = (lista, k) => lista.reduce((s, x) => s + (x[k] || 0), 0);
const MIN_PARTIDAS_DIA = 5;             // menos que isso, o dia não conta vitória
const plural = (n, s, p) => n + ' ' + (n === 1 ? s : p);
const diaBR = iso => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }); // AAAA-MM-DD

// ---------- dados derivados ----------
const noPeriodo = p => !periodo || Date.now() - Date.parse(p.data) <= periodo * 864e5;
// filtro de formação, um só para o app inteiro: tudo, os três juntos ou exatamente uma dupla
function formacoes() {
  const J = dados.jogadores, f = [{ id: 'todos', rot: aba === 'dia' ? 'Tudo (trio e duplas)' : 'Tudo', nomes: J }, { id: 'trio', rot: 'Trio', nomes: J }];
  for (let a = 0; a < J.length; a++) for (let b = a + 1; b < J.length; b++) f.push({ id: J[a] + '+' + J[b], rot: J[a] + ' + ' + J[b], nomes: [J[a], J[b]] });
  return f;
}
const formacao = () => formacoes().find(f => f.id === filtroDia) || formacoes()[0];
const naFormacao = p => {
  const f = formacao();
  if (f.id === 'todos') return true;
  const time = Object.values(p.j).find(x => x.comTrio.length >= 2)?.comTrio || [];
  return time.length === (f.id === 'trio' ? dados.jogadores.length : 2) && f.nomes.every(n => time.includes(n));
};
const partidasP = () => dados.partidas.filter(p => noPeriodo(p) && naFormacao(p));
const doJogador = (n, lista = partidasP()) => lista.filter(p => p.j[n]).map(p => ({ ...p, eu: p.j[n] }));
// partidas em que pelo menos 2 do trio estavam no mesmo time
function grupos(lista) {
  const out = [];
  for (const p of lista) {
    const ref = Object.values(p.j).find(x => x.comTrio.length >= 2);
    if (!ref) continue;
    out.push({ id: p.id, data: p.data, modo: p.modo, mapa: p.mapa, colocacao: ref.colocacao, totalTimes: p.totalTimes,
      duracao: p.duracao, lobby: p.lobby, bots: p.bots, jogadores: ref.comTrio.map(n => p.j[n]).filter(Boolean) });
  }
  return out;
}
// imagem da arma (arte oficial do PUBG); some sozinha quando não existe (soco, veículo, fogo)
const imgArma = (nome, cls = 'arma-img') => '<img class="' + cls + '" src="/arma/' + encodeURIComponent(nome) + '.png" alt="" loading="lazy" onerror="this.remove()">';
const celArma = nome => '<span class="celarma">' + imgArma(nome, 'arma-mini') + '<span>' + esc(nome) + '</span></span>';

// hit chart: acertos de arma de fogo em inimigos, por parte do corpo
const PARTES = [['cabeca', 'Cabeça'], ['tronco', 'Tronco'], ['pelvis', 'Pélvis'], ['braco', 'Braços'], ['perna', 'Pernas']];
function hitChart(n, lista) {
  const tot = { cabeca: 0, tronco: 0, pelvis: 0, braco: 0, perna: 0 };
  let partidas = 0;
  for (const p of lista) { const h = p.eu.tel?.hits; if (!h) continue; partidas++; for (const k in tot) tot[k] += h[k] || 0; }
  const soma = Object.values(tot).reduce((a, b) => a + b, 0);
  if (!soma) return '<div class="sub">Sem acertos registrados na telemetria do período' + (partidas ? '' : ' (vem no próximo Atualizar)') + '.</div>';
  const pc = k => tot[k] / soma * 100, maxP = Math.max(...PARTES.map(([k]) => pc(k)));
  const c = cor(n);
  const parte = (k, forma) => {
    const op = (.12 + .88 * pc(k) / maxP).toFixed(2);
    const tip = '<b>' + PARTES.find(x => x[0] === k)[1] + '</b><br>' + fmt(pc(k), 1) + '% · ' + fmt(tot[k]) + ' acertos';
    return forma.replace('/>', ' fill="' + c + '" fill-opacity="' + op + '" stroke="' + c + '" stroke-width="1.5" data-tip="' + esc(tip) + '"/>');
  };
  const svg = '<svg class="corpo" viewBox="0 0 120 200">'
    + parte('cabeca', '<circle cx="60" cy="20" r="15"/>')
    + parte('tronco', '<rect x="40" y="39" width="40" height="56" rx="8"/>')
    + parte('pelvis', '<rect x="40" y="98" width="40" height="22" rx="6"/>')
    + parte('braco', '<rect x="22" y="41" width="15" height="72" rx="7"/>') + parte('braco', '<rect x="83" y="41" width="15" height="72" rx="7"/>')
    + parte('perna', '<rect x="41" y="123" width="18" height="74" rx="8"/>') + parte('perna', '<rect x="61" y="123" width="18" height="74" rx="8"/>')
    + '<text x="60" y="24" class="corpo-t">' + fmt(pc('cabeca'), 0) + '%</text>'
    + '<text x="60" y="71" class="corpo-t">' + fmt(pc('tronco'), 0) + '%</text>'
    + '<text x="60" y="113" class="corpo-t">' + fmt(pc('pelvis'), 0) + '%</text>'
    + '<text x="29.5" y="81" class="corpo-t pq">' + fmt(pc('braco'), 0) + '%</text>'
    + '<text x="60" y="164" class="corpo-t">' + fmt(pc('perna'), 0) + '%</text></svg>';
  const linhas = PARTES.map(([k, r]) => '<div class="hit-l"><span>' + r + '</span><div class="barra"><i data-w="' + (pc(k) / maxP * 100) + '" style="background:' + c + '"></i></div><b>' + fmt(pc(k), 1) + '%</b><span class="sub">' + fmt(tot[k]) + '</span></div>').join('');
  return '<div class="hit">' + svg + '<div>' + linhas + '<div class="sub" style="margin-top:6px">' + fmt(soma) + ' acertos em ' + plural(partidas, 'partida', 'partidas') + '</div></div></div>';
}

function armasRecentes(n, lista) {
  const ag = {};
  for (const p of doJogador(n, lista)) {
    const t = p.eu.tel;
    if (!t) continue;
    for (const [a, s] of Object.entries(t.armas)) {
      const g = ag[a] ??= { arma: a, k: 0, kb: 0, d: 0, dano: 0, hs: 0, p: 0, e: 0, partidas: 0 };
      for (const c of ['k', 'kb', 'd', 'dano', 'hs', 'p', 'e']) g[c] += s[c] || 0;
      g.partidas++;
    }
  }
  return Object.values(ag);
}
function somaLifetime(n) {
  const L = dados.lifetime[n];
  if (!L) return null;
  const s = { roundsPlayed: 0, wins: 0, top10s: 0, kills: 0, losses: 0, damageDealt: 0, headshotKills: 0, assists: 0, revives: 0, dBNOs: 0, longestKill: 0 };
  for (const m of Object.values(L)) for (const k of Object.keys(s)) s[k] = k === 'longestKill' ? Math.max(s[k], m[k] || 0) : s[k] + (m[k] || 0);
  return s;
}

// ---------- animações e caixinha do mouse ----------
function contar(raiz) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return raiz.querySelectorAll('.barra i[data-w]').forEach(b => b.style.width = b.dataset.w + '%');
  raiz.querySelectorAll('[data-conta]').forEach(el => {
    const alvo = Number(el.dataset.conta), dec = Number(el.dataset.dec || 0), t0 = performance.now();
    const passo = t => { const p = Math.min(1, (t - t0) / 700), v = alvo * (1 - Math.pow(1 - p, 3)); el.textContent = fmt(v, dec); if (p < 1) requestAnimationFrame(passo); };
    requestAnimationFrame(passo);
  });
  requestAnimationFrame(() => raiz.querySelectorAll('.barra i[data-w]').forEach(b => b.style.width = b.dataset.w + '%'));
}
const num = (v, d = 0) => `<b data-conta="${Number(v) || 0}" data-dec="${d}">${fmt(v, d)}</b>`;
const kpi = (v, rot, d = 0, suf = '') => `<div class="kpi">${num(v, d)}${suf ? `<i class="suf">${suf}</i>` : ''}<span>${rot}</span></div>`;
const botoes = (lista, atual, attr) => '<div class="filtros">' + lista.map(([v, r]) => `<button class="filtro${String(v) === String(atual) ? ' ativo' : ''}" data-${attr}="${esc(v)}">${esc(r)}</button>`).join('') + '</div>';
function msg(texto, erro) { $('#mensagens').innerHTML = texto ? `<div class="aviso ${erro ? 'erro' : ''}">${texto}</div>` : ''; }

async function carregar() {
  let r;
  try { r = await fetch('/api/dados'); } catch (_) { return msg('Sem internet, e este aparelho ainda não tem dados guardados. Abra de novo quando a conexão voltar.', true); }
  if (!r.ok) return msg('O servidor não respondeu. Tente de novo em instantes.', true);
  const guardado = r.headers.get('x-guardado');
  dados = await r.json();
  // só partidas oficiais (normais e ranqueadas): custom, arcade (TDM etc.), treino e eventos ficam fora de tudo; seguem no banco
  dados.partidas = dados.partidas.filter(p => ['official', 'competitive'].includes(p.tipo));
  carregadoEm = Date.now();
  if (!selJog) selJog = dados.jogadores[0];
  const min = Math.max(0, Math.round((Date.now() - new Date(dados.ultimaAtualizacao || 0)) / 60000));
  const ha = min < 1 ? 'agora' : min < 60 ? 'há ' + min + ' min' : min < 1440 ? 'há ' + Math.floor(min / 60) + ' h' : 'há ' + plural(Math.floor(min / 1440), 'dia', 'dias');
  const u = dados.ultimaAtualizacao ? '<span title="' + new Date(dados.ultimaAtualizacao).toLocaleString('pt-BR') + '">Atualizado ' + ha + '</span>' : 'Ainda não atualizado';
  const dias = dados.partidas.length ? Math.ceil((Date.now() - Date.parse(dados.partidas[dados.partidas.length - 1].data)) / 864e5) : 0;
  $('#info').innerHTML = u + '<br>' + plural(dados.partidas.length, 'partida guardada', 'partidas guardadas') + (dias ? ' · ' + dias + ' dias de histórico' : '');
  if (guardado) msg('Sem internet: mostrando os últimos dados guardados neste aparelho.');
  else if (!dados.temChave) msg('Falta a chave da API. Crie em <b>developer.pubg.com</b>, rode <code>setx PUBG_API_KEY "sua-chave"</code> e reinicie o <code>iniciar.bat</code>.', true);
  else if (dados.avisos.length) msg(dados.avisos.map(esc).join('<br>'));
  else msg('');
  render();
}

// ---------- Atualizar: roda no servidor em segundo plano; a página acompanha o progresso ----------
async function atualizar() {
  let r, j;
  try { r = await fetch('/api/atualizar', { method: 'POST' }); j = await r.json(); } catch (_) { return msg('Sem internet: não dá para atualizar agora.', true); }
  if (!r.ok) return msg(j.erro === 'SEM_CHAVE' ? 'Falta a chave da API (PUBG_API_KEY).' : esc(j.erro), true);
  acompanhar();
}
async function acompanhar() {
  const bt = $('#btAtualizar'); bt.disabled = true; bt.textContent = 'Atualizando...';
  for (;;) {
    let p;
    try { p = await (await fetch('/api/progresso')).json(); } catch (e) { msg('Perdi a conexão com o servidor. A atualização continua lá; abra de novo em instantes.', true); bt.disabled = false; bt.textContent = 'Atualizar'; break; }
    if (!p.rodando) {
      bt.disabled = false; bt.textContent = 'Atualizar';
      await carregar();
      if (p.erro) msg(p.erro === 'SEM_CHAVE' ? 'Falta a chave da API (PUBG_API_KEY).' : esc(p.erro), true);
      break;
    }
    const barra = p.total ? `<div class="barra" style="margin-top:8px"><i style="width:${pct(p.feito, p.total)}%;background:var(--acento)"></i></div>` : '';
    msg(`<b>${esc(p.etapa)}</b>${p.total ? ` · ${p.feito} de ${p.total}` : ''}${p.espera ? ` · esperando o limite da API (${p.espera} s)` : ''}${barra}`);
    await new Promise(r => setTimeout(r, 1000));
  }
}

function render() {
  if (!dados) return;
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('ativo', a.dataset.aba === aba));
  $('#btMais').classList.toggle('ativo', !!$('#mais a.ativo'));
  // cada aba entra no histórico: o botão voltar do celular volta de aba em vez de fechar o app
  if (location.hash.slice(1) !== aba) { history.pushState(null, '', '#' + aba); scrollTo(0, 0); }
  const c = $('#conteudo');
  const vistas = { geral: vGeral, partidas: vPartidas, partida: vPartida, armas: vArmas, mapa: vMapa,
    dia: () => barraKills() + vDia(), mvp: vMvp, regras: vRegras, guia: vGuia };
  c.innerHTML = vistas[aba]();
  contar(c);
  c.querySelector('.per-pop')?.scrollIntoView({ block: 'nearest' }); // o calendário aberto rola para caber na tela
  if (['dia', 'partidas', 'armas', 'geral', 'mapa'].includes(aba)) arrastarJogadores(c.querySelector('.linha-jog'));
  c.querySelectorAll('tr[data-partida]').forEach(tr => tr.onclick = () => abrirPartida(tr.dataset.partida));
  const dica = $('#dica');
  c.querySelectorAll('[data-tip]').forEach(r => {
    r.onmousemove = ev => { dica.innerHTML = r.dataset.tip; dica.style.display = 'block'; dica.style.left = Math.max(8, ev.clientX + 14 + dica.offsetWidth > innerWidth ? ev.clientX - 14 - dica.offsetWidth : ev.clientX + 14) + 'px'; dica.style.top = (ev.clientY + 14 + dica.offsetHeight > innerHeight ? Math.max(8, ev.clientY - 14 - dica.offsetHeight) : ev.clientY + 14) + 'px'; };
    r.onmouseleave = () => { dica.style.display = 'none'; };
  });
  const liga = (attr, fn) => c.querySelectorAll(`[data-${attr}]`).forEach(b => b.onclick = () => { fn(b.dataset[attr]); dica.style.display = 'none'; render(); });
  c.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => abrirPartida(b.dataset.ver));
  c.querySelectorAll('[data-exportar]').forEach(b => b.onclick = () => exportarDia(b.dataset.exportar));
  c.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => { aba = b.dataset.ir; render(); });
  const menus = { filtro: v => filtroDia = v, modo: v => selModo = v };
  c.querySelectorAll('select[data-sel]').forEach(s => s.onchange = () => { menus[s.dataset.sel](s.value); dica.style.display = 'none'; render(); });
  liga('filtro', v => filtroDia = v);
  // trocar de dia: o navegador anima do estado antigo ao novo (View Transitions); sem suporte, troca direto
  c.querySelectorAll('[data-mvpdia]').forEach(b => b.onclick = () => {
    const troca = () => { mvpDia = b.dataset.mvpdia; aba = 'mvp'; dica.style.display = 'none'; render(); };
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return troca();
    document.startViewTransition(troca);
  });
  liga('periodo', v => periodo = Number(v));
  liga('kabre', () => { const e = per(); e.aberto = !e.aberto; e.mes = e.inicio = null; });
  liga('katalho', v => Object.assign(per(), { atalho: Number(v), inicio: null, mes: null, aberto: false }));
  liga('kmes', v => per().mes = v);
  liga('kdia', escolherDiaPer);
  liga('jog', v => selJog = v);
  liga('modo', v => selModo = v);
  // com "Todos" marcado, o 1º toque escolhe só aquele mapa; os seguintes somam ou tiram (sem nenhum, volta a Todos)
  liga('mapa', v => {
    if (!selMapas) selMapas = new Set([v]);
    else if (!selMapas.delete(v)) selMapas.add(v);
    if (!selMapas.size) selMapas = null;
  });
  liga('mapatodos', () => selMapas = null);
  liga('criterio', v => criterio = v);
  liga('feed', () => feedTodo = !feedTodo);
  liga('mapasel', v => mapaSel = v);
  liga('mapajog', v => mapaJog = v);
  liga('calor', v => calorTipo = v);
  liga('mapaint', () => mapaInteiro = !mapaInteiro);
  if (aba === 'partida') iniciarReplay();
  if (aba === 'mapa') desenharMapas();
  const bc = c.querySelector('#copiarSteam');
  if (bc) bc.onclick = async () => {
    await navigator.clipboard.writeText(c.querySelector('#steamOpcoes').textContent);
    bc.textContent = 'Copiado'; setTimeout(() => { bc.textContent = 'Copiar'; }, 1500);
  };
  const fr = c.querySelector('#formRegras');
  if (fr) fr.onsubmit = ev => { ev.preventDefault(); salvarRegras(fr); };
}

// ---------- gráfico de barras pequeno (forma recente) ----------
function miniBarras(itens, corBarra, H = 90) {
  // itens: [{v, rot, tip}] do mais antigo para o mais novo
  if (!itens.length) return '<div class="sub">Sem partidas no período.</div>';
  const W = Math.max(300, itens.length * 22), base = H - 16, max = Math.max(1, ...itens.map(i => i.v));
  const bw = W / itens.length * 0.62;
  let s = '';
  itens.forEach((it, i) => {
    const x = i * (W / itens.length) + (W / itens.length - bw) / 2, h = it.v / max * (base - 16);
    s += `<rect x="${x}" y="${base - h}" width="${bw}" height="${Math.max(h, 2)}" rx="2" fill="${corBarra}" opacity="${it.destaque ? 1 : .75}"/>`;
    if (it.v) s += `<text x="${x + bw / 2}" y="${base - h - 4}" class="m-val">${it.v}</text>`;
    s += `<text x="${x + bw / 2}" y="${H - 3}" class="m-rot">${esc(it.rot)}</text>`;
    s += `<rect class="g-hit" x="${x - 2}" y="0" width="${bw + 4}" height="${base}" data-tip="${esc(it.tip)}"/>`;
  });
  return `<svg class="grafico mini" viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="none" style="height:${H}px">${s}<line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="oklch(24% 0 0)"/></svg>`;
}

// ---------- Visão geral ----------
function vGeral() {
  const quemJogou = blocoQuem(), doPeriodo = dados.partidas.filter(p => naFormacao(p) && noIntervalo(p));
  const cards = emOrdem(formacao().nomes).map(n => {
    const sv = dados.sobrevivencia[n], L = somaLifetime(n), lista = doJogador(n, doPeriodo);
    const nivel = sv ? `<span class="tag trio">nível ${sv.nivel} · tier ${sv.tier}</span>` : '';
    const life = L ? `<div class="kpis">
        ${kpi(pct(L.wins, L.roundsPlayed), 'Vitórias', 1, '%')}${kpi(pct(L.top10s, L.roundsPlayed), 'Top 10', 1, '%')}
        ${kpi(L.kills / Math.max(1, L.losses), 'K/D', 2)}${kpi(L.damageDealt / Math.max(1, L.roundsPlayed), 'Dano médio')}${kpi(pct(L.headshotKills, L.kills), 'Headshot', 1, '%')}</div>`
      : '<div class="sub">Total da conta ainda não baixado (vem no próximo Atualizar).</div>';
    // médias por partida no período
    const med = k => lista.length ? lista.reduce((s, p) => s + (p.eu[k] || 0), 0) / lista.length : 0;
    const comArmas = lista.filter(p => p.eu.armasPegas != null);
    const linhasMed = [
      ['Colocação', '#' + fmt(med('colocacao'), 1)], ['Kills', fmt(med('kills'), 2) + maisBot(med('killsBot'), 2)], ['Derrubadas', fmt(med('dbnos'), 2)],
      ['Assistências', fmt(med('assists'), 2)], ['Dano', fmt(med('dano'))], ['Headshots', fmt(med('headshots'), 2)],
      ['Levantou', fmt(med('revives'), 2)], ['Curas', fmt(med('heals'), 1)], ['Boosts', fmt(med('boosts'), 1)],
      ['Armas pegas', comArmas.length ? fmt(comArmas.reduce((s, p) => s + p.eu.armasPegas, 0) / comArmas.length, 1) : '-'],
      ['Tempo vivo', tempo(med('tempoVivo'))], ['Distância', fmt(med('distancia') / 1000, 1) + ' km'],
    ].map(([r, v]) => `<div class="med"><span>${r}</span><b>${v}</b></div>`).join('');
    // forma recente: kills das últimas 20 partidas
    const ult = lista.slice(0, 20).reverse();
    const forma = miniBarras(ult.map(p => ({ v: p.eu.kills, rot: '#' + p.eu.colocacao, destaque: p.eu.colocacao <= 10,
      tip: `<b>${esc(mapa(p.mapa))}</b> <span class="sub">${dataBR(p.data)}</span><br>#${p.eu.colocacao} de ${p.totalTimes} · <b>${comBot(p.eu.kills, p.eu.killsBot)}</b> kills · ${fmt(p.eu.dano)} dano` })), cor(n));
    // arma favorita: na conta e no período
    const m1 = (dados.maestria[n] || [])[0];
    const r1 = armasRecentes(n, doPeriodo).sort((a, b) => b.k - a.k || b.dano - a.dano)[0];
    const fav = `<div class="fav"><div><span class="sub">Arma nº 1 da conta</span>${m1 ? imgArma(m1.arma) : ''}<b>${m1 ? esc(m1.arma) : '-'}</b><span class="sub">${m1 ? fmt(m1.kills) + ' kills (inclui bots) · nível ' + m1.nivel : ''}</span></div>
      <div><span class="sub">Arma nº 1 no período</span>${r1 ? imgArma(r1.arma) : ''}<b>${r1 ? esc(r1.arma) : '-'}</b><span class="sub">${r1 ? comBot(r1.k, r1.kb) + (r1.k === 1 ? ' kill · ' : ' kills · ') + fmt(r1.dano) + ' dano' : 'sem telemetria'}</span></div></div>`;
    // bots
    const comBots = lista.filter(p => p.bots != null), comTel = lista.filter(p => p.eu.tel);
    const kh = comTel.reduce((s, p) => s + p.eu.tel.kh, 0), kb = comTel.reduce((s, p) => s + p.eu.tel.kb, 0);
    const mortes = comTel.filter(p => p.eu.tel.mortoPor).length, mortesBot = comTel.filter(p => p.eu.tel.mortoPor?.bot).length;
    const pctBots = pct(comBots.reduce((s, p) => s + p.bots, 0), comBots.reduce((s, p) => s + p.lobby, 0));
    const bots = comTel.length ? `<div class="kpis">${kpi(pctBots, 'Bots no lobby', 1, '%')}${kpi(kh / Math.max(1, mortes), 'K/D só humanos', 2)}${kpi(kb, 'Kills em bots')}
        ${kpi(kh, 'Kills em humanos')}${kpi(mortes, 'Mortes')}${kpi(mortesBot, 'Mortes para bots')}</div>` : '<div class="sub">Sem telemetria no período.</div>';
    return `<div class="card"><h2>${ponto(n)}${esc(n)} ${nivel}</h2>
      <h3>Conta inteira <span class="sub">inclui kills de bots</span></h3>${life}
      <h3>Médias por partida <span class="sub">${plural(lista.length, 'partida', 'partidas')} no período</span></h3><div class="meds">${linhasMed}</div>
      <h3>Forma recente <span class="sub">kills nas últimas ${Math.min(20, lista.length)} · colocação embaixo · passe o mouse</span></h3>${forma}
      <h3>Arma favorita</h3>${fav}
      <h3>Hit chart <span class="sub">onde acerta os inimigos com arma de fogo · passe o mouse</span></h3>${hitChart(n, lista)}
      <h3>Bots <span class="sub">${plural(comTel.length, 'partida', 'partidas')} com telemetria</span></h3>${bots}</div>`;
  }).join('');
  return '<div class="filtros-kills">' + quemJogou + blocoPeriodo(dados.partidas.filter(naFormacao)) + '</div><div class="grade g3">' + cards + '</div>';
}

// ---------- Partidas ----------
// filtros da aba Partidas, no estilo dos da aba Kills, mas com uma escolha só em cada campo
const iconeModo = m => m === 'todos' ? '∗' : /^solo/.test(m) ? '1' : /^duo/.test(m) ? '2' : /^squad/.test(m) ? '4' : m[0].toUpperCase();
const opcao = (attr, v, rot, icone, corOp, ativo) => '<button data-' + attr + '="' + esc(v) + '" data-nome="' + esc(v) + '" class="jog' + (ativo ? ' ligado' : '') + '" style="--c:' + corOp + '" aria-pressed="' + ativo + '"><i>' + esc(icone) + '</i>' + esc(rot) + '</button>';
// mapas em miniatura, do mais jogado ao menos jogado, e "Todos" no fim
function miniMapas(todas, mapas) {
  const noModo = todas.filter(p => selModo === 'todos' || p.modo === selModo);
  const vezes = (m, lista = noModo) => lista.filter(p => p.mapa === m).length;
  const marcado = m => !selMapas || selMapas.has(m);
  const bloco = (v, rot, n, img) => '<button class="mini' + (marcado(v) ? ' ativo' : '') + '" data-mapa="' + esc(v) + '" aria-pressed="' + marcado(v) + '"><i>' + img + '</i><span>' + esc(rot) + '</span><small>' + n + '</small></button>';
  // sem miniatura (mapa novo), fica só o nome
  return '<div class="cab-mapas"><span class="rotulo-f">Mapas</span><button class="btn-todos' + (selMapas ? '' : ' ativo') + '" data-mapatodos="1" aria-pressed="' + !selMapas + '">Todos</button></div><div class="minis">' + [...mapas].sort((a, b) => vezes(b, todas) - vezes(a, todas)).map(m => bloco(m, mapa(m), vezes(m), '<img src="/mapas-mini/' + encodeURIComponent(m) + '.jpg" alt="" onerror="this.remove()">')).join('')
    + '</div>';
}
function vPartidas() {
  const quem = emOrdem(dados.jogadores), n = selJog = quem.includes(selJog) ? selJog : quem[0];
  // base: sem o corte de período, para as opções não sumirem ao trocar de data
  const todas = doJogador(n, dados.partidas), noPer = todas.filter(noIntervalo);
  const modos = [...new Set(todas.map(p => p.modo))], mapas = [...new Set(todas.map(p => p.mapa))];
  if (!modos.includes(selModo)) selModo = 'todos';
  // selMapas: null = todos; senão, o conjunto dos escolhidos (os que este jogador não tem saem)
  if (selMapas) { selMapas = new Set([...selMapas].filter(m => mapas.includes(m))); if (!selMapas.size) selMapas = null; }
  const passa = p => (selModo === 'todos' || p.modo === selModo) && (!selMapas || selMapas.has(p.mapa));
  const lista = noPer.filter(passa);
  const filtros = '<div class="filtros-kills"><div><span class="rotulo-f">Participante · arraste para mudar a ordem</span><div class="linha-f linha-jog">'
    + quem.map(x => opcao('jog', x, x, x[0].toUpperCase(), cor(x), x === n)).join('') + '</div></div>'
    + '<div><span class="rotulo-f">Modo</span><div class="linha-f linha-modo">'
    + [...modos.sort((a, b) => iconeModo(a).localeCompare(iconeModo(b)) || a.localeCompare(b)), 'todos'].map(m => opcao('modo', m, m === 'todos' ? 'Todos' : modo(m), iconeModo(m), 'var(--acento)', m === selModo)).join('') + '</div></div></div>'
    + miniMapas(noPer, mapas)
    + '<div class="filtros-kills">' + blocoPeriodo(todas.filter(passa)) + '</div>';
  if (!lista.length) return filtros + '<div class="vazio">Nenhuma partida com esses filtros.</div>';
  const melhor = (k, f = Math.max) => f(...lista.map(p => p.eu[k] || 0));
  const top = (k) => lista.find(p => (p.eu[k] || 0) === melhor(k));
  const cards = `<div class="kpis k7">
    ${kpi(lista.length, 'Partidas')}${kpi(melhor('colocacao', Math.min), 'Melhor colocação')}${kpi(lista.filter(p => p.eu.colocacao === 1).length, 'Vitórias')}
    <div class="kpi">${num(melhor('kills'))}${maisBot(top('kills').eu.killsBot)}<span>Mais kills · ${esc(mapa(top('kills').mapa))}</span></div>
    <div class="kpi">${num(melhor('dano'))}<span>Mais dano</span></div>
    <div class="kpi">${num(melhor('maiorKill'))}<i class="suf">m</i><span>Maior distância de kill</span></div>
    ${kpi(lista.reduce((s, p) => s + p.eu.colocacao, 0) / lista.length, 'Colocação média', 1)}</div>`;
  // agrupa por dia
  const porDia = {};
  lista.forEach(p => (porDia[diaBR(p.data)] ??= []).push(p));
  const destaque = (v, lim) => v >= lim ? ' class="num quente"' : ' class="num"';
  const corpo = Object.keys(porDia).sort().reverse().map(k => {
    const ps = porDia[k];
    const eus = ps.map(p => p.eu), kd = somaDe(eus, 'kills');
    return `<tr class="cab-dia"><td colspan="14">${k.slice(8, 10)}/${k.slice(5, 7)} · ${new Date(k + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long' })} · ${plural(ps.length, 'partida', 'partidas')} · ${comBot(kd, somaDe(eus, 'killsBot'))} ${kd === 1 ? 'kill' : 'kills'}</td></tr>`
      + ps.map(p => {
        const e = p.eu, dpm = e.tempoVivo ? e.dano / (e.tempoVivo / 60) : 0, mp = e.tel?.mortoPor;
        const grupo = e.comTrio.length === 3 ? '<span class="tag trio">trio</span>' : e.comTrio.length === 2 ? '<span class="tag">dupla</span>' : '';
        return `<tr class="clica" data-partida="${p.id}"><td>${horaBR(p.data)}</td><td><b>${esc(mapa(p.mapa))}</b> <span class="sub">${modo(p.modo)}</span></td>
          <td class="num">${e.colocacao === 1 ? '<span class="tag win">#1</span>' : '#' + e.colocacao}<span class="sub">/${p.totalTimes}</span></td>
          <td${destaque(e.kills, 3)}>${comBot(e.kills, e.killsBot)}</td><td${destaque(e.dbnos, 3)}>${e.dbnos}</td><td class="num">${e.assists}</td><td class="num">${e.headshots}</td>
          <td${destaque(e.maiorKill, 150)}>${e.maiorKill} m</td><td${destaque(e.dano, 400)}>${fmt(e.dano)}</td><td${destaque(dpm, 40)}>${fmt(dpm, 1)}</td>
          <td class="num">${tempo(e.tempoVivo)}</td><td class="num sub">${p.bots != null ? p.bots : '-'}</td><td>${grupo}</td>
          <td class="sub">${mp ? (e.venceu ? '' : 'morto por ' + esc(mp.nome || '?') + (mp.bot ? ' (bot)' : '') + ' · ' + esc(mp.arma)) : ''}</td></tr>`;
      }).join('');
  }).join('');
  return filtros + cards + `<div class="card"><div class="rolagem"><table class="hist"><tr><th>Hora</th><th>Mapa</th><th class="num">Pos.</th><th class="num">Kills</th><th class="num">Derrub.</th>
    <th class="num">Assist.</th><th class="num">HS</th><th class="num" data-tip="Distância do inimigo mais longe que a pessoa matou, em metros">Maior dist. de kill</th><th class="num">Dano</th><th class="num">Dano/min</th><th class="num">Tempo vivo</th><th class="num">Bots</th><th></th><th>Morte</th></tr>${corpo}</table></div></div>`;
}

// ---------- Partida ----------
async function abrirPartida(id) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) { msg('ID de partida inválido.', true); return; }
  aba = 'partida'; partidaAtual = { carregando: true, id }; render();
  let r, j;
  try { r = await fetch('/api/partida/' + id); j = await r.json(); } catch (_) { r = { ok: false }; j = { erro: 'Sem internet, e esta partida não está guardada neste aparelho.' }; }
  partidaAtual = r.ok ? j : { erro: j.erro === 'SEM_CHAVE' ? 'Falta a chave da API.' : j.erro + (r.status === 502 ? ' A API só guarda partidas dos últimos 14 dias.' : ''), id };
  render();
}

function vPartida() {
  if (partidaAtual.carregando) return '<div class="vazio">Carregando (a primeira vez baixa a telemetria, pode levar alguns segundos)...</div>';
  if (partidaAtual.erro) return `<div class="aviso erro">${esc(partidaAtual.erro)}</div>`;
  const p = partidaAtual, J = dados.jogadores;
  const nossos = p.rosters.filter(r => r.jogadores.some(x => J.includes(x.nome)));
  const lobby = p.bots != null ? ` · ${p.jogadoresNoLobby} jogadores, ${plural(p.bots, 'bot', 'bots')}` : '';
  const cab = `<div class="card"><h2>${esc(mapa(p.mapa))} · ${modo(p.modo)} <span class="sub">${dataBR(p.data)} · ${tempo(p.duracao)} · ${p.totalTimes} times${lobby}</span></h2>`;
  const times = nossos.map(r => {
    const max = Math.max(1, ...r.jogadores.map(x => x.dano));
    return `<div class="card"><h2>Time #${r.rank} ${r.venceu ? '<span class="tag win">Chicken dinner</span>' : ''}</h2>
      <table><tr><th>Jogador</th><th class="num">Kills</th><th class="num">Derrub.</th><th class="num">Assist.</th><th class="num">Dano</th><th>&nbsp;</th><th class="num">HS</th><th class="num">Levantou</th><th class="num" data-tip="Distância do inimigo mais longe que a pessoa matou, em metros">Maior dist. de kill</th><th class="num">Distância</th><th class="num">Tempo vivo</th></tr>
      ${r.jogadores.map(x => `<tr><td>${J.includes(x.nome) ? ponto(x.nome) + ' ' : ''}${esc(x.nome)}${x.bot ? ' <span class="tag">bot</span>' : ''}</td>
        <td class="num">${comBot(x.kills, x.killsBot)}</td><td class="num">${x.dbnos}</td><td class="num">${x.assists}</td><td class="num">${fmt(x.dano)}</td>
        <td style="width:120px"><div class="barra"><i data-w="${x.dano / max * 100}" style="background:${J.includes(x.nome) ? cor(x.nome) : 'var(--fraco)'}"></i></div></td>
        <td class="num">${x.headshots}</td><td class="num">${x.revives}</td><td class="num">${x.maiorKill} m</td><td class="num">${fmt(x.distancia / 1000, 1)} km</td><td class="num">${tempo(x.tempoVivo)}</td></tr>`).join('')}</table></div>`;
  }).join('');
  // feed de kills (telemetria)
  let feed = '';
  if (p.feed) {
    const envolve = f => J.includes(f.m) || J.includes(f.v);
    const linhas = (feedTodo ? p.feed : p.feed.filter(envolve));
    const nome = (n, b) => n ? (J.includes(n) ? `${ponto(n)} <b>${esc(n)}</b>` : esc(n)) + (b ? ' <span class="tag">bot</span>' : '') : '<span class="sub">zona/queda</span>';
    feed = `<div class="card"><h2>Kills da partida <span class="sub">${feedTodo ? 'todas' : 'só as que envolvem vocês'}</span>
      <button class="filtro" data-feed="1" style="margin-left:auto">${feedTodo ? 'Só as nossas' : 'Ver todas (' + p.feed.length + ')'}</button></h2>
      ${linhas.length ? `<table><tr><th>Tempo</th><th>Quem matou</th><th></th><th>Quem morreu</th><th>Arma</th><th class="num">Distância</th></tr>
      ${linhas.map(f => `<tr class="${J.includes(f.v) ? 'morte' : J.includes(f.m) ? 'abate' : ''}"><td class="sub">${tempo(f.t)}</td><td>${nome(f.m, f.mb)}</td><td class="sub">→</td>
        <td>${nome(f.v, f.vb)}</td><td>${esc(f.a)}${f.hs ? ' <span class="tag trio">headshot</span>' : ''}</td><td class="num">${f.dist} m</td></tr>`).join('')}</table>` : '<div class="sub">Nenhuma kill envolvendo vocês.</div>'}</div>`;
  } else feed = '<div class="card sub">Sem telemetria desta partida (já saiu dos 14 dias da API).</div>';
  const top = p.rosters.slice(0, 5).map(r => `<tr><td>#${r.rank}</td><td>${r.jogadores.map(x => esc(x.nome)).join(', ')}</td><td class="num">${comBot(somaDe(r.jogadores, 'kills'), somaDe(r.jogadores, 'killsBot'))}</td></tr>`).join('');
  return `<div class="grade" style="grid-template-columns:1fr">${cab}<table><tr><th>Top 5</th><th>Jogadores</th><th class="num">Kills do time</th></tr>${top}</table></div>${times || '<div class="vazio">Nenhum dos três nesta partida.</div>'}${htmlReplay(p)}${feed}</div>`;
}

// ---------- Armas ----------
const ICONE_CRITERIO = { k: 'K', d: 'D', dano: '✹', p: 'P', e: 'E' };
function vArmas() {
  const quemJogou = blocoQuem(), J = emOrdem(formacao().nomes), doPeriodo = dados.partidas.filter(p => naFormacao(p) && noIntervalo(p));
  const rotCrit = Object.fromEntries(CRITERIOS)[criterio];
  // na conta (maestria) não existe "pegas"/"equipadas": nesses casos ordena por kills
  const chaveConta = { k: 'kills', d: 'derrubadas', dano: 'dano' }[criterio] || 'kills';
  const filtros = '<div class="filtros-kills">' + quemJogou + blocoPeriodo(dados.partidas.filter(naFormacao)) + '</div>'
    + '<div class="filtros-kills"><div><span class="rotulo-f">Ordenar por</span><div class="linha-f linha-modo">'
    + CRITERIOS.map(([v, r]) => opcao('criterio', v, r, ICONE_CRITERIO[v] || r[0], 'var(--acento)', v === criterio)).join('') + '</div></div></div>';
  const rec = Object.fromEntries(J.map(n => [n, armasRecentes(n, doPeriodo)
    .filter(a => !['p', 'e'].includes(criterio) || !['Pan', 'Pickaxe'].includes(a.arma)) // em pegas e equipadas, panela e picareta não contam
    .sort((a, b) => b[criterio] - a[criterio] || b.k - a.k)]));
  // comparativo: a arma nº 1 de cada um e as mais usadas pelo trio
  const fav = `<div class="placar">${J.map(n => {
    const r = rec[n][0], c = [...(dados.maestria[n] || [])].sort((a, b) => b[chaveConta] - a[chaveConta])[0];
    return `<div class="pl" style="border-top-color:${cor(n)}"><div class="pl-nome">${ponto(n)} ${esc(n)}</div>
      <div class="sub">No período, por ${rotCrit.toLowerCase()}</div>${r ? imgArma(r.arma, 'arma-img grande') : ''}<div class="arma-big">${r ? esc(r.arma) : '-'}</div>
      <div class="sub">${r ? `${comBot(r.k, r.kb)} ${r.k === 1 ? 'kill' : 'kills'} · ${plural(r.d, 'derrubada', 'derrubadas')} · ${fmt(r.dano)} dano · pegou ${r.p}x · equipou ${r.e}x` : 'sem telemetria no período'}</div>
      <div class="sub" style="margin-top:8px">Na conta: <b style="color:var(--texto)">${c ? esc(c.arma) : '-'}</b>${c ? ` · ${fmt(c.kills)} kills (inclui bots) · nível ${c.nivel}` : ''}</div></div>`;
  }).join('')}</div>`;
  const uniao = [...new Set(J.flatMap(n => rec[n].slice(0, 6).map(a => a.arma)))];
  const val = (n, a) => rec[n].find(x => x.arma === a)?.[criterio] || 0;
  uniao.sort((a, b) => J.reduce((s, n) => s + val(n, b), 0) - J.reduce((s, n) => s + val(n, a), 0));
  const maxU = Math.max(1, ...uniao.flatMap(a => J.map(n => val(n, a))));
  const comp = uniao.length ? `<div class="card" style="margin-bottom:16px"><h2>Armas do grupo no período <span class="sub">${rotCrit.toLowerCase()} de cada um · passe o mouse</span></h2>
    <table class="tarmas"><tr><th>Arma</th>${J.map(n => `<th>${ponto(n)} ${esc(n)}</th>`).join('')}</tr>
    ${uniao.slice(0, 12).map(a => `<tr><td><b>${celArma(a)}</b></td>${J.map(n => {
      const x = rec[n].find(y => y.arma === a);
      const tip = x ? `<b style="color:${cor(n)}">${esc(n)}</b> · ${esc(a)}<br>${comBot(x.k, x.kb)} kills · ${x.d} derrubadas · ${fmt(x.dano)} dano · ${x.hs} HS<br>pegou ${x.p}x · equipou ${x.e}x · em ${plural(x.partidas, 'partida', 'partidas')}` : '';
      return `<td${tip ? ` data-tip="${esc(tip)}"` : ''}><div class="comp" style="grid-template-columns:1fr 50px;margin:0"><div class="barra"><i data-w="${val(n, a) / maxU * 100}" style="background:${cor(n)}"></i></div><span class="num" style="text-align:right">${fmt(val(n, a))}${criterio === 'k' && x ? maisBot(x.kb) : ''}</span></div></td>`;
    }).join('')}</tr>`).join('')}</table></div>` : '';
  const cards = J.map(n => {
    const r = rec[n].slice(0, 10);
    const conta = [...(dados.maestria[n] || [])].sort((a, b) => b[chaveConta] - a[chaveConta]).slice(0, 10);
    const tRec = r.length ? `<table><tr><th>Arma</th><th class="num">Kills</th><th class="num">Derrub.</th><th class="num">Dano</th><th class="num">HS</th><th class="num">Pegou</th><th class="num">Equipou</th></tr>
      ${r.map(a => `<tr><td>${celArma(a.arma)}</td><td class="num">${comBot(a.k, a.kb)}</td><td class="num">${a.d}</td><td class="num">${fmt(a.dano)}</td><td class="num">${a.hs}</td><td class="num">${a.p}</td><td class="num">${a.e}</td></tr>`).join('')}</table>`
      : '<div class="sub">Sem telemetria no período.</div>';
    const tConta = conta.length ? `<table><tr><th>Arma</th><th class="num">Kills</th><th class="num">Derrub.</th><th class="num">Dano</th><th class="num">HS</th><th class="num" data-tip="Distância do inimigo mais longe que a pessoa matou, em metros">Maior dist. de kill</th><th class="num">Nível</th></tr>
      ${conta.map(a => `<tr><td>${celArma(a.arma)}</td><td class="num">${fmt(a.kills)}</td><td class="num">${fmt(a.derrubadas)}</td><td class="num">${fmt(a.dano)}</td><td class="num">${fmt(a.hs)}</td><td class="num">${a.maiorKill} m</td><td class="num">${a.nivel}</td></tr>`).join('')}</table>`
      : '<div class="sub">Maestria ainda não baixada (vem no próximo Atualizar).</div>';
    return `<div class="card"><h2>${ponto(n)}${esc(n)}</h2>
      <h3>No período <span class="sub">telemetria das partidas, por ${rotCrit.toLowerCase()}</span></h3><div class="rolagem">${tRec}</div>
      <h3>Na conta <span class="sub">maestria de armas, desde o patch 18.2 · inclui bots${['p', 'e'].includes(criterio) ? ' · por kills (a conta não registra pegas)' : ''}</span></h3><div class="rolagem">${tConta}</div></div>`;
  }).join('');
  return filtros + fav + comp + `<div class="grade g3">${cards}</div>`;
}

// ---------- Kills por dia ----------
// Kills por dia: partidas com pelo menos 2 deles no mesmo time; dia pela meia-noite de Brasília.
// Recordes do filtro escolhido: em empate, fica quem fez primeiro.
function recordes(ps, dias) {
  const antigas = ps.slice().sort((a, b) => a.data.localeCompare(b.data));
  const maior = k => antigas.reduce((r, p) => p.jogadores.reduce((q, x) => x[k] > (q?.x[k] || 0) ? { x, p } : q, r), null);
  const bloco = (rot, r, txt) => '<div class="rec"' + (r ? ' data-ver="' + r.p.id + '"' : '') + '><span class="sub">' + rot + '</span>' + (r ? '<b>' + txt(r.x) + '</b><span>' + ponto(r.x.nome) + ' ' + esc(r.x.nome) + '</span><span class="sub">' + dataBR(r.p.data) + ' · ' + esc(mapa(r.p.mapa)) + '</span>' : '<b>-</b>') + '</div>';
  const vit = Object.keys(dias).sort().reduce((m, k) => { const n = dias[k].lista.filter(p => p.colocacao === 1).length; return n > m.n ? { n, k } : m; }, { n: 0 });
  return '<div class="card" style="margin-bottom:16px"><h2>Recordes <span class="sub">clique para abrir a partida</span></h2><div class="recs">'
    + bloco('Mais kills numa partida', maior('kills'), x => comBot(x.kills, x.killsBot)) + bloco('Maior distância de kill', maior('maiorKill'), x => fmt(x.maiorKill) + ' m')
    + bloco('Maior dano numa partida', maior('dano'), x => fmt(x.dano))
    + '<div class="rec"><span class="sub">Mais vitórias num dia</span><b>' + (vit.n || '-') + '</b>' + (vit.n ? '<span class="sub">' + vit.k.slice(8, 10) + '/' + vit.k.slice(5, 7) + '</span>' : '') + '</div></div></div>';
}
// Quem morre primeiro: menor tempo vivo do grupo na partida; morrer no mesmo segundo não conta para ninguém.
function morrePrimeiro(ps, quem) {
  const m = Object.fromEntries(quem.map(n => [n, { n: 0, partidas: 0, depois: 0 }]));
  let juntos = 0, ninguem = 0;
  for (const p of ps) {
    const js = p.jogadores.slice().sort((a, b) => a.tempoVivo - b.tempoVivo);
    js.forEach(x => m[x.nome].partidas++);
    const mortos = js.filter(x => x.morte !== 'alive');
    if (!mortos.length) { ninguem++; continue; }
    const [a, b] = [mortos[0], mortos[1]];
    if (b && b.tempoVivo === a.tempoVivo) { juntos++; continue; }
    const outros = js.filter(x => x !== a);
    m[a.nome].n++; m[a.nome].depois += outros.reduce((s, x) => s + x.tempoVivo - a.tempoVivo, 0) / outros.length;
  }
  const taxa = n => pct(m[n].n, m[n].partidas), max = Math.max(1, ...quem.map(taxa));
  return '<div class="card" style="margin-bottom:16px"><h2>Quem morre primeiro <span class="sub">% das partidas de cada um no grupo</span></h2>'
    + quem.map(n => '<div class="comp primeiro"><span>' + ponto(n) + ' ' + esc(n) + '</span><div class="barra"><i data-w="' + taxa(n) / max * 100 + '" style="background:' + cor(n) + '"></i></div><b>' + fmt(taxa(n)) + '%</b>'
      + '<span class="sub">' + m[n].n + ' de ' + plural(m[n].partidas, 'partida', 'partidas') + (m[n].n ? ' · os outros viveram mais ' + tempo(m[n].depois / m[n].n) + ' em média' : '') + '</span></div>').join('')
    + '<div class="sub" style="margin-top:8px">Fora da conta: ' + plural(juntos, 'partida em que os primeiros morreram juntos', 'partidas em que os primeiros morreram juntos') + (ninguem ? ' e ' + ninguem + ' em que ninguém morreu' : '') + '.</div></div>';
}
// Em que situação do time saiu cada kill (só humanos): sozinho = todos os outros caídos ou mortos naquele instante.
function killsSozinho(ps, quem) {
  const m = Object.fromEntries(quem.map(n => [n, { pe: 0, um: 0, so: 0, soMortos: 0, partidas: 0 }]));
  let com = 0, desde = null;
  for (const p of ps) {
    const js = p.jogadores.filter(x => x.tel?.lado);
    if (!js.length) continue;
    com++; if (!desde || p.data < desde) desde = p.data;
    for (const x of js) { const s = m[x.nome]; s.partidas++; for (const k of ['pe', 'um', 'so', 'soMortos']) s[k] += x.tel.lado[k]; }
  }
  const cab = '<div class="card" style="margin-bottom:16px"><h2>Kills sozinho <span class="sub">kills com todos os outros do time caídos ou mortos</span></h2>';
  if (!com) return cab + '<div class="sub">Sem esse dado nas partidas do filtro. Ele vem no próximo Atualizar, só para partidas recentes.</div></div>';
  const total = s => s.pe + s.um + s.so, lista = quem.map(n => ({ n, ...m[n], t: total(m[n]) }));
  const maxSo = Math.max(...lista.map(x => x.so)), maxP = Math.max(...lista.map(x => pct(x.so, x.t)));
  const top = (v, max) => v > 0 && v === max ? ' top' : '';
  return cab + '<div class="rolagem"><table class="tso"><tr><th>Jogador</th><th class="num">Partidas</th><th class="num">Kills</th><th class="num">Time em pé</th><th class="num">Com 1 fora</th><th class="num">Sozinho</th><th class="num">% sozinho</th><th class="num">Outros mortos</th><th class="num">Algum só caído</th></tr>'
    + lista.map(x => '<tr><td class="nome">' + ponto(x.n) + ' ' + esc(x.n) + '</td><td class="num sub">' + x.partidas + '</td><td class="num">' + x.t + '</td><td class="num">' + x.pe + '</td><td class="num">' + x.um + '</td><td class="num so' + top(x.so, maxSo) + '">' + x.so
      + '</td><td class="num' + top(pct(x.so, x.t), maxP) + '">' + fmt(pct(x.so, x.t)) + '%</td><td class="num">' + x.soMortos + '</td><td class="num">' + (x.so - x.soMortos) + '</td></tr>').join('')
    + '</table></div><div class="sub" style="margin-top:8px">Kills em humanos de ' + plural(com, 'partida', 'partidas') + ', de ' + new Date(desde).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' em diante; antes disso o dado não existe. "Com 1 fora" só acontece com 3 ou mais no time; em dupla, se o outro cai, já é sozinho.</div></div>';
}
// ---------- MVP do trio ----------
// Só partidas dos três juntos, em dias com MIN_PARTIDAS_DIA ou mais delas. Nota = soma dos pontos do dia.
const ITENS_REGRA = [['kill', 'Kill em humano', 'Kill em bot não vale ponto.', 'Kills'], ['umFora', 'Bônus: kill com 1 fora', 'Soma na kill quando um dos outros está caído ou morto e o outro está em pé.', '+1 fora'],
  ['sozinho', 'Bônus: kill sozinho', 'Soma na kill quando os outros dois estão caídos ou mortos. Não acumula com o bônus de 1 fora.', '+Sozinho'],
  ['dano', 'Cada 100 de dano', 'Só cada 100 completos, por partida: 99 não conta, 199 conta um, 200 conta dois. Só dano em humanos.', 'Dano'], ['assist', 'Assistência', 'Só em kill de humano.', 'Assist.'],
  ['revive', 'Revive', 'Cada vez que levanta um companheiro.', 'Revives'], ['derrubada', 'Derrubada', 'Só derrubada de humano.', 'Derrub.'],
  ['vitoria', 'Vivo na vitória', 'O trio ganhou a partida e a pessoa terminou viva, mesmo caída ou se morreu e voltou. Quem terminou morto não ganha.', 'Vitória']];
// Terminou vivo? Quem morre e volta para a partida continua como morto na PUBG, mas o tempo vivo passa do instante da última morte.
function vivoNoFim(x) { const m = x.tel?.mortoPor; return x.morte === 'alive' || (!!m && x.tempoVivo > m.t + 5); }
// cada item da nota de um jogador numa partida: quantidade e pontos (quantidade null = partida antiga, sem o dado)
function itensDe(x) {
  const P = dados.regras.pontos, l = x.tel?.lado;
  const q = { kill: x.kills, umFora: l ? l.um : null, sozinho: l ? l.so : null, dano: Math.floor(x.dano), assist: x.assists, revive: x.revives, derrubada: x.dbnos,
    vitoria: x.colocacao === 1 && vivoNoFim(x) ? 1 : 0 };
  // dano: só cada 100 completos na partida valem ponto (99 = nada, 199 = um)
  return Object.fromEntries(Object.entries(q).map(([k, n]) => [k, { q: n, pts: k === 'dano' ? P.dano * Math.floor(n / 100) : P[k] * (n || 0) }]));
}
const totalDe = itens => Object.values(itens).reduce((s, i) => s + i.pts, 0);
const pontosDe = x => totalDe(itensDe(x));
const pts = v => fmt(v, Math.abs(v % 1) > 0.05 ? 1 : 0);
function mvpDias(ps) {
  const dias = {};
  ps.filter(p => p.jogadores.length === dados.jogadores.length).forEach(p => {
    const d = dias[diaBR(p.data)] ??= { partidas: 0, semBonus: 0, j: {}, jogos: [] };
    d.partidas++; d.jogos.push(p); if (p.jogadores.some(x => !x.tel?.lado || !x.semBot)) d.semBonus++;
    p.jogadores.forEach(x => { const s = d.j[x.nome] ??= { pontos: 0, kills: 0 }; s.pontos += pontosDe(x); s.kills += x.kills; });
  });
  for (const d of Object.values(dias)) {
    d.lista = Object.entries(d.j).map(([nome, s]) => ({ nome, kills: s.kills, nota: Math.round(s.pontos * 10) / 10 })).sort((x, y) => y.nota - x.nota);
    d.conta = d.partidas >= MIN_PARTIDAS_DIA;
    const unico = k => { const m = Math.max(...d.lista.map(x => x[k])), l = d.lista.filter(x => x[k] === m); return m > 0 && l.length === 1 ? l[0].nome : null; };
    d.mvp = d.conta ? unico('nota') : null; d.maisKills = d.conta ? unico('kills') : null;
  }
  return dias;
}
function cartaoMvp(mvp) {
  const ks = Object.keys(mvp).filter(k => mvp[k].conta).sort().reverse(), J = emOrdem(dados.jogadores);
  const cab = '<div class="card" style="margin-bottom:16px"><h2>MVP do trio <span class="sub">só partidas dos três juntos, em dias com ' + MIN_PARTIDAS_DIA + ' ou mais · clique no dia para ver o detalhe</span><button class="filtro" data-ir="regras" style="margin-left:auto">Ver pontuação</button></h2>';
  if (!ks.length) return cab + '<div class="sub">Nenhum dia com ' + MIN_PARTIDAS_DIA + ' partidas do trio neste filtro.</div></div>';
  const quem = n => n ? ponto(n) + ' ' + esc(n) : '<span class="sub">empate</span>';
  const tot = J.map(n => { const ds = ks.map(k => mvp[k]);
    return { n, mvps: ds.filter(d => d.mvp === n).length, kills: ds.filter(d => d.maisKills === n).length, nota: ds.reduce((s, d) => s + (d.lista.find(x => x.nome === n)?.nota || 0), 0) }; });
  const semBonus = ks.filter(k => mvp[k].semBonus).length;
  return cab + '<div class="mvps">' + tot.map(t => '<div class="rec"><span>' + ponto(t.n) + ' ' + esc(t.n) + '</span><b>' + t.mvps + ' <small>' + (t.mvps === 1 ? 'MVP' : 'MVPs') + '</small></b><span class="sub">' + fmt(t.nota) + ' pontos no total · mais kills em ' + plural(t.kills, 'dia', 'dias') + '</span></div>').join('') + '</div>'
    + '<div class="rolagem"><table class="tso"><tr><th>Dia</th><th class="num">Partidas do trio</th><th>Mais kills</th><th>MVP</th>' + J.map(n => '<th class="num">' + esc(n) + '</th>').join('') + '</tr>'
    + ks.map(k => { const d = mvp[k]; return '<tr class="clica" data-mvpdia="' + k + '"><td>' + k.slice(8, 10) + '/' + k.slice(5, 7) + (d.semBonus ? ' <span class="sub">*</span>' : '') + '</td><td class="num sub">' + d.partidas + '</td><td>' + quem(d.maisKills) + '</td><td><b>' + quem(d.mvp) + '</b></td>'
      + J.map(n => '<td class="num' + (d.mvp === n ? ' top' : '') + '">' + fmt(d.lista.find(x => x.nome === n)?.nota) + '</td>').join('') + '</tr>'; }).join('') + '</table></div>'
    + (semBonus ? '<div class="sub" style="margin-top:8px">* dia com partidas antigas, que já saíram da PUBG: a nota sai sem os bônus de 1 fora e sozinho, e o dano, as derrubadas e as assistências delas ainda incluem bots.</div>' : '') + '</div>';
}
// Aba MVP: um dia do trio aberto item por item e partida por partida. Não segue o filtro: o MVP é sempre do trio.
let mvpDia = null;
function vMvp() {
  let J = dados.jogadores;
  const dias = mvpDias(grupos(dados.partidas)), ks = Object.keys(dias).sort().reverse(), hoje = diaBR(Date.now());
  if (!ks.length) return '<div class="vazio">Nenhuma partida dos três juntos. Clique em Atualizar.</div>';
  // hoje aparece assim que alguém joga, mesmo sem partida dos três; abre no dia mais novo do trio, contando ou não
  const zerado = !dias[hoje] && dados.partidas.some(p => diaBR(p.data) === hoje), doTrio = k => dias[k]?.partidas || 0;
  if (mvpDia !== 'resumo' && !dias[mvpDia] && !(zerado && mvpDia === hoje)) mvpDia = ks[0];
  const d = dias[mvpDia], dm = dmk;
  // controle segmentado (dia / resumo); o dia é escolhido num calendário do mês
  const lDias = zerado ? [hoje, ...ks] : ks, resumindo = mvpDia === 'resumo';
  const aba2 = (v, rot, ativo) => '<button class="seg' + (ativo ? ' ativo' : '') + '" data-mvpdia="' + v + '">' + rot + '</button>';
  const escolha = '<div class="barra-dia"><div class="segmentado">' + aba2(lDias[0], 'Por dia', !resumindo) + aba2('resumo', 'Resumo geral', resumindo) + '</div>'
    + (resumindo || !d ? '' : '<button class="filtro exportar" data-exportar="' + mvpDia + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>Exportar</button>') + '</div>';
  if (resumindo) return escolha + '<div class="resumo">' + vResumo(dias) + '</div>';
  const calendario = () => {
    const mes = mvpDia.slice(0, 7), [ano, m] = mes.split('-').map(Number);
    // as setas pulam para o dia mais novo do mês vizinho que tenha partida (lDias vai do novo ao antigo)
    const vizinho = (k, rot, sinal) => '<button class="seta" aria-label="' + rot + '"' + (k ? ' data-mvpdia="' + k + '"' : ' disabled') + '>' + sinal + '</button>';
    let h = '<div class="mcal"><div class="mcal-mes">' + vizinho(lDias.find(k => k.slice(0, 7) < mes), 'Mês anterior', '‹')
      + '<b>' + new Date(ano, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) + '</b>'
      + vizinho(lDias.filter(k => k.slice(0, 7) > mes).pop(), 'Mês seguinte', '›') + '</div><div class="mcal-grade">'
      + [...'DSTQQSS'].map(s => '<span>' + s + '</span>').join('') + '<i></i>'.repeat(new Date(ano, m - 1, 1).getDay());
    for (let n = 1; n <= new Date(ano, m, 0).getDate(); n++) {
      const k = mes + '-' + String(n).padStart(2, '0');
      if (!lDias.includes(k)) { h += '<button class="mcal-dia" disabled>' + n + '</button>'; continue; }
      const x = dias[k], info = x?.mvp ? 'MVP: ' + esc(x.mvp) : x?.conta ? 'Empate' : doTrio(k) + ' de ' + MIN_PARTIDAS_DIA + ' partidas';
      h += '<button class="mcal-dia' + (k === mvpDia ? ' ativo' : '') + (x?.mvp ? ' com-mvp' : ' aberto') + '" data-mvpdia="' + k + '" title="' + info + '"' + (x?.mvp ? ' style="--c:' + cor(x.mvp) + '"' : '') + '>' + n + '</button>';
    }
    return h + '</div><div class="sub">Cor = MVP do dia. Tracejado: ainda sem MVP.</div></div>';
  };
  if (!d) return escolha + '<div class="card painel-dia">' + calendario() + '<div class="vazio">Hoje ainda não tem partida dos três juntos. O dia começa a contar pontos na primeira e vale MVP a partir de ' + MIN_PARTIDAS_DIA + '.</div></div>';
  J = d.lista.map(x => x.nome); // tabelas na mesma ordem dos cards (ranking do dia)
  const jogos = d.jogos.slice().sort((x, y) => y.data.localeCompare(x.data)).map(p => ({ p, itens: Object.fromEntries(p.jogadores.map(x => [x.nome, itensDe(x)])) }));
  const maior = l => { const m = Math.max(...l); return m > 0 && l.filter(v => v === m).length === 1 ? m : null; };
  // soma do dia por item
  const soma = (n, k) => jogos.reduce((s, g) => { const i = g.itens[n][k]; return { q: i.q == null ? s.q : (s.q || 0) + i.q, pts: s.pts + i.pts }; }, { q: null, pts: 0 });
  const bots = n => jogos.some(g => g.p.jogadores.find(x => x.nome === n).killsBot != null) ? jogos.reduce((s, g) => s + (g.p.jogadores.find(x => x.nome === n).killsBot || 0), 0) : null;
  const celBot = b => '<td class="num' + (b ? ' bots' : ' sub') + '">' + (b == null ? '-' : b) + '</td>';
  const notas = Object.fromEntries(d.lista.map(x => [x.nome, x.nota])), tot = n => notas[n];
  const vitorias = n => jogos.filter(g => maior(J.map(m => totalDe(g.itens[m]))) === totalDe(g.itens[n])).length;
  // painel do dia: calendário de um lado; do outro o campeão em destaque e os demais abaixo
  const lider = d.lista[0].nota, dataLonga = new Date(mvpDia + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  const detalhe = x => comBot(soma(x.nome, 'kill').q, bots(x.nome)) + ' kills · melhor nota em ' + vitorias(x.nome) + ' de ' + d.partidas;
  const vt = x => 'view-transition-name:rank-' + dados.jogadores.indexOf(x.nome);
  const [campeao, ...demais] = d.lista;
  const cab = '<div class="card painel-dia">' + calendario() + '<div class="placar-dia">'
    + '<div class="campeao' + (d.mvp ? '' : ' sem-mvp') + '" style="--c:' + cor(campeao.nome) + ';' + vt(campeao) + '"><span class="campeao-data">' + (d.mvp ? 'MVP' : d.conta ? 'Empate' : 'Na frente') + ' · ' + dataLonga + '</span>'
    + '<span class="campeao-nome">' + esc(campeao.nome) + '</span><span class="campeao-pts">' + num(campeao.nota) + ' pontos</span><span>' + detalhe(campeao) + '</span></div>'
    + demais.map(x => '<div class="vice" style="' + vt(x) + '"><span class="vice-pos">' + (d.lista.filter(y => y.nota > x.nota).length + 1) + 'º</span><div><div class="vice-nome">' + ponto(x.nome) + ' ' + esc(x.nome) + '</div><div class="sub">' + detalhe(x) + '</div></div>'
      + '<div class="vice-pts">' + num(x.nota) + '<span class="sub">' + (lider - x.nota ? 'faltam ' + pts(lider - x.nota) : 'empate') + '</span></div></div>').join('') + '</div></div>';
  const aviso = !d.conta ? '<div class="aviso">' + (mvpDia === hoje ? 'Parcial: ' + d.partidas + ' de ' + MIN_PARTIDAS_DIA + ' partidas do trio. Ainda não conta, ' + (MIN_PARTIDAS_DIA - d.partidas === 1 ? 'falta 1' : 'faltam ' + (MIN_PARTIDAS_DIA - d.partidas)) + ' para valer MVP.' : 'Dia sem contar: só ' + plural(d.partidas, 'partida', 'partidas') + ' do trio, e o mínimo é ' + MIN_PARTIDAS_DIA + '.') + '</div>' : !d.mvp ? '<div class="aviso">Empate na maior nota: dia sem MVP.</div>' : '';
  const antigo = d.semBonus ? '<div class="sub" style="margin-top:8px">Partidas antigas, que já saíram da PUBG: sem os bônus de 1 fora e sozinho ("-"), e com bots no dano, nas derrubadas e nas assistências.</div>' : '';
  const cel = (i, top) => '<td class="num' + (top ? ' top' : '') + '">' + (i.q == null ? '-' : pts(i.pts) + '<span class="parte">' + fmt(i.q) + '</span>') + '</td>';
  const resumo = '<div class="card" style="margin-bottom:16px"><h2>De onde vieram os pontos <span class="sub">' + dm(mvpDia) + ' · pontos em cima, quantidade embaixo</span></h2><div class="rolagem"><table class="tso tmvp itens"><tr><th>Item</th><th class="num">Vale</th>' + J.map(n => '<th class="num">' + ponto(n) + ' ' + esc(n) + '</th>').join('') + '</tr>'
    + ITENS_REGRA.map(([k, nome]) => { const l = J.map(n => soma(n, k)), m = maior(l.map(i => i.pts)); return '<tr><td>' + nome + '</td><td class="num sub">' + pts(dados.regras.pontos[k]) + '</td>' + l.map(i => cel(i, i.pts === m)).join('') + '</tr>'; }).join('')
    + '<tr class="linha-bots"><td>Kills em bot <span class="sub">não valem ponto</span></td><td class="num sub">0</td>' + J.map(n => celBot(bots(n))).join('') + '</tr>'
    + '<tr class="grupo"><td>Total</td><td></td>' + J.map(n => '<td class="num so' + (d.lista[0].nome === n && d.lista[0].nota > d.lista[1].nota ? ' top' : '') + '">' + pts(tot(n)) + '</td>').join('') + '</tr></table></div>' + antigo + '</div>';
  // cada partida é uma linha recolhida com os pontos de cada um; só a mais nova abre sozinha
  const partidas = jogos.map(({ p, itens }, q) => {
    const m = maior(J.map(n => totalDe(itens[n])));
    return '<details class="pt' + (p.colocacao === 1 ? ' venceu' : '') + '"' + (q ? '' : ' open') + '><summary class="pt-cab"><b>' + horaBR(p.data) + '</b><b>' + esc(mapa(p.mapa)) + '</b>' + (p.colocacao === 1 ? '<span class="tag win">Vitória #1</span>' : '<span>#' + p.colocacao + ' <span class="sub">de ' + p.totalTimes + '</span></span>')
      + '<span class="pt-notas">' + J.map(n => '<span class="' + (totalDe(itens[n]) === m ? 'top' : '') + '">' + ponto(n) + ' ' + pts(totalDe(itens[n])) + '</span>').join('') + '</span></summary><div class="pt-acao"><button class="filtro" data-ver="' + p.id + '">Ver partida</button></div><div class="rolagem"><table class="tso tmvp"><tr><th>Jogador</th>' + ITENS_REGRA.map(([, , , curto]) => '<th class="num">' + curto + '</th>' + (curto === 'Kills' ? '<th class="num" data-tip="Kills em bot: não valem ponto">Bots</th>' : '')).join('') + '<th class="num">Pontos</th></tr>'
      + J.map(n => { const t = totalDe(itens[n]); return '<tr><td class="nome">' + ponto(n) + ' ' + esc(n) + '</td>' + ITENS_REGRA.map(([k]) => cel(itens[n][k], false) + (k === 'kill' ? celBot(p.jogadores.find(x => x.nome === n).killsBot) : '')).join('') + '<td class="num so' + (t === m ? ' top' : '') + '">' + pts(t) + '</td></tr>'; }).join('') + '</table></div></details>';
  }).join('');
  return escolha + aviso + cab + resumo +'<div class="card"><h2>Partida por partida <span class="sub">' + plural(d.partidas, 'partida', 'partidas') + ' do trio, da mais nova para a mais antiga</span><button class="filtro" data-ir="regras" style="margin-left:auto">Ver pontuação</button></h2>' + partidas + '</div>';
}
// ---------- MVP: resumo geral do período ----------
// Mesma base do MVP: só partidas dos três juntos, em dias com o mínimo de partidas.
const dmk = k => k.slice(8, 10) + '/' + k.slice(5, 7);
function calendarioIntervalo(todos, de, ate, op = {}) {
  const hoje = diaBR(Date.now()), primeiro = Object.keys(todos).sort()[0];
  const { attrMes, attrDia } = op, mes = op.mes || (ate > hoje ? hoje : ate).slice(0, 7), [ano, m] = mes.split('-').map(Number);
  const outroMes = salto => new Date(Date.UTC(ano, m - 1 + salto, 1)).toISOString().slice(0, 7);
  const seta = (alvo, pode, rot, sinal) => '<button class="seta" aria-label="' + rot + '"' + (pode ? ' data-' + attrMes + '="' + alvo + '"' : ' disabled') + '>' + sinal + '</button>';
  let h = '<div class="mcal intervalo"><div class="mcal-mes">' + seta(outroMes(-1), mes > primeiro.slice(0, 7), 'Mês anterior', '‹')
    + '<b>' + new Date(ano, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) + '</b>'
    + seta(outroMes(1), mes < hoje.slice(0, 7), 'Mês seguinte', '›') + '</div><div class="mcal-grade">'
    + [...'DSTQQSS'].map(s => '<span>' + s + '</span>').join('') + '<i></i>'.repeat(new Date(ano, m - 1, 1).getDay());
  for (let n = 1; n <= new Date(ano, m, 0).getDate(); n++) {
    const k = mes + '-' + String(n).padStart(2, '0'), x = todos[k];
    const classes = 'mcal-dia' + (op.classe ? op.classe(x) : x?.conta && x.mvp ? ' com-mvp' : x ? ' aberto' : '') + (k >= de && k <= ate ? ' dentro' : ' fora') + (k === de || k === ate ? ' ponta' : '');
    const info = op.info ? op.info(x) : !x ? 'Sem partida dos três' : !x.conta ? 'Dia sem contar' : x.mvp ? 'MVP: ' + esc(x.mvp) : 'Empate';
    h += '<button class="' + classes + '" title="' + info + '"' + (k >= primeiro && k <= hoje ? ' data-' + attrDia + '="' + k + '"' : ' disabled') + (!op.cor && x?.conta && x.mvp ? ' style="--c:' + cor(x.mvp) + '"' : '') + '>' + n + '</button>';
  }
  return h + '</div></div>';
}
const unicoMaior = l => { const m = Math.max(...l); return m > 0 && l.filter(v => v === m).length === 1 ? l.indexOf(m) : -1; };

// tudo o que a tela mostra de um jogador no período
function perfilResumo(n, jogos, ds) {
  const xs = jogos.map(p => p.jogadores.find(x => x.nome === n)), T = xs.length, soma = f => xs.reduce((s, x) => s + (f(x) || 0), 0);
  const comTel = xs.filter(x => x.tel?.lado), comReceb = xs.filter(x => x.tel?.recebido), comGran = xs.filter(x => x.tel?.granadas);
  const granada = g => comGran.reduce((s, x) => s + (x.tel.granadas[g]?.n || 0), 0), vivoDe = p => p.jogadores.find(x => x.nome === n).tempoVivo;
  const pegou = arma => soma(x => x.tel?.armas?.[arma]?.p), acertos = parte => soma(x => x.tel?.hits?.[parte]);
  let jejum = 0, semKill = 0; jogos.slice().sort((x, y) => x.data.localeCompare(y.data)).forEach(p => { semKill = p.jogadores.find(x => x.nome === n).kills ? 0 : semKill + 1; jejum = Math.max(jejum, semKill); });
  const ergueu = {}; xs.forEach(x => Object.entries(x.tel?.levantou || {}).forEach(([q, v]) => { ergueu[q] = (ergueu[q] || 0) + v; }));
  const baba = Object.entries(ergueu).sort((x, y) => y[1] - x[1])[0] || ['', 0];
  const itens = {}; xs.map(itensDe).forEach(i => { for (const k in i) itens[k] = (itens[k] || 0) + i[k].pts; });
  const armas = {}; xs.forEach(x => Object.entries(x.tel?.armas || {}).forEach(([a, v]) => { const s = armas[a] ??= { k: 0, dano: 0 }; s.k += v.k; s.dano += v.dano; }));
  const arma = Object.entries(armas).sort((a, b) => b[1].k - a[1].k || b[1].dano - a[1].dano)[0];
  let seq = 0, melhorSeq = 0; ds.forEach(d => { seq = d.mvp === n ? seq + 1 : 0; melhorSeq = Math.max(melhorSeq, seq); });
  const kills = soma(x => x.kills), pontos = soma(pontosDe), killsTel = comTel.reduce((s, x) => s + x.kills, 0);
  return { n, T, xs, itens, kills, pontos, bots: soma(x => x.killsBot), mvps: ds.filter(d => d.mvp === n).length, melhorSeq,
    melhorNota: jogos.filter(p => p.jogadores[unicoMaior(p.jogadores.map(pontosDe))]?.nome === n).length,
    zeradas: xs.filter(x => !x.kills).length, dano: soma(x => x.dano), assists: soma(x => x.assists), revives: soma(x => x.revives), dbnos: soma(x => x.dbnos),
    hs: soma(x => x.headshots), vivo: soma(x => x.tempoVivo), dist: Math.max(0, ...xs.map(x => x.maiorKill || 0)), boosts: soma(x => x.boosts), curas: soma(x => x.heals),
    so: comTel.reduce((s, x) => s + x.tel.lado.so, 0), killsTel, recebido: comReceb.length ? comReceb.reduce((s, x) => s + (x.tel.recebido.inimigo || 0), 0) / comReceb.length : null,
    maxKills: Math.max(0, ...xs.map(x => x.kills || 0)), maxDano: Math.max(0, ...xs.map(x => x.dano || 0)), um: comTel.reduce((s, x) => s + x.tel.lado.um, 0),
    fumaca: granada('Smoke Grenade'), molotov: granada('Molotov Cocktail'), aPe: soma(x => x.aPe), carro: soma(x => x.carro), nado: soma(x => x.nado),
    levantado: soma(x => Object.values(x.tel?.levantadoPor || {}).reduce((s, v) => s + v, 0)), zona: comReceb.reduce((s, x) => s + (x.tel.recebido.zona || 0), 0),
    jejum, baba, semDano: xs.filter(x => x.dano < 1).length, menorDano: jogos.filter(p => { const eu = p.jogadores.find(x => x.nome === n); return p.jogadores.every(y => y === eu || y.dano > eu.dano); }).length,
    carona: jogos.filter(p => p.colocacao <= 10 && !p.jogadores.find(x => x.nome === n).kills).length, rojao: comGran.filter(x => x.tel.granadas['Frag Grenade']?.n && !x.tel.granadas['Frag Grenade'].dano).length,
    picareta: pegou('Pickaxe'), frigideira: pegou('Pan'), quedas: soma(x => x.tel?.quedas?.length), pelvis: acertos('pelvis'), perna: acertos('perna'), maxCuras: Math.max(0, ...xs.map(x => x.heals || 0)),
    cedo: xs.filter(x => x.morte !== 'alive' && x.tempoVivo < 180).length, tombo: comReceb.reduce((s, x) => s + (x.tel.recebido.outros || 0), 0), soDerrubou: xs.filter(x => x.dbnos && !x.kills).length,
    mortoDe: Math.max(0, ...xs.map(x => x.tel?.mortoPor?.dist || 0)), seMatou: xs.filter(x => x.morte === 'suicide').length, maxArmas: Math.max(0, ...xs.map(x => x.armasPegas || 0)), luz: granada('Flashbang'),
    quase: xs.filter(x => x.dano >= 200 && !x.kills).length,
    ultimo: jogos.filter(p => p.jogadores.every(y => y.nome === n || y.tempoVivo < vivoDe(p))).length,
    primeiro: jogos.filter(p => p.jogadores.every(y => y.nome === n ? y.morte !== 'alive' : y.tempoVivo > vivoDe(p))).length,
    gran: comGran.reduce((s, x) => s + Object.values(x.tel.granadas).reduce((q, g) => q + g.n, 0), 0), arma: arma && arma[1].k ? { nome: arma[0], k: arma[1].k } : null };
}

// títulos: cada um vai para quem lidera sozinho aquele número no período
const TITULOS = [
  ['Artilheiro', 'mais kills em humanos', j => j.kills, j => plural(j.kills, 'kill', 'kills')],
  ['Lobo solitário', 'mais kills com os outros dois caídos ou mortos', j => j.so, j => plural(j.so, 'kill sozinho', 'kills sozinho')],
  ['Garçom', 'mais assistências', j => j.assists, j => plural(j.assists, 'assistência', 'assistências')],
  ['Médico', 'quem mais levantou companheiro', j => j.revives, j => plural(j.revives, 'revive', 'revives')],
  ['Sniper', 'maior distância de kill', j => j.dist, j => fmt(j.dist) + ' m'],
  ['Cabeceador', 'mais headshots', j => j.hs, j => plural(j.hs, 'headshot', 'headshots')],
  ['Granadeiro', 'mais granadas usadas', j => j.gran, j => plural(j.gran, 'granada', 'granadas')],
  ['Sobrevivente', 'mais tempo vivo por partida', j => j.vivo / j.T, j => tempo(j.vivo / j.T) + ' por partida'],
  ['Derruba-poste', 'mais derrubadas', j => j.dbnos, j => plural(j.dbnos, 'derrubada', 'derrubadas')],
  ['Dia de fúria', 'mais kills em uma partida', j => j.maxKills, j => plural(j.maxKills, 'kill', 'kills') + ' em uma partida'],
  ['Trator', 'maior dano em uma partida', j => Math.round(j.maxDano), j => fmt(j.maxDano) + ' de dano em uma partida'],
  ['Segura as pontas', 'mais kills com 1 companheiro caído ou morto', j => j.um, j => plural(j.um, 'kill', 'kills') + ' com 1 fora'],
  ['Incendiário', 'mais molotovs usados', j => j.molotov, j => plural(j.molotov, 'molotov', 'molotovs')],
  ['Mágico', 'mais granadas de fumaça usadas', j => j.fumaca, j => plural(j.fumaca, 'fumaça', 'fumaças')],
  ['Último dos moicanos', 'mais vezes o último do trio vivo', j => j.ultimo, j => plural(j.ultimo, 'vez', 'vezes')],
  ['Maratonista', 'mais distância a pé', j => Math.round(j.aPe), j => fmt(j.aPe / 1000, 1) + ' km a pé'],
  ['Energético', 'mais boosts usados', j => j.boosts, j => plural(j.boosts, 'boost', 'boosts')],
  ['Uber', 'mais distância de veículo', j => Math.round(j.carro), j => fmt(j.carro / 1000, 1) + ' km de veículo'],
  ['Peixe', 'mais distância nadando', j => Math.round(j.nado), j => fmt(j.nado) + ' m nadando'],
  ['Farmácia', 'mais curas usadas', j => j.curas, j => plural(j.curas, 'cura', 'curas')],
];
const ZOEIRA = [
  ['Saco de pancada', 'mais dano recebido de inimigos por partida', j => j.recebido || 0, j => fmt(j.recebido) + ' por partida'],
  ['Caça-bot', 'mais kills em bot, que não valem ponto', j => j.bots, j => plural(j.bots, 'bot', 'bots')],
  ['Paz e amor', 'mais partidas sem kill', j => j.zeradas, j => plural(j.zeradas, 'partida', 'partidas') + ' sem kill'],
  ['Cliente do SAMU', 'mais vezes levantado pelos outros', j => j.levantado, j => 'levantado ' + plural(j.levantado, 'vez', 'vezes')],
  ['Abre o caixão', 'mais vezes o primeiro do trio a morrer', j => j.primeiro, j => plural(j.primeiro, 'vez', 'vezes')],
  ['Amigo do gás', 'mais dano recebido da zona', j => Math.round(j.zona), j => fmt(j.zona) + ' de dano da zona'],
  ['Quase', 'mais partidas com 200 ou mais de dano e nenhuma kill', j => j.quase, j => plural(j.quase, 'partida', 'partidas') + ' com 200+ de dano e 0 kill'],
  ['Turista', 'mais partidas sem causar nenhum dano', j => j.semDano, j => plural(j.semDano, 'partida', 'partidas') + ' sem dano'],
  ['Jejum', 'mais partidas seguidas sem kill', j => j.jejum, j => plural(j.jejum, 'partida', 'partidas') + ' sem kill em sequência'],
  ['Café com leite', 'mais vezes com o menor dano do trio', j => j.menorDano, j => plural(j.menorDano, 'vez', 'vezes')],
  ['Mochilinha', 'mais vezes no top 10 sem nenhuma kill', j => j.carona, j => plural(j.carona, 'vez', 'vezes')],
  ['Babá', 'mais vezes levantando o mesmo amigo', j => j.baba[1], j => (j.baba[0] ? 'levantou ' + esc(j.baba[0]) + ' ' : '') + plural(j.baba[1], 'vez', 'vezes')],
  ['Festa junina', 'mais partidas jogando granada de fragmentação sem acertar ninguém (bot não conta)', j => j.rojao, j => plural(j.rojao, 'partida', 'partidas')],
  ['Minerador', 'mais picaretas pegas', j => j.picareta, j => plural(j.picareta, 'picareta', 'picaretas')],
  ['João-bobo', 'mais vezes derrubado', j => j.quedas, j => 'derrubado ' + plural(j.quedas, 'vez', 'vezes')],
  ['Quebra-ovos', 'mais tiros acertados na pélvis', j => j.pelvis, j => plural(j.pelvis, 'tiro', 'tiros')],
  ['Canelada', 'mais tiros acertados na perna', j => j.perna, j => plural(j.perna, 'tiro', 'tiros')],
  ['Masterchef', 'mais frigideiras pegas', j => j.frigideira, j => plural(j.frigideira, 'frigideira', 'frigideiras')],
  ['Múmia', 'mais curas em uma partida', j => j.maxCuras, j => plural(j.maxCuras, 'cura', 'curas') + ' em uma partida'],
  ['Miojo', 'mais mortes antes de 3 minutos', j => j.cedo, j => plural(j.cedo, 'vez', 'vezes')],
  ['Dublê', 'mais dano sem ser de inimigo nem da zona (queda, por exemplo)', j => Math.round(j.tombo), j => fmt(j.tombo) + ' de dano'],
  ['Amaciante', 'mais partidas em que derrubou alguém e saiu sem kill', j => j.soDerrubou, j => plural(j.soDerrubou, 'partida', 'partidas')],
  ['Outdoor', 'morto de mais longe', j => Math.round(j.mortoDe), j => 'morto de ' + fmt(j.mortoDe) + ' m'],
  ['Homem-bomba', 'mais vezes que se matou', j => j.seMatou, j => plural(j.seMatou, 'vez', 'vezes')],
  ['Camelô', 'mais armas pegas em uma partida', j => j.maxArmas, j => plural(j.maxArmas, 'arma', 'armas') + ' em uma partida'],
  ['Paparazzi', 'mais granadas de luz usadas', j => j.luz, j => plural(j.luz, 'granada', 'granadas')],
];

// linhas: pontos por partida em cada dia, dia mais novo à esquerda
function linhasResumo(ks, dias) {
  const J = dados.jogadores, media = (k, n) => dias[k].lista.find(x => x.nome === n).nota / dias[k].partidas;
  const W = Math.max(1200, ks.length * 80), H = 250, x0 = 44, base = 206, topo = 14, larg = W - x0 - 12;
  const bruto = Math.max(1, ...ks.flatMap(k => J.map(n => media(k, n)))), passo = [50, 100, 200, 250, 500, 1000].find(p => bruto / p <= 5) || Math.ceil(bruto / 5), teto = Math.ceil(bruto / passo) * passo;
  const X = i => x0 + larg * (i + .5) / ks.length, Y = v => base - v / teto * (base - topo);
  let s = '';
  for (let v = 0; v <= teto; v += passo) s += `<line x1="${x0}" x2="${W - 12}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--linha2)"/><text x="${x0 - 8}" y="${Y(v) + 4}" class="r-eixo">${fmt(v)}</text>`;
  J.forEach(n => { s += `<polyline points="${ks.map((k, i) => X(i) + ',' + Y(media(k, n))).join(' ')}" fill="none" stroke="${cor(n)}" stroke-width="2" stroke-linejoin="round"/>`
    + ks.map((k, i) => `<circle cx="${X(i)}" cy="${Y(media(k, n))}" r="${dias[k].mvp === n ? 6 : 4}" fill="${cor(n)}" stroke="var(--painel)" stroke-width="2"/>`).join(''); });
  ks.forEach((k, i) => {
    const tip = '<b>' + dmk(k) + '</b> <span class="sub">' + plural(dias[k].partidas, 'partida', 'partidas') + '</span><br>' + dias[k].lista.map(x => ponto(x.nome) + ' ' + esc(x.nome) + ' <b>' + fmt(media(k, x.nome)) + '</b> por partida' + (dias[k].mvp === x.nome ? ' · MVP' : '')).join('<br>');
    s += `<text x="${X(i)}" y="${base + 22}" class="g-dia">${dmk(k)}</text><text x="${X(i)}" y="${base + 38}" class="g-sub">${plural(dias[k].partidas, 'partida', 'partidas')}</text>`
      + `<rect class="g-hit" x="${X(i) - larg / ks.length / 2}" y="${topo}" width="${larg / ks.length}" height="${base - topo}" data-mvpdia="${k}" data-tip="${esc(tip)}"/>`;
  });
  return '<div class="legenda">' + J.map(n => '<span>' + ponto(n) + ' ' + esc(n) + '</span>').join('') + '</div><div class="rolagem"><svg class="grafico" viewBox="0 0 ' + W + ' ' + H + '" width="100%" style="min-width:' + Math.max(760, ks.length * 60) + 'px">' + s + '</svg></div>';
}

// radar: um eixo por item da regra, cada eixo na escala de quem mais pontuou nele
function radarEstilo(P) {
  const W = 480, H = 370, cx = W / 2, cy = H / 2, R = 135, N = ITENS_REGRA.length;
  const pos = (i, r) => { const g = -Math.PI / 2 + i * 2 * Math.PI / N; return [cx + r * Math.cos(g), cy + r * Math.sin(g)]; };
  const xy = (i, r) => pos(i, r).map(v => v.toFixed(1)).join(','), eixos = ITENS_REGRA.map((_, i) => i);
  const maior = ITENS_REGRA.map(([k]) => Math.max(0, ...P.map(j => j.itens[k] || 0)));
  const raio = (j, i) => maior[i] ? (j.itens[ITENS_REGRA[i][0]] || 0) / maior[i] * R : 0;
  let s = [.25, .5, .75, 1].map(q => '<polygon points="' + eixos.map(i => xy(i, R * q)).join(' ') + '" fill="none" class="rad-teia"/>').join('');
  s += eixos.map(i => { const [x, y] = pos(i, R), [tx, ty] = pos(i, R + 16), c = Math.cos(-Math.PI / 2 + i * 2 * Math.PI / N);
    return '<line x1="' + cx + '" y1="' + cy + '" x2="' + x + '" y2="' + y + '" class="rad-teia"/><text x="' + tx + '" y="' + (ty + 4) + '" class="rad-rot" text-anchor="' + (Math.abs(c) < .1 ? 'middle' : c > 0 ? 'start' : 'end') + '">' + ITENS_REGRA[i][3] + '</text>'; }).join('');
  s += P.map(j => '<polygon points="' + eixos.map(i => xy(i, raio(j, i))).join(' ') + '" fill="' + cor(j.n) + '" fill-opacity=".14" stroke="' + cor(j.n) + '" stroke-width="2" stroke-linejoin="round"/>').join('');
  s += P.map(j => eixos.map(i => { const [x, y] = pos(i, raio(j, i)); return '<circle cx="' + x + '" cy="' + y + '" r="4" fill="' + cor(j.n) + '" stroke="var(--painel)" stroke-width="2"/>'; }).join('')).join('');
  s += eixos.map(i => { const [k, nome] = ITENS_REGRA[i], tip = '<b>' + esc(nome) + '</b><br>' + P.map(j => ponto(j.n) + ' ' + esc(j.n) + ' <b>' + fmt(j.itens[k] || 0) + '</b> pts <span class="sub">' + fmt(pct(j.itens[k] || 0, j.pontos)) + '% dos pontos</span>').join('<br>');
    return '<polygon class="g-hit" points="' + cx + ',' + cy + ' ' + xy(i - .5, R + 34) + ' ' + xy(i + .5, R + 34) + '" data-tip="' + esc(tip) + '"/>'; }).join('');
  return '<div class="legenda">' + P.map(j => '<span>' + ponto(j.n) + ' ' + esc(j.n) + '</span>').join('') + '</div><svg class="radar" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Radar do estilo de jogo">' + s + '</svg>';
}

function vResumo(todos) {
  let J = dados.jogadores;
  const contam = Object.keys(todos).filter(k => todos[k].conta).sort().reverse();
  if (!contam.length) return '<div class="vazio">Nenhum dia com ' + MIN_PARTIDAS_DIA + ' partidas do trio ainda.</div>';
  const [deEsc, ateEsc] = intervaloPer(), de = deEsc || contam[contam.length - 1], ate = ateEsc || diaBR(Date.now()), dentro = k => k >= de && k <= ate, ks = contam.filter(dentro);
  const foraRegra = Object.keys(todos).filter(k => dentro(k) && !todos[k].conta).length;
    const filtro = '<div class="filtros-kills">' + blocoPeriodo(contam.flatMap(k => todos[k].jogos), { dias: todos })
    + '<div class="sub">' + plural(ks.length, 'dia contando', 'dias contando') + (foraRegra ? ' · ' + plural(foraRegra, 'dia fora da regra', 'dias fora da regra') : '') + '</div></div>';
  if (!ks.length) return filtro + '<div class="vazio">Nenhum dia com ' + MIN_PARTIDAS_DIA + ' partidas ou mais do trio neste período.</div>';
  const jogos = ks.flatMap(k => todos[k].jogos), ds = ks.slice().reverse().map(k => todos[k]), P = J.map(n => perfilResumo(n, jogos, ds)).sort((a, b) => b.mvps - a.mvps || b.pontos - a.pontos), T = jogos.length;
  J = P.map(j => j.n); // tabelas na mesma ordem dos cards (ranking do período)
  const somaP = k => P.reduce((s, j) => s + j[k], 0), total = somaP('pontos'), top10 = jogos.filter(p => p.colocacao <= 10).length;

  // 1) o trio
  const trio = '<div class="kpis k6">' + kpi(ks.length, ks.length === 1 ? 'Dia jogado' : 'Dias jogados') + kpi(T, 'Partidas') + kpi(jogos.filter(p => p.colocacao === 1).length, 'Vitórias') + kpi(pct(top10, T), 'Top 10', 0, '%')
    + '<div class="kpi">' + num(somaP('kills')) + maisBot(somaP('bots')) + '<span>Kills do trio</span></div>' + kpi(total, 'Pontos do trio') + '</div>';

  // 2) cartão de cada jogador, com os títulos que ganhou
  const donosDe = lista => lista.map(([nome, desc, f, txt]) => { const i = unicoMaior(P.map(f)); return i < 0 ? null : { nome, n: J[i], txt: txt(P[i]), tip: '<b>' + nome + '</b>: ' + desc + '<br>' + P.slice().sort((x, y) => f(y) - f(x)).map(j => ponto(j.n) + ' ' + esc(j.n) + ' <b>' + txt(j) + '</b>').join('<br>') }; }).filter(Boolean), donos = donosDe(TITULOS), zoeira = donosDe(ZOEIRA);
  const chips = (lista, n, vazio) => '<div class="titulos">' + (lista.filter(t => t.n === n).map(t => '<span class="titulo" data-tip="' + esc(t.tip) + '"><b>' + t.nome + '</b> ' + t.txt + '</span>').join('') || '<span class="sub">' + vazio + '</span>') + '</div>';
  const ordem = P.slice().sort((a, b) => b.mvps - a.mvps || b.pontos - a.pontos);
  const cartoes = '<div class="placar">' + ordem.map((j, i) => '<div class="pl" style="border-top-color:' + cor(j.n) + '"><div class="pl-nome">' + ponto(j.n) + ' ' + esc(j.n) + (i === 0 && (j.mvps > ordem[1].mvps || j.pontos > ordem[1].pontos) ? ' <span class="tag mvp">MVP do período</span>' : '') + '</div>'
    + '<div class="pl-big">' + num(j.mvps) + '<small>' + (j.mvps === 1 ? 'MVP' : 'MVPs') + ' em ' + plural(ks.length, 'dia', 'dias') + '</small></div>'
    + '<div class="sub">' + fmt(j.pontos) + ' pontos · ' + comBot(j.kills, j.bots) + ' kills' + (j.melhorSeq > 1 ? ' · ' + j.melhorSeq + ' dias seguidos de MVP' : '') + '</div>'
    + '<div class="tit-rot">Títulos</div>' + chips(donos, j.n, 'Nenhum título no período.') + '<div class="tit-rot">Zoeira</div>' + chips(zoeira, j.n, 'Escapou da zoeira no período.')
    + (j.arma ? '<div class="arma-res">' + imgArma(j.arma.nome, 'arma-mini') + '<span><b>' + esc(j.arma.nome) + '</b> <span class="sub">arma com mais kills · ' + plural(j.arma.k, 'kill', 'kills') + '</span></span></div>' : '') + '</div>').join('') + '</div>';

  // 3) quem carregou: parte de cada um nos pontos, kills e dano do trio
  const fatia = (rot, k) => { const t = somaP(k); return '<div class="fatia"><span>' + rot + '</span><div class="fatias">' + P.map(j => t && j[k] ? '<i style="flex-grow:' + j[k] + ';background:' + cor(j.n) + '" data-tip="' + esc(ponto(j.n) + ' ' + esc(j.n) + ': <b>' + fmt(j[k]) + '</b> de ' + fmt(t)) + '">' + fmt(pct(j[k], t)) + '%</i>' : '').join('') + '</div></div>'; };
  const carregou = '<div class="card carregou"><h2>Quem carregou o trio <span class="sub">parte de cada um no total</span></h2><div class="legenda">' + J.map(n => '<span>' + ponto(n) + ' ' + esc(n) + '</span>').join('') + '</div>'
    + fatia('Pontos', 'pontos') + fatia('Kills', 'kills') + fatia('Dano', 'dano') + fatia('Derrubadas', 'dbnos') + fatia('Assistências', 'assists') + fatia('Revives', 'revives')
    + fatia('Melhor nota da partida', 'melhorNota') + '</div>';

  // 4) estilo de jogo: radar com os pontos por item; a borda é o melhor dos três naquele item
  const estilo = '<div class="card"><h2>Estilo de jogo <span class="sub">pontos em cada item · a borda é o melhor dos três</span></h2>' + radarEstilo(P)
    + '<div class="rolagem"><table class="tso"><tr><th>Pontos</th>' + J.map(n => '<th class="num">' + ponto(n) + ' ' + esc(n) + '</th>').join('') + '</tr>'
    + ITENS_REGRA.map(([k, nome, , curto]) => { const l = P.map(j => j.itens[k] || 0), m = unicoMaior(l); return '<tr><td data-tip="' + esc(nome) + '">' + curto + '</td>' + l.map((v, q) => '<td class="num' + (q === m ? ' top' : '') + '">' + fmt(v) + '</td>').join('') + '</tr>'; }).join('') + '</table></div></div>';

  // 5) calendário de MVPs e evolução
  const calendario = '<div class="card" style="margin-bottom:16px"><h2>MVP de cada dia <span class="sub">mais novo à esquerda · clique para abrir o dia</span></h2><div class="cal">' + ks.map(k => { const d = todos[k], m = d.mvp;
    return '<button class="cal-d" data-mvpdia="' + k + '" style="border-top-color:' + (m ? cor(m) : 'var(--fraco)') + '"><b>' + dmk(k) + (d.semBonus ? ' *' : '') + '</b><span>' + (m ? esc(m) : 'empate') + '</span><span class="sub">' + pts(d.lista[0].nota) + ' pts' + (m ? ' · +' + pts(d.lista[0].nota - d.lista[1].nota) + ' do 2º' : '') + '</span></button>'; }).join('') + '</div></div>';
  const evolucao = '<div class="card" style="margin-bottom:16px"><h2>Pontos por partida em cada dia <span class="sub">mais novo à esquerda · bolinha maior = MVP do dia · clique para abrir o dia</span></h2>' + linhasResumo(ks, todos) + '</div>';

  // 6) indicadores lado a lado
  const porP = (k, d) => [j => j[k] / T, v => fmt(v, d)], perc = [null, v => fmt(v) + '%'];
  const IND = [
    ['Pontos por partida', ...porP('pontos', 0)], ['Kills por partida', ...porP('kills', 2)], ['Dano por partida', ...porP('dano', 0)], ['Derrubadas por partida', ...porP('dbnos', 2)],
    ['Assistências por partida', ...porP('assists', 2)], ['Revives por partida', ...porP('revives', 2)], ['Kills de headshot', j => pct(j.hs, j.kills), perc[1]],
    ['Kills sozinho', j => j.killsTel ? pct(j.so, j.killsTel) : null, perc[1]], ['Tempo vivo por partida', j => j.vivo / T, tempo], ['Melhor nota da partida', j => j.melhorNota, v => fmt(v) + ' de ' + T],
    ['Partidas sem kill', j => pct(j.zeradas, T), perc[1], true], ['Dano recebido por partida', j => j.recebido, v => fmt(v), true], ['Kills em bot', j => j.bots, v => fmt(v), true],
  ];
  const indicadores = '<div class="card"><h2>Indicadores <span class="sub">melhor número em destaque</span></h2><div class="rolagem"><table class="tso"><tr><th>Indicador</th>' + J.map(n => '<th class="num">' + ponto(n) + ' ' + esc(n) + '</th>').join('') + '</tr>'
    + IND.map(([rot, f, txt, menor]) => { const l = P.map(f), v = l.filter(x => x != null), m = menor ? Math.min(...v) : Math.max(...v), um = l.filter(x => x === m).length === 1;
      return '<tr><td>' + rot + (menor ? ' <span class="sub">menor é melhor</span>' : '') + '</td>' + l.map(x => '<td class="num' + (um && x === m ? ' top' : '') + '">' + (x == null ? '-' : txt(x)) + '</td>').join('') + '</tr>'; }).join('') + '</table></div></div>';

  // 7) por mapa: pontos por partida
  const mapas = {}; jogos.forEach(p => { const m = mapas[mapa(p.mapa)] ??= { n: 0, win: 0, col: 0, j: {} }; m.n++; m.col += p.colocacao; if (p.colocacao === 1) m.win++; p.jogadores.forEach(x => { m.j[x.nome] = (m.j[x.nome] || 0) + pontosDe(x); }); });
  const porMapa = '<div class="card"><h2>Por mapa <span class="sub">pontos por partida de cada um</span></h2><div class="rolagem"><table class="tso"><tr><th>Mapa</th><th class="num">Partidas</th><th class="num">Colocação média</th>' + J.map(n => '<th class="num">' + ponto(n) + ' ' + esc(n) + '</th>').join('') + '</tr>'
    + Object.entries(mapas).sort((a, b) => b[1].n - a[1].n).map(([nome, m]) => { const l = J.map(n => m.j[n] / m.n), i = unicoMaior(l); return '<tr><td>' + esc(nome) + (m.win ? ' <span class="tag win">' + plural(m.win, 'vitória', 'vitórias') + '</span>' : '') + '</td><td class="num">' + m.n + '</td><td class="num">#' + fmt(m.col / m.n, 1) + '</td>' + l.map((v, q) => '<td class="num' + (q === i ? ' top' : '') + '">' + fmt(v) + '</td>').join('') + '</tr>'; }).join('') + '</table></div></div>';

  // 8) recordes do período
  const rec = (rot, f, txt) => { let r = null; jogos.forEach(p => p.jogadores.forEach(x => { const v = f(x) || 0; if (v > (r?.v || 0)) r = { v, x, p }; }));
    return r ? '<div class="rec" data-ver="' + r.p.id + '"><span class="sub">' + rot + '</span><b>' + txt(r.x, r.v) + '</b><span>' + ponto(r.x.nome) + ' ' + esc(r.x.nome) + '</span><span class="sub">' + dataBR(r.p.data) + ' · ' + esc(mapa(r.p.mapa)) + '</span></div>' : ''; };
  const md = ks.map(k => ({ k, ...todos[k].lista[0] })).sort((a, b) => b.nota - a.nota)[0];
  const recs = '<div class="card" style="margin-bottom:16px"><h2>Recordes do período <span class="sub">clique para abrir</span></h2><div class="recs r5">'
    + rec('Melhor partida', pontosDe, (x, v) => pts(v) + ' <small>pts</small>')
    + '<div class="rec clica" data-mvpdia="' + md.k + '"><span class="sub">Melhor dia</span><b>' + pts(md.nota) + ' <small>pts</small></b><span>' + ponto(md.nome) + ' ' + esc(md.nome) + '</span><span class="sub">' + dmk(md.k) + ' · ' + plural(todos[md.k].partidas, 'partida', 'partidas') + '</span></div>'
    + rec('Mais kills numa partida', x => x.kills, x => comBot(x.kills, x.killsBot)) + rec('Mais dano numa partida', x => x.dano, (x, v) => fmt(v)) + rec('Maior distância de kill', x => x.maiorKill, (x, v) => fmt(v) + ' m') + '</div></div>';

  const antigos = ks.some(k => todos[k].semBonus);
  const rodape = '<div class="sub" style="margin-top:12px">Só partidas dos três juntos, em dias com ' + MIN_PARTIDAS_DIA + ' ou mais.' + (foraRegra ? ' Fora da conta: ' + plural(foraRegra, 'dia', 'dias') + ' com menos que isso.' : '') + ' Bot nunca conta.'
    + (antigos ? ' * Dia com partidas antigas, que já saíram da PUBG: sem os bônus de 1 fora e sozinho, com bots no dano, nas derrubadas e nas assistências, e fora dos números de granadas, dano recebido e kills sozinho.' : '') + '</div>';
  return filtro + trio + cartoes + calendario + '<div class="dupla igual">' + carregou + estilo + '</div>' + evolucao + '<div class="dupla igual">' + indicadores + porMapa + '</div>' + recs + rodape;
}

function vRegras() {
  const R = dados.regras, P = R.pontos;
  const linhas = ITENS_REGRA.map(([k, nome, obs]) => '<tr><td><b>' + nome + '</b></td><td class="num so">' + (k === 'umFora' || k === 'sozinho' ? '+' : '') + fmt(P[k], P[k] % 1 ? 1 : 0) + '</td><td class="sub quebra">' + obs + '</td></tr>').join('');
  const n = v => fmt(v, v % 1 ? 1 : 0);
  const exemplo = [['Os 3 em pé', P.kill], ['1 caído ou morto', P.kill + P.umFora], ['2 caídos ou mortos (sozinho)', P.kill + P.sozinho], ['Kill em bot', 0]].map(([s, v]) => '<tr><td>' + s + '</td><td class="num so">' + n(v) + '</td></tr>').join('');
  const edicao = R.podeEditar ? '<form id="formRegras" class="form-regras">' + ITENS_REGRA.map(([k, nome]) => '<label><span>' + nome + '</span><input type="number" name="' + k + '" min="0" max="1000" step="any" required value="' + P[k] + '"></label>').join('')
    + '<label><span>Senha</span><input type="password" name="senha" autocomplete="off" required></label><button>Salvar pontuação</button><div id="avisoRegras" class="sub" role="status"></div></form>'
    + '<div class="sub" style="margin-top:8px">Ao salvar, as notas de todos os dias são recalculadas com a pontuação nova, inclusive as dos dias que já passaram.</div>'
    : '<div class="sub">Edição desligada neste servidor (falta a variável SENHA_REGRAS).</div>';
  return '<div class="grade" style="grid-template-columns:1fr"><div class="card"><h2>Pontuação do MVP' + (R.alteradoEm ? ' <span class="sub">alterada em ' + dataBR(R.alteradoEm) + '</span>' : '') + '</h2><div class="rolagem"><table class="tso"><tr><th>Item</th><th class="num">Pontos</th><th>Como conta</th></tr>' + linhas + '</table></div></div>'
    + '<div class="card"><h2>Quanto vale cada kill</h2><table class="tso"><tr><th>Situação do trio</th><th class="num">Cada kill</th></tr>' + exemplo + '</table></div>'
    + '<div class="card"><h2>Regras</h2><ul class="regras"><li>Bot nunca conta: nem kill, nem dano, nem derrubada, nem assistência.</li><li>O MVP conta só partidas com os três juntos.</li><li>O dia precisa de ' + MIN_PARTIDAS_DIA + ' ou mais partidas do trio. Com menos, não tem MVP.</li><li>A nota é a soma dos pontos de todas as partidas do trio no dia. A maior nota é o MVP; nota igual é empate.</li>'
    + '<li>Dano só vale a cada 100 completos na partida: 99 = 0, 100 = ' + n(P.dano) + ', 199 = ' + n(P.dano) + ', 200 = ' + n(P.dano * 2) + ' pontos. O que sobra não passa para a partida seguinte.</li><li>Vitória: cada um que terminar vivo na partida ganha pelo trio leva ' + n(P.vitoria) + ' pontos, mesmo se terminar caído ou se morreu e voltou para a partida. Quem terminou morto não leva, mesmo com o time ganhando.</li><li>Vale a situação do time no instante em que o inimigo morre, não quando ele é derrubado.</li><li>O placar de "dias em 1º" é outra conta: olha só kills em humanos e segue o filtro escolhido, também com mínimo de ' + MIN_PARTIDAS_DIA + ' partidas no dia.</li></ul></div>'
    + '<div class="card"><h2>Editar pontuação <span class="sub">precisa da senha</span></h2>' + edicao + '</div></div>';
}
async function salvarRegras(form) {
  const aviso = form.querySelector('#avisoRegras'), bt = form.querySelector('button');
  const diz = (t, erro) => { aviso.textContent = t; aviso.style.color = erro ? 'var(--vermelho)' : 'var(--verde)'; };
  const pontos = Object.fromEntries(ITENS_REGRA.map(([k]) => [k, Number(form.elements[k].value)]));
  bt.disabled = true;
  try {
    const r = await fetch('/api/regras', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha: form.elements.senha.value, pontos }) });
    const j = await r.json();
    if (!r.ok) { diz(j.erro, true); return; }
    dados.regras = j; render();
    const n = $('#avisoRegras'); if (n) { n.textContent = 'Pontuação salva.'; n.style.color = 'var(--verde)'; }
  } catch (_) { diz('Não consegui falar com o servidor.', true); }
  finally { bt.disabled = false; }
}
// Destaques do dia: em empate aparecem todos os empatados.
function destaquesDia(d, lista) {
  const melhor = (k, txt) => { const max = Math.max(...lista.map(x => x[k])); return max > 0 ? lista.filter(x => x[k] === max).map(x => ponto(x.nome) + ' ' + esc(x.nome)).join(', ') + ' <b>' + txt(max) + '</b>' : '-'; };
  const pos = Math.min(...d.lista.map(p => p.colocacao)), vezes = d.lista.filter(p => p.colocacao === pos).length;
  const item = (rot, v) => '<div><span class="sub">' + rot + '</span><span>' + v + '</span></div>';
  return '<div class="destaques">' + item('Maior distância de kill', melhor('maiorKill', v => fmt(v) + ' m')) + item('Mais dano no dia', melhor('dano', v => fmt(v)))
    + item('Melhor colocação', '<b>#' + pos + '</b>' + (vezes > 1 ? ' <span class="sub">' + vezes + ' vezes</span>' : '')) + item('Quem mais levantou', melhor('revives', v => v + 'x')) + '</div>';
}
// Cada um soma só as partidas do grupo em que estava. Dia com menos de MIN_PARTIDAS_DIA não conta vitória.
// Um cartão por partida: linha do grupo (consolidado) e uma linha por jogador.
function cartaoPartida(p, quem) {
  const js = quem.map(n => p.jogadores.find(x => x.nome === n)).filter(Boolean);
  const hitsDe = x => x.tel?.hits ? Object.values(x.tel.hits).reduce((a, b) => a + b, 0) : null;
  const tipHits = lista => PARTES.map(([k, r]) => r + ': <b>' + lista.reduce((s, x) => s + (x.tel?.hits?.[k] || 0), 0) + '</b>').join('<br>');
  const v = (x, txt) => x == null ? '-' : txt ?? fmt(x);
  const td = (x, lista, get, txt, tip) => {
    const val = get(x), max = Math.max(...lista.map(y => get(y) || 0));
    return '<td class="num' + (lista.length > 1 && val > 0 && val === max ? ' top' : '') + '"' + (tip ? ' data-tip="' + esc(tip) + '"' : '') + '>' + v(val, txt) + '</td>';
  };
  const arma = x => {
    const l = Object.entries(x.tel?.armas || {}).sort((a, b) => b[1].dano - a[1].dano);
    if (!l.length) return '<td>-</td>';
    const tip = '<b>Armas de ' + esc(x.nome) + '</b><br>' + l.map(([a, s]) => esc(a) + ': ' + fmt(s.dano) + ' dano · ' + comBot(s.k, s.kb) + ' kills · ' + s.d + ' derrub.').join('<br>');
    return '<td data-tip="' + esc(tip) + '">' + (l[0][1].dano > 0 ? celArma(l[0][0]) : '-') + '</td>';
  };
  const morte = x => {
    const m = x.tel?.mortoPor;
    if (!m) return x.morte === 'alive' ? '<span class="vivo">sobreviveu</span>' : '-';
    return (m.nome ? esc(m.nome) + (m.bot ? ' <span class="tag">bot</span>' : '') + ' · ' : '') + esc(m.arma) + (m.nome ? ' · ' + m.dist + ' m' : '') + ' · ' + tempo(m.t);
  };
  // dados que só existem nas partidas com o resumo novo da telemetria: sem eles, "-"
  const nomes = o => Object.entries(o || {}).map(([n, q]) => esc(n) + (q > 1 ? ' ' + q + 'x' : '')).join(', ');
  const receb = x => x.tel?.recebido ? x.tel.recebido.inimigo : null;
  const caiu = x => x.tel?.quedas ? x.tel.quedas.length : null;
  const granas = x => x.tel?.granadas ? Object.values(x.tel.granadas).reduce((s, g) => s + g.n, 0) : null;
  const somaTel = get => { const l = js.map(get).filter(y => y != null); return '<td class="num">' + (l.length ? fmt(l.reduce((a, b) => a + b, 0)) : '-') + '</td>'; };
  const parte = (x, k) => { const tot = somaDe(js, k); return js.length > 1 && tot ? '<span class="parte">' + fmt(x[k] / tot * 100) + '%</span>' : ''; };
  const tipReceb = x => { const r = x.tel?.recebido; return r ? '<b>' + esc(x.nome) + '</b><br>De inimigos: <b>' + fmt(r.inimigo) + '</b><br>Zona azul: ' + fmt(r.zona) + '<br>Queda, fogo amigo e próprio: ' + fmt(r.outros) + '<br>Causou ' + fmt(x.dano) + (r.inimigo ? ' · ' + fmt(x.dano / r.inimigo, 2) + ' para cada 1 recebido' : '') : ''; };
  const tipQuedas = x => caiu(x) ? '<b>Quem derrubou ' + esc(x.nome) + '</b><br>' + x.tel.quedas.map(q => tempo(q.t) + ' · ' + (q.nome ? esc(q.nome) + (q.bot ? ' (bot)' : '') + ' · ' : '') + esc(q.arma)).join('<br>')
    + (nomes(x.tel.levantadoPor) ? '<br>Levantado por: <b>' + nomes(x.tel.levantadoPor) + '</b>' : '') : '';
  const tipLevantou = x => nomes(x.tel?.levantou) ? '<b>' + esc(x.nome) + '</b> levantou: ' + nomes(x.tel.levantou) : '';
  const tipGranas = x => Object.keys(x.tel?.granadas || {}).length ? '<b>Granadas de ' + esc(x.nome) + '</b><br>' + Object.entries(x.tel.granadas).map(([g, s]) => esc(g) + ': ' + s.n + (s.dano ? ' · ' + fmt(s.dano) + ' dano' : '')).join('<br>') : '';
  const tipDist = x => x.aPe != null ? '<b>' + esc(x.nome) + '</b><br>A pé: ' + fmt(x.aPe / 1000, 1) + ' km<br>De veículo: ' + fmt(x.carro / 1000, 1) + ' km<br>Nadando: ' + fmt(x.nado) + ' m<br>Atropelamentos: ' + x.atropelou : '';
  const soma = k => '<td class="num">' + fmt(somaDe(js, k)) + '</td>';
  const comHits = js.filter(x => hitsDe(x) != null);
  const grupo = '<tr class="grupo"><td>Grupo</td><td class="num kills">' + comBot(somaDe(js, 'kills'), somaDe(js, 'killsBot')) + '</td>'
    + soma('dbnos') + soma('assists') + soma('dano') + somaTel(receb) + soma('headshots') + '<td class="num">' + fmt(Math.max(...js.map(x => x.maiorKill))) + ' m</td>'
    + somaTel(caiu) + soma('revives') + soma('heals') + soma('boosts') + somaTel(granas) + '<td></td><td></td><td></td><td class="num"' + (comHits.length ? ' data-tip="' + esc('<b>Acertos do grupo</b><br>' + tipHits(comHits)) + '">' + fmt(comHits.reduce((s, x) => s + hitsDe(x), 0)) : '>-') + '</td><td></td></tr>';
  const linhas = quem.map(n => {
    const x = js.find(y => y.nome === n);
    if (!x) return '<tr class="fora"><td>' + ponto(n) + ' ' + esc(n) + '</td><td colspan="17" class="sub">não jogou</td></tr>';
    const c = (k, txt, tip) => td(x, js, y => y[k], txt, tip);
    const semTop = (get, tip) => '<td class="num"' + (tip ? ' data-tip="' + esc(tip) + '"' : '') + '>' + v(get(x)) + '</td>';   // levar dano e cair não é destaque
    return '<tr><td class="nome">' + ponto(n) + ' ' + esc(n) + '</td>' + td(x, js, y => y.kills, comBot(x.kills, x.killsBot) + parte(x, 'kills')).replace('class="num', 'class="num kills')
      + c('dbnos') + c('assists') + c('dano', fmt(x.dano) + parte(x, 'dano')) + semTop(receb, tipReceb(x)) + c('headshots') + c('maiorKill', fmt(x.maiorKill) + ' m') + semTop(caiu, tipQuedas(x)) + c('revives', undefined, tipLevantou(x)) + c('heals') + c('boosts') + td(x, js, granas, undefined, tipGranas(x))
      + c('distancia', fmt(x.distancia / 1000, 1) + ' km', tipDist(x)) + c('tempoVivo', tempo(x.tempoVivo)) + arma(x)
      + td(x, js, hitsDe, undefined, hitsDe(x) != null ? '<b>Acertos de ' + esc(n) + '</b><br>' + tipHits([x]) : '') + '<td class="sub">' + morte(x) + '</td></tr>';
  }).join('');
  return '<div class="pt' + (p.colocacao === 1 ? ' venceu' : '') + '"><div class="pt-cab"><b>' + horaBR(p.data) + '</b><b>' + esc(mapa(p.mapa)) + '</b><span class="sub">' + modo(p.modo) + '</span>'
    + '<span>' + (p.colocacao === 1 ? '<span class="tag win">Vitória #1</span>' : '<b>#' + p.colocacao + '</b>') + '<span class="sub"> de ' + p.totalTimes + ' times</span></span>'
    + '<span class="sub">' + tempo(p.duracao) + ' de partida' + (p.lobby != null ? ' · ' + p.lobby + ' jogadores' : '') + (p.bots != null ? ' · ' + plural(p.bots, 'bot', 'bots') : '') + '</span>'
    + '<button class="filtro" data-ver="' + p.id + '">Ver partida</button></div>'
    + '<div class="rolagem"><table class="tpt"><tr><th>Jogador</th><th class="num">Kills</th><th class="num">Derrub.</th><th class="num">Assist.</th><th class="num">Dano</th><th class="num">Dano receb.</th><th class="num">HS</th><th class="num" data-tip="Distância do inimigo mais longe que a pessoa matou, em metros">Maior dist. de kill</th><th class="num">Caiu</th><th class="num">Levantou</th><th class="num">Curas</th><th class="num">Boosts</th><th class="num">Granadas</th><th class="num">Distância</th><th class="num">Tempo vivo</th><th>Arma com mais dano</th><th class="num">Acertos</th><th>Morte</th></tr>'
    + grupo + linhas + '</table></div></div>';
}
// ---------- filtros da aba Kills: jogadores que ligam/desligam e período em calendário ----------
// um período por aba (Kills e Partidas). atalho: dias para trás (0 = tudo); null = intervalo escolhido no calendário
const PER = {};
const per = () => PER[aba] ??= { atalho: 0, de: '', ate: '', inicio: null, mes: null, aberto: false };
const intervaloPer = () => { const e = per(); return e.atalho === null ? [e.de, e.ate] : [e.atalho ? diaBR(Date.now() - e.atalho * 864e5) : '', '']; };
const noIntervalo = p => { const [de, ate] = intervaloPer(), k = diaBR(p.data); return k >= de && (!ate || k <= ate); };
function escolherDiaPer(k) {
  const e = per();
  if (e.inicio) { [e.de, e.ate] = [e.inicio, k].sort(); e.inicio = null; e.aberto = false; }
  else e.inicio = e.de = e.ate = k;
  e.atalho = null;
}
// partidas: as que existem para os outros filtros, sem o corte de período (marcam os dias no calendário)
function blocoPeriodo(partidas, op = {}) {
  const e = per(), todos = {};
  partidas.forEach(p => { const k = diaBR(p.data); (todos[k] ??= { n: 0 }).n++; });
  const vis = op.dias || todos, dias = Object.keys(vis).sort(), hoje = diaBR(Date.now()), [de, ate] = intervaloPer();
  const ini = de || dias[0] || hoje, fim = ate || hoje;
  const rot = ini === fim ? dmk(ini) : dmk(ini) + ' – ' + dmk(fim);
  const total = Object.keys(todos).filter(k => k >= ini && k <= fim).reduce((s, k) => s + todos[k].n, 0);
  const atalhos = botoes([[7, '7d'], [30, '30d'], [180, '6m'], [0, 'Tudo']], e.atalho, 'katalho');
  const calendario = !e.aberto ? '' : '<div class="per-pop">' + calendarioIntervalo(dias.length ? vis : { [hoje]: { n: 0 } }, ini, fim,
    { mes: e.mes || (dias.filter(k => k <= fim).pop() || fim).slice(0, 7), attrMes: 'kmes', attrDia: 'kdia', ...(op.dias ? {} : { classe: x => x ? ' tem' : '', info: x => x ? plural(x.n, 'partida', 'partidas') : 'Sem partida', cor: () => '' }) })
    + '<div class="dica-periodo' + (e.inicio ? ' esperando' : '') + '">' + (e.inicio ? 'Agora clique no último dia.' : 'Clique no primeiro dia e depois no último.') + '</div></div>';
  return '<div><span class="rotulo-f">Período · ' + plural(total, 'partida', 'partidas') + '</span><div class="linha-f per-kills">'
    + '<button class="per-btn" data-kabre="1" aria-expanded="' + e.aberto + '">📅 <b>' + rot + '</b> ▾</button>' + atalhos + calendario + '</div></div>';
}
// clicar fora ou apertar Esc fecha o calendário
function fecharCalendarios() {
  const abertos = Object.values(PER).filter(e => e.aberto);
  abertos.forEach(e => { e.aberto = false; e.inicio = null; });
  if (abertos.length) render();
}
document.addEventListener('click', e => { if (!e.target.closest('.per-kills')) fecharCalendarios(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharCalendarios(); });

// ---------- ordem dos jogadores na aba Kills: arrastar os botões; fica salva neste navegador ----------
// só muda a ordem em que aparecem: dados.jogadores continua igual, para cada um manter a sua cor
let ordemJog = [];
try { ordemJog = JSON.parse(localStorage.getItem('xupa-ordem')) || []; } catch (_) { /* sem armazenamento: ordem padrão */ }
const posicao = n => { const i = ordemJog.indexOf(n); return i < 0 ? ordemJog.length + dados.jogadores.indexOf(n) : i; };
const emOrdem = nomes => [...nomes].sort((a, b) => posicao(a) - posicao(b));
// ---------- animações do arraste ----------
const semMovimento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const MOLA = 'cubic-bezier(.34, 1.4, .5, 1)'; // passa um pouco do ponto e volta
// FLIP: guarda onde cada um está, faz a mudança e desliza do lugar antigo para o novo
function deslizar(els, mudar, ms = 260) {
  const antes = new Map(els().map(el => [el.dataset.nome, el.getBoundingClientRect()]));
  mudar();
  if (semMovimento()) return;
  els().forEach((el, i) => {
    const a = antes.get(el.dataset.nome), d = el.getBoundingClientRect();
    if (!a || (a.left === d.left && a.top === d.top)) return;
    el.style.animation = 'none';
    el.animate([{ transform: 'translate(' + (a.left - d.left) + 'px,' + (a.top - d.top) + 'px)' }, { transform: 'none' }], { duration: ms, delay: i * 35, easing: MOLA, fill: 'backwards' });
  });
}
function arrastarJogadores(linha) {
  linha?.querySelectorAll('.jog').forEach(b => b.onpointerdown = e => {
    if (e.button) return;
    const x0 = b.offsetLeft, y0 = b.offsetTop, outros = () => [...linha.querySelectorAll('.jog')].filter(x => x !== b);
    let movendo = false, ultimoX = e.clientX, giro = 0, transf = '';
    const mover = ev => {
      const dx = ev.clientX - e.clientX, dy = ev.clientY - e.clientY;
      if (!movendo && Math.hypot(dx, dy) < 8) return; // até aqui é um toque normal
      movendo = true; b.classList.add('arrastando');
      // centro de onde o botão está sendo segurado; os outros abrem espaço quando ele passa do meio deles
      const cx = x0 + dx + b.offsetWidth / 2, cy = y0 + dy + b.offsetHeight / 2, os = outros();
      const i = os.filter(o => o.offsetTop + o.offsetHeight < cy || (o.offsetTop < cy && o.offsetLeft + o.offsetWidth / 2 < cx)).length;
      if (i !== [...linha.querySelectorAll('.jog')].indexOf(b))
        deslizar(outros, () => { os.slice(0, i).forEach(o => linha.insertBefore(o, b)); os.slice(i).forEach(o => linha.appendChild(o)); }, 230);
      // o botão segue o dedo e inclina para o lado em que vai
      giro = semMovimento() ? 0 : giro * .7 + Math.max(-9, Math.min(9, ev.clientX - ultimoX)) * .3; ultimoX = ev.clientX;
      transf = 'translate(' + (x0 + dx - b.offsetLeft) + 'px,' + (y0 + dy - b.offsetTop) + 'px) scale(1.12) rotate(' + giro.toFixed(1) + 'deg)';
      b.style.transform = transf;
    };
    const soltar = () => {
      removeEventListener('pointermove', mover); removeEventListener('pointerup', soltar); removeEventListener('pointercancel', soltar);
      if (!movendo) return;
      // o clique que vem depois de soltar não pode ligar/desligar o jogador
      const engole = ev => { ev.stopPropagation(); ev.preventDefault(); };
      addEventListener('click', engole, true); setTimeout(() => removeEventListener('click', engole, true), 50);
      ordemJog = [...linha.querySelectorAll('.jog')].map(x => x.dataset.nome);
      try { localStorage.setItem('xupa-ordem', JSON.stringify(ordemJog)); } catch (_) { /* vale só até recarregar */ }
      // encaixa no lugar e só então redesenha: os cartões deslizam e as barras crescem na nova ordem
      const redesenhar = () => {
        deslizar(() => [...document.querySelectorAll('.placar-kills .pl')], render, 420);
        if (!semMovimento()) document.querySelectorAll('.g-barra').forEach((r, i) => {
          r.style.transformBox = 'fill-box'; r.style.transformOrigin = 'bottom';
          r.animate([{ transform: 'scaleY(0)' }, { transform: 'none' }], { duration: 450, delay: Math.min(i * 18, 500), easing: MOLA, fill: 'backwards' });
        });
      };
      b.style.transform = ''; b.classList.remove('arrastando');
      if (semMovimento()) return redesenhar();
      b.animate([{ transform: transf }, { transform: 'none' }], { duration: 240, easing: MOLA });
      setTimeout(redesenhar, 240); // temporizador: não depende de o navegador avisar o fim da animação
    };
    addEventListener('pointermove', mover); addEventListener('pointerup', soltar); addEventListener('pointercancel', soltar);
  });
}
// "Quem jogou" com botões que ligam/desligam, igual em Kills e Armas
function blocoQuem() {
  if (filtroDia === 'trio') filtroDia = 'todos'; // aqui não há "só trio": os três ligados = todas as partidas em grupo
  const J = dados.jogadores, f = formacao(), lista = formacoes();
  const dupla = nomes => lista.find(x => x.nomes.length === 2 && x.id !== 'trio' && nomes.every(n => x.nomes.includes(n)))?.id;
  // ligado: tirar o jogador deixa a dupla dos outros dois; desligado: ligar volta para os três
  const jogador = n => {
    const ligado = f.nomes.includes(n), cheio = f.id === 'todos';
    const alvo = !ligado ? 'todos' : cheio ? dupla(J.filter(x => x !== n)) : null;
    return '<button data-nome="' + esc(n) + '" class="jog' + (ligado ? ' ligado' : '') + '" style="--c:' + cor(n) + '" aria-pressed="' + ligado + '"'
      + (alvo ? ' data-filtro="' + esc(alvo) + '"' : ' title="São precisos pelo menos 2 jogadores"') + '><i>' + esc(n[0].toUpperCase()) + '</i>' + esc(n) + '</button>';
  };
  return '<div><span class="rotulo-f">Quem jogou · arraste para mudar a ordem</span><div class="linha-f linha-jog">'
    + emOrdem(J).map(jogador).join('') + '</div></div>';
}
function barraKills() {
  const quem = blocoQuem(); // primeiro: ele pode ajustar o filtro antes de contar as partidas
  return '<div class="filtros-kills">' + quem + blocoPeriodo(grupos(dados.partidas.filter(naFormacao))) + '</div>';
}

function vDia() {
  const op = formacao(), quem = emOrdem(op.nomes);
  // o período corta em dias inteiros: um dia pela metade poderia ficar abaixo do mínimo sem motivo
  const ps = grupos(dados.partidas.filter(p => noIntervalo(p) && naFormacao(p)));
  if (!ps.length) return '<div class="vazio">Nenhuma partida em grupo para ' + esc(op.rot) + ' no período.</div>';
  const dias = {};
  ps.forEach(p => {
    const d = dias[diaBR(p.data)] ??= { partidas: 0, trio: 0, j: {}, lista: [] };
    d.partidas++; d.lista.push(p); if (p.jogadores.length === 3) d.trio++;
    p.jogadores.forEach(x => { const s = d.j[x.nome] ??= { kills: 0, killsBot: 0, assists: 0, dano: 0, revives: 0, maiorKill: 0, partidas: 0 }; s.maiorKill = Math.max(s.maiorKill, x.maiorKill); s.kills += x.kills; s.killsBot += x.killsBot || 0; s.assists += x.assists; s.dano += x.dano; s.revives += x.revives; s.partidas++; });
  });
  const chaves = Object.keys(dias).sort().reverse();  // mais novo primeiro: no gráfico, à esquerda
  const ordem = n => quem.indexOf(n);
  const dm = k => k.slice(8, 10) + '/' + k.slice(5, 7);
  const semana = k => new Date(k + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long' });
  const placar = Object.fromEntries(quem.map(n => [n, { primeiros: 0, kills: 0, killsBot: 0, partidas: 0 }]));
  let semVencedor = 0, semContar = 0;
  const ranking = {};
  chaves.forEach(k => {
    const d = dias[k];
    const lista = Object.entries(d.j).map(([nome, s]) => ({ nome, ...s })).sort((a, b) => b.kills - a.kills || ordem(a.nome) - ordem(b.nome));
    const max = lista[0].kills, lideres = lista.filter(x => x.kills === max);
    const conta = d.partidas >= MIN_PARTIDAS_DIA;
    if (!conta) semContar++;
    else if (max > 0 && lideres.length === 1) placar[lideres[0].nome].primeiros++; else semVencedor++;
    lista.forEach(x => { placar[x.nome].kills += x.kills; placar[x.nome].killsBot += x.killsBot; placar[x.nome].partidas += x.partidas; });
    ranking[k] = { lista, max, conta, empate: lideres.length > 1 || max === 0 };
  });

  // 1) placar geral
  const lider = Math.max(...quem.map(n => placar[n].primeiros));
  const cards = quem.map(n => {
    const p = placar[n];
    return '<div class="pl" data-nome="' + esc(n) + '" style="border-top-color:' + cor(n) + ';border-left-color:' + cor(n) + '">'
      + '<div class="pl-nome"><span class="ponto" style="background:' + cor(n) + '"></span> ' + esc(n) + (p.primeiros === lider && lider > 0 ? ' <span class="tag trio">líder</span>' : '') + '</div>'
      + '<div class="pl-big">' + num(p.primeiros) + '<small>' + (p.primeiros === 1 ? 'dia em 1º' : 'dias em 1º') + '</small></div>'
      + '<div class="sub">' + comBot(p.kills, p.killsBot) + ' kills em ' + p.partidas + ' partidas · ' + fmt(p.partidas ? p.kills / p.partidas : 0, 1) + ' por partida</div></div>';
  }).join('');

  // 2) gráfico de barras agrupadas por dia, com o número em cima de cada barra
  const W = Math.max(900, chaves.length * 170), H = 300, base = 230, topo = 58;
  const maxK = Math.max(1, ...chaves.map(k => ranking[k].max));
  const gw = W / chaves.length, bw = Math.min(34, gw / 4.2);
  let svg = '';
  chaves.forEach((k, gi) => {
    const cx = gi * gw + gw / 2, r = ranking[k];
    quem.forEach((n, j) => {
      const x = cx + (j - (quem.length - 1) / 2) * (bw + 6) - bw / 2;
      const s = dias[k].j[n];
      if (!s) { svg += '<text x="' + (x + bw / 2) + '" y="' + (base - 4) + '" class="g-nj">–</text>'; return; }
      const hgt = s.kills / maxK * (base - topo);
      const primeiro = r.conta && !r.empate && s.kills === r.max;
      svg += '<rect class="g-barra" x="' + x + '" y="' + (base - hgt) + '" width="' + bw + '" height="' + Math.max(hgt, 2) + '" rx="4" fill="' + cor(n) + '" />';
      // área invisível da coluna inteira: o mouse acha a barra mesmo quando ela é baixa (0 ou 1 kill)
      const tip = '<b style="color:' + cor(n) + '">' + esc(n) + '</b> <span class="sub">' + dm(k) + '</span><br>'
        + '<b>' + comBot(s.kills, s.killsBot) + '</b> kills · ' + s.assists + ' assist. · ' + fmt(s.dano) + ' dano · ' + s.revives + ' levantou<br><span class="sub">' + s.partidas + (s.partidas === 1 ? ' partida' : ' partidas') + '</span>';
      svg += '<rect class="g-hit" x="' + (x - 3) + '" y="' + topo + '" width="' + (bw + 6) + '" height="' + (base - topo) + '" data-tip="' + esc(tip) + '"/>';
      svg += '<text x="' + (x + bw / 2) + '" y="' + (base - hgt - 8) + '" class="g-val' + (primeiro ? ' g-1' : '') + '">' + s.kills + '</text>';
      if (s.killsBot) svg += '<text x="' + (x + bw / 2) + '" y="' + (base - hgt - 25) + '" class="g-bot">(+' + s.killsBot + ')</text>';
      if (primeiro) svg += '<text x="' + (x + bw / 2) + '" y="' + (base - hgt - (s.killsBot ? 40 : 26)) + '" class="g-coroa">1º</text>';
    });
    svg += '<text x="' + cx + '" y="' + (base + 22) + '" class="g-dia">' + dm(k) + '</text>';
    if (!r.conta) svg += '<text x="' + cx + '" y="' + (base + 54) + '" class="g-sem">sem contar</text>';
    svg += '<text x="' + cx + '" y="' + (base + 38) + '" class="g-sub">' + dias[k].partidas + (dias[k].partidas === 1 ? ' partida' : ' partidas') + '</text>';
  });
  svg += '<line x1="0" x2="' + W + '" y1="' + base + '" y2="' + base + '" stroke="oklch(24% 0 0)"/>';
  const legenda = quem.map(n => '<span><span class="ponto" style="background:' + cor(n) + '"></span> ' + esc(n) + '</span>').join('');
  const grafico = '<div class="card" style="margin-bottom:16px"><h2>Kills por dia <span class="sub">dia mais novo à esquerda · (+N bots) = kills em bots, fora da soma · "–" = não jogou</span></h2>'
    + '<div class="legenda">' + legenda + '</div><div style="overflow-x:auto"><svg class="grafico" viewBox="0 0 ' + W + ' ' + H + '" width="100%" style="min-width:' + Math.min(W, 700) + 'px;max-height:360px" preserveAspectRatio="xMidYMid meet">' + svg + '</svg></div></div>';

  // MVP é sempre do trio: some quando o filtro é uma dupla
  const mvp = quem.length === dados.jogadores.length ? mvpDias(ps) : {};
  // 3) histórico: cada dia abre as partidas dele, da mais nova para a mais antiga
  const historico = chaves.map((k, i) => {
    const r = ranking[k], d = dias[k];
    const marca = !r.conta ? '<span class="tag sem">Dia sem contar · menos de ' + MIN_PARTIDAS_DIA + ' partidas</span>'
      : r.max === 0 ? '<span class="tag">ninguém matou</span>' : r.empate ? '<span class="tag">empate</span>'
      : '<span class="tag trio">1º ' + esc(r.lista[0].nome) + '</span>';
    const naOrdem = emOrdem(r.lista.map(x => x.nome)).map(n => r.lista.find(x => x.nome === n));
    return '<details class="card dia"' + (i ? '' : ' open') + '><summary><b class="dia-data">' + dm(k) + '</b><span class="sub">' + semana(k) + ' · ' + plural(d.partidas, 'partida', 'partidas') + '</span>' + marca + (mvp[k]?.mvp ? '<span class="tag mvp">MVP ' + esc(mvp[k].mvp) + ' · ' + fmt(mvp[k].lista[0].nota) + ' pts</span>' : '')
      + '<span class="dia-kills">' + naOrdem.map(x => '<span>' + ponto(x.nome) + ' ' + esc(x.nome) + ' <b>' + comBot(x.kills, x.killsBot) + '</b></span>').join('') + '</span></summary>' + destaquesDia(d, naOrdem)
      + d.lista.slice().sort((a, b) => b.data.localeCompare(a.data)).map(p => cartaoPartida(p, quem)).join('') + '</details>';
  }).join('');
  const notas = [semVencedor && plural(semVencedor, 'dia', 'dias') + ' sem um único 1º (empate ou ninguém matou)', semContar && plural(semContar, 'dia', 'dias') + ' sem contar (menos de ' + MIN_PARTIDAS_DIA + ' partidas)'].filter(Boolean).join(' · ');

  return '<div class="placar placar-kills" style="grid-template-columns:repeat(' + quem.length + ',1fr)">' + cards + '</div>' + (notas ? '<div class="sub" style="margin:-8px 0 16px">' + notas + '.</div>' : '')
    + grafico + (quem.length === dados.jogadores.length ? cartaoMvp(mvp) : '') + '<div class="dupla">' + recordes(ps, dias) + morrePrimeiro(ps, quem) + '</div>' + killsSozinho(ps, quem) + '<h2 class="tit-hist">Histórico de partidas</h2>' + historico
    + '<div class="sub" style="margin-top:12px">Filtro: ' + esc(op.rot) + '. Duplas contam só as partidas em que estavam exatamente aqueles dois. Dia vira à meia-noite de Brasília. Bot nunca conta. Só nas partidas antigas, que já saíram da PUBG, dano, derrubadas e assistências ainda incluem bots. % embaixo de kills e dano = parte de cada um no grupo. Dano recebido = só de inimigos; detalhes ao passar o mouse. Dano recebido, quedas, granadas e distância a pé ou de veículo aparecem como "-" ou sem detalhe nas partidas antigas, que já saíram da API.</div>';
}


document.querySelectorAll('nav a').forEach(a => a.onclick = () => { aba = a.dataset.aba; $('#mais').hidden = true; render(); });
$('#btAtualizar').onclick = atualizar;
if (ABAS.includes(location.hash.slice(1))) aba = location.hash.slice(1);
history.replaceState(null, '', '#' + aba);
addEventListener('popstate', () => {
  const h = location.hash.slice(1);
  aba = ABAS.includes(h) || (h === 'partida' && partidaAtual) ? h : 'mvp';
  render();
});
carregar().then(async () => { const p = await (await fetch('/api/progresso')).json(); if (p.rodando) acompanhar(); }).catch(() => {});

// ---------- aplicativo no celular ----------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
// app que ficou aberto por trás: ao voltar, busca os dados de novo se já passaram 5 minutos (sem atrapalhar quem edita ou vê o replay)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - carregadoEm > 5 * 60000 && !['regras', 'partida'].includes(aba) && !$('#btAtualizar').disabled) carregar();
});
$('#btMais').onclick = () => { $('#mais').hidden = !$('#mais').hidden; };
// tocar fora fecha o menu Mais e a explicação
document.addEventListener('pointerdown', ev => {
  if (!ev.target.closest('#mais, #btMais')) $('#mais').hidden = true;
  if (!ev.target.closest('[data-tip]')) $('#dica').style.display = 'none';
});
addEventListener('scroll', () => { $('#dica').style.display = 'none'; }, { passive: true });
// instalar: no Android e no computador o navegador avisa que pode; no iPhone só existe o caminho manual
let convite = null;
const btInstalar = $('#btInstalar'), noApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); convite = ev; btInstalar.hidden = false; });
addEventListener('appinstalled', () => { btInstalar.hidden = true; });
// sempre visível fora do app: nem todo navegador avisa que pode instalar
if (!noApp) btInstalar.hidden = false;
btInstalar.onclick = async () => {
  if (!convite) {
    scrollTo(0, 0);
    return msg(iPhone ? 'Para instalar no iPhone ou iPad: abra este site no Safari, toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.'
      : 'Para instalar: abra este site no Chrome, toque no menu <b>⋮</b> e depois em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>. Se você abriu o link dentro do WhatsApp, abra no Chrome primeiro. Se já instalou, procure o ícone <b>PUBG XUPA</b>.');
  }
  convite.prompt(); await convite.userChoice; convite = null; btInstalar.hidden = true;
};

// ---------- Mapas: imagem oficial + coordenadas da telemetria (metros, origem no canto de cima à esquerda) ----------
const TAM_MAPA = { Baltic_Main: 8160, Erangel_Main: 8160, Desert_Main: 8160, DihorOtok_Main: 8160, Tiger_Main: 8160, Kiki_Main: 8160,
  Neon_Main: 8160, Savage_Main: 4080, Chimera_Main: 3060, Summerland_Main: 2040, Range_Main: 2040, Heaven_Main: 1020 };
const imgsMapa = {};
function imagemMapa(m, aoCarregar) {
  let img = imgsMapa[m];
  if (!img) { img = imgsMapa[m] = new Image(); img.src = '/mapa/' + m + '.png'; }
  if (!img.complete) img.addEventListener('load', aoCarregar, { once: true });
  return img;
}
const corJs = n => getComputedStyle(document.documentElement).getPropertyValue(CORES[dados.jogadores.indexOf(n)].slice(4, -1)).trim() || '#fff';

// caixa de visão (em metros) que cobre os pontos com folga; quadrada e dentro do mapa
function caixa(pontos, tam, inteiro) {
  if (inteiro || !pontos.length) return { x0: 0, y0: 0, lado: tam };
  let [a, b, c, d] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pontos) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  const lado = Math.min(tam, Math.max(700, (c - a) * 1.35, (d - b) * 1.35));
  const x0 = Math.min(Math.max(0, (a + c) / 2 - lado / 2), tam - lado), y0 = Math.min(Math.max(0, (b + d) / 2 - lado / 2), tam - lado);
  return { x0, y0, lado };
}
function fundoMapa(ctx, m, v, W, alfa = 1) {
  const tam = TAM_MAPA[m], img = imagemMapa(m, () => {});
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, W);
  if (img.complete && img.naturalWidth) {
    const k = img.naturalWidth / tam;
    ctx.globalAlpha = alfa;
    ctx.drawImage(img, v.x0 * k, v.y0 * k, v.lado * k, v.lado * k, 0, 0, W, W);
    ctx.globalAlpha = 1;
  }
  return (x, y) => [(x - v.x0) / v.lado * W, (y - v.y0) / v.lado * W];
}
function xis(ctx, x, y, r, cor, larg = 3) {
  ctx.strokeStyle = '#000'; ctx.lineWidth = larg + 2;
  ctx.beginPath(); ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); ctx.stroke();
  ctx.strokeStyle = cor; ctx.lineWidth = larg;
  ctx.beginPath(); ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); ctx.stroke();
}

// ---------- Replay da partida ----------
const rep = { id: null, t: 0, tocando: false, vel: 30, inteiro: false, ultimo: 0 };
function htmlReplay(p) {
  if (!p.rotas || !TAM_MAPA[p.mapa]) return '<div class="card sub">Mapa indisponível para esta partida' + (TAM_MAPA[p.mapa] ? ' (sem telemetria).' : ' (modo sem mapa oficial, como TDM).') + '</div>';
  if (rep.id !== p.id) Object.assign(rep, { id: p.id, t: p.duracao, tocando: false });
  return `<div class="card"><h2>Rota da partida <span class="sub">avião tracejado · círculo vazio = pouso · ✕ verde = kill · ✕ vermelho = morte · azul = zona · branco = próxima zona</span></h2>
    <div class="replay"><canvas id="cvReplay" width="760" height="760"></canvas>
    <div class="controles">
      <button id="rpPlay">${rep.tocando ? 'Pausar' : 'Play'}</button>
      <input type="range" id="rpT" min="0" max="${p.duracao}" value="${rep.t}" step="1">
      <span id="rpTempo" class="sub"></span>
      <div class="filtros">${[10, 30, 60].map(v => `<button class="filtro${rep.vel === v ? ' ativo' : ''}" data-vel="${v}">${v}x</button>`).join('')}</div>
        <button class="btn-todos${rep.inteiro ? ' ativo' : ''}" id="rpInteiro">Mapa inteiro</button>
      <div class="sub" id="rpLegenda">${Object.keys(p.rotas).map(n => ponto(n) + ' ' + esc(n)).join(' &nbsp; ')}</div>
    </div></div></div>`;
}
function desenharReplay() {
  const p = partidaAtual, cv = $('#cvReplay');
  if (!cv || !p?.rotas) return;
  const ctx = cv.getContext('2d'), W = cv.width, t = rep.t, tam = TAM_MAPA[p.mapa];
  // a caixa cobre do pouso em diante (o avião passa longe e encolheria tudo)
  const pts = [];
  for (const r of Object.values(p.rotas)) {
    const tp = r.pouso ? r.pouso[2] : 0;
    r.rota.forEach(q => { if (q[0] >= tp) pts.push([q[1], q[2]]); });
  }
  const v = caixa(pts, tam, rep.inteiro);
  const P = fundoMapa(ctx, p.mapa, v, W);
  const esc_ = W / v.lado;
  // zona no instante t
  const z = (p.zona || []).filter(q => q[0] <= t).pop();
  if (z) {
    const circ = (x, y, r, cor, larg) => { const [cx, cy] = P(x, y); ctx.strokeStyle = cor; ctx.lineWidth = larg; ctx.beginPath(); ctx.arc(cx, cy, r * esc_, 0, 7); ctx.stroke(); };
    if (z[6]) circ(z[4], z[5], z[6], 'rgba(255,255,255,.9)', 2);
    if (z[3]) circ(z[1], z[2], z[3], 'rgba(60,130,255,.95)', 3);
  }
  // rotas
  for (const [n, r] of Object.entries(p.rotas)) {
    const c = corJs(n), tp = r.pouso ? r.pouso[2] : 0, morto = r.morte && r.morte.t <= t;
    const ate = r.rota.filter(q => q[0] <= t);
    if (ate.length > 1) {
      for (const aviao of [true, false]) {
        const seg = ate.filter(q => aviao ? q[0] <= tp : q[0] >= tp);
        if (seg.length < 2) continue;
        ctx.setLineDash(aviao ? [4, 6] : []); ctx.lineWidth = aviao ? 1.5 : 3; ctx.strokeStyle = c; ctx.globalAlpha = aviao ? .6 : .95;
        ctx.beginPath(); seg.forEach((q, i) => { const [x, y] = P(q[1], q[2]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
      }
      ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    if (r.pouso && r.pouso[2] <= t) { const [x, y] = P(r.pouso[0], r.pouso[1]); ctx.strokeStyle = c; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.stroke(); }
    if (!morto && ate.length) {
      const q = ate[ate.length - 1], [x, y] = P(q[1], q[2]);
      ctx.fillStyle = c; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill(); ctx.stroke();
      ctx.font = '600 13px Segoe UI'; ctx.lineWidth = 3; ctx.strokeText(n, x + 9, y - 8); ctx.fillText(n, x + 9, y - 8);
    }
  }
  // kills e mortes até t
  for (const f of p.feed || []) {
    if (f.t > t || !f.vp) continue;
    const nosso = dados.jogadores.includes(f.m), nossaMorte = dados.jogadores.includes(f.v);
    if (!nosso && !nossaMorte) continue;
    const [x, y] = P(f.vp[0], f.vp[1]);
    xis(ctx, x, y, nossaMorte ? 8 : 6, nossaMorte ? '#ff5c5c' : '#3ecf8e', nossaMorte ? 3.5 : 3);
  }
  $('#rpTempo').textContent = tempo(t) + ' / ' + tempo(p.duracao) + (z ? ' · ' + p.totalTimes + ' times' : '');
  $('#rpT').value = t;
}
function iniciarReplay() {
  if (!$('#cvReplay')) return;
  const p = partidaAtual;
  imagemMapa(p.mapa, desenharReplay);
  $('#rpPlay').onclick = () => { if (rep.t >= p.duracao) rep.t = 0; rep.tocando = !rep.tocando; $('#rpPlay').textContent = rep.tocando ? 'Pausar' : 'Play'; rep.ultimo = performance.now(); if (rep.tocando) requestAnimationFrame(passoReplay); };
  $('#rpT').oninput = e => { rep.t = Number(e.target.value); desenharReplay(); };
  document.querySelectorAll('[data-vel]').forEach(b => b.onclick = () => { rep.vel = Number(b.dataset.vel); document.querySelectorAll('[data-vel]').forEach(x => x.classList.toggle('ativo', x === b)); });
  $('#rpInteiro').onclick = () => { rep.inteiro = !rep.inteiro; $('#rpInteiro').classList.toggle('ativo', rep.inteiro); desenharReplay(); };
  desenharReplay();
  if (rep.tocando) requestAnimationFrame(passoReplay);
}
function passoReplay(agora) {
  if (!rep.tocando || !$('#cvReplay') || partidaAtual?.id !== rep.id) { rep.tocando = false; return; }
  rep.t = Math.min(partidaAtual.duracao, rep.t + (agora - rep.ultimo) / 1000 * rep.vel);
  rep.ultimo = agora;
  desenharReplay();
  if (rep.t >= partidaAtual.duracao) { rep.tocando = false; $('#rpPlay').textContent = 'Play'; return; }
  requestAnimationFrame(passoReplay);
}

// ---------- Aba Mapa: onde caem, onde matam e morrem ----------
let mapaSel = null, mapaJog = 'todos', calorTipo = 'ambos', mapaInteiro = true;
const partidasMapa = () => dados.partidas.filter(p => p.temTele && TAM_MAPA[p.mapa]);
function vMapa() {
  const J = emOrdem(dados.jogadores);
  if (!J.includes(mapaJog)) mapaJog = 'todos';
  const base = partidasMapa(), cont = {};
  base.filter(noIntervalo).forEach(p => cont[p.mapa] = (cont[p.mapa] || 0) + 1);
  const mapas = Object.keys(cont).sort((a, b) => cont[b] - cont[a]);
  if (!mapas.includes(mapaSel)) mapaSel = mapas[0] || null;
  const filtros = '<div class="filtros-kills"><div><div class="cab-mapas"><span class="rotulo-f">Participante · arraste para mudar a ordem</span>'
    + '<button class="btn-todos' + (mapaJog === 'todos' ? ' ativo' : '') + '" data-mapajog="todos" aria-pressed="' + (mapaJog === 'todos') + '">Todos</button></div><div class="linha-f linha-jog">'
    + J.map(n => opcao('mapajog', n, n, n[0].toUpperCase(), cor(n), mapaJog === 'todos' || mapaJog === n)).join('') + '</div></div>'
    + blocoPeriodo(base) + '</div>'
    + (mapas.length ? '<div class="cab-mapas"><span class="rotulo-f">Mapas</span><button class="btn-todos' + (mapaInteiro ? ' ativo' : '') + '" data-mapaint="1" aria-pressed="' + mapaInteiro + '">Mapa inteiro</button></div><div class="minis">'
      + mapas.map(m => '<button class="mini' + (m === mapaSel ? ' ativo' : '') + '" data-mapasel="' + esc(m) + '" aria-pressed="' + (m === mapaSel) + '"><i><img src="/mapas-mini/' + encodeURIComponent(m) + '.jpg" alt="" onerror="this.remove()"></i><span>' + esc(mapa(m)) + '</span><small>' + cont[m] + '</small></button>').join('') + '</div>' : '');
  if (!mapas.length) return filtros + '<div class="vazio">Sem partidas com telemetria no período.</div>';
  const pts = coletarMapa();
  const resumo = J.filter(n => mapaJog === 'todos' || mapaJog === n).map(n => {
    const s = pts.por[n];
    return `${ponto(n)} <b>${esc(n)}</b> <span class="sub">${plural(s.pousos, 'pouso', 'pousos')} · ${comBot(s.kills, s.killsBot)} ${s.kills === 1 ? 'kill' : 'kills'} · ${plural(s.mortes, 'morte', 'mortes')}</span>`;
  }).join(' &nbsp;&nbsp; ');
  return filtros + `<div class="sub" style="margin:-2px 0 12px">${resumo}</div><div class="grade mapas">
    <div class="card"><h2>Onde vocês caem <span class="sub">um ponto por pouso, na cor de cada um</span></h2><canvas id="cvPouso" width="720" height="720"></canvas></div>
    <div class="card"><h2>Onde matam e morrem <span class="sub">verde = kills · vermelho = mortes</span>
      <span style="margin-left:auto">${botoes([['ambos', 'Os dois'], ['kills', 'Kills'], ['mortes', 'Mortes']], calorTipo, 'calor')}</span></h2>
      <canvas id="cvCalor" width="720" height="720"></canvas></div></div>`;
}
function coletarMapa() {
  const J = emOrdem(dados.jogadores).filter(n => mapaJog === 'todos' || mapaJog === n);
  const pousos = [], kills = [], mortes = [], por = Object.fromEntries(J.map(n => [n, { pousos: 0, kills: 0, killsBot: 0, mortes: 0 }]));
  for (const p of partidasMapa().filter(noIntervalo)) {
    if (p.mapa !== mapaSel || !p.temTele) continue;
    for (const n of J) {
      const t = p.j[n]?.tel;
      if (!t) continue;
      if (t.pouso) { pousos.push([t.pouso[0], t.pouso[1], n]); por[n].pousos++; }
      kills.push(...(t.kp || []));          // no mapa entram todas, inclusive as de bot
      por[n].kills += p.j[n].kills; por[n].killsBot += p.j[n].killsBot || 0;
      if (t.mortoPor?.pos) { mortes.push(t.mortoPor.pos); por[n].mortes++; }
    }
  }
  return { pousos, kills, mortes, por };
}
function desenharMapas() {
  const cp = $('#cvPouso'), cc = $('#cvCalor');
  if (!cp) return;
  imagemMapa(mapaSel, desenharMapas);
  const { pousos, kills, mortes } = coletarMapa(), tam = TAM_MAPA[mapaSel], W = cp.width;
  const todos = [...pousos, ...kills, ...mortes];
  const v = caixa(todos, tam, mapaInteiro);
  // pousos
  let ctx = cp.getContext('2d'), P = fundoMapa(ctx, mapaSel, v, W);
  for (const [x, y, n] of pousos) {
    const [a, b] = P(x, y);
    ctx.fillStyle = corJs(n); ctx.globalAlpha = .85; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(a, b, 6, 0, 7); ctx.fill(); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // calor
  ctx = cc.getContext('2d'); P = fundoMapa(ctx, mapaSel, v, W, .55);
  const camada = document.createElement('canvas'); camada.width = camada.height = W;
  const cx = camada.getContext('2d'); cx.globalCompositeOperation = 'lighter';
  const r = Math.max(14, Math.min(40, 300 / v.lado * W / 10));
  const mancha = (lista, rgb) => lista.forEach(([x, y]) => {
    const [a, b] = P(x, y), g = cx.createRadialGradient(a, b, 0, a, b, r);
    g.addColorStop(0, `rgba(${rgb},.3)`); g.addColorStop(1, `rgba(${rgb},0)`);
    cx.fillStyle = g; cx.fillRect(a - r, b - r, 2 * r, 2 * r);
  });
  if (calorTipo !== 'mortes') mancha(kills, '62,207,142');
  if (calorTipo !== 'kills') mancha(mortes, '255,80,80');
  ctx.drawImage(camada, 0, 0);
  const pontinho = (lista, cor) => lista.forEach(([x, y]) => { const [a, b] = P(x, y); ctx.fillStyle = cor; ctx.fillRect(a - 1.5, b - 1.5, 3, 3); });
  if (calorTipo !== 'mortes') pontinho(kills, '#3ecf8e');
  if (calorTipo !== 'kills') pontinho(mortes, '#ff5c5c');
}


// ---------- Guia: conteúdo que estava na página PUBG do Notion ----------
const GUIA_SALAS = {
  grandes: [['Erangel', ['erangel-1', 'erangel-2']], ['Vikendi', ['vikendi-1', 'vikendi-2']], ['Taego', ['taego']],
    ['Deston', ['deston']], ['Rondo', ['rondo']], ['Miramar', ['miramar']]],
  menores: [['Paramo', ['paramo']], ['Karakin', ['karakin']]],
};
const GUIA_DATAMINED = 'https://battlegrounds.party/map/?Kiki/4.78/338437x339522/vbhv/b/o0:2/LBall';
const GUIA_AUDIO = 'https://www.steelseries.com/deeplink/gg/sonar/config/v1/import?url=aHR0cHM6Ly9jb21tdW5pdHktY29uZmlncy5zdGVlbHNlcmllc2Nkbi5jb20vdjEvMjQ0YmM5NTMtMjYxZC00ZGJkLTk3MTQtOWI1YjA3OWVhMDU4';
const GUIA_VIDEOS = [['x9VmRCcIk5s', 191], ['uGWxI29wmWQ', 0]];

function vGuia() {
  // uma imagem por cartão; mapa com duas imagens vira "Erangel 1/2" e "Erangel 2/2"
  const cartao = ([nome, fotos]) => fotos.map((f, i) => `<div class="card"><h2>${nome}${fotos.length > 1 ? ` <span class="sub">${i + 1}/${fotos.length}</span>` : ''}</h2>
    <a href="/guia/${f}.jpg" target="_blank" rel="noopener"><img src="/guia/${f}.jpg" alt="Salas secretas de ${nome}" loading="lazy"></a></div>`).join('');
  return `<div class="guia">
    <h3>Salas secretas: mapas 8x8</h3>
    <div class="salas">${GUIA_SALAS.grandes.map(cartao).join('')}</div>
    <h3>Salas secretas: mapas menores 4x4</h3>
    <div class="salas">${GUIA_SALAS.menores.map(cartao).join('')}</div>
    <h3>Mapa datamined</h3>
    <div class="card"><iframe class="datamined" src="${GUIA_DATAMINED}" loading="lazy" title="PUBG Datamined Map"></iframe>
      <p class="sub"><a class="link" href="${GUIA_DATAMINED}" target="_blank" rel="noopener">Abrir o mapa datamined em tela cheia</a></p></div>
    <div class="grade" style="margin-top:16px">
      <div class="card"><h2>Setup de áudio</h2>
        <p class="sub">Importa a configuração do SteelSeries Sonar (precisa do SteelSeries GG instalado).</p>
        <a class="link" href="${GUIA_AUDIO}" target="_blank" rel="noopener">Deeplink by SteelSeries</a></div>
      <div class="card"><h2>Configuração na abertura da Steam</h2>
        <p class="sub">Em <mark style="background:oklch(30% .06 85);color:var(--acento);padding:1px 4px;border-radius:3px">amarelo</mark>, ajustar conforme o PC.</p>
        <div class="steam"><code id="steamOpcoes">-KoreanRating -USEALLAVAILABLECORES -malloc=system -sm 4 -maxMem=<mark>20000</mark> -refresh <mark>144</mark> -noreflex</code>
          <button id="copiarSteam">Copiar</button></div></div>
    </div>
    <h3>Vídeos</h3>
    <div class="videos">${GUIA_VIDEOS.map(([id, t]) =>
      `<iframe src="https://www.youtube-nocookie.com/embed/${id}${t ? '?start=' + t : ''}" title="Vídeo do YouTube" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`).join('')}</div>
  </div>`;
}
