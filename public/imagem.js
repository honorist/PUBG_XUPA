// Exportar o MVP do dia como imagem (1080 x 1350): cinco modelos em SVG puro, virados em PNG no próprio aparelho.
// Usa as funções do app.js. SVG sem HTML dentro, porque o iPhone não deixa salvar a imagem de outro jeito.
const IMG_L = 1080, IMG_A = 1350, IMG_OURO = '#fabe1e', IMG_FONTE = "'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
const medidor = document.createElement('canvas').getContext('2d');

// texto; com "max", a letra diminui até caber na largura
function tx(x, y, texto, { s = 32, w = 400, f = '#fff', a = 'start', max = 0 } = {}) {
  medidor.font = w + ' ' + s + 'px ' + IMG_FONTE;
  const larg = medidor.measureText(texto).width, tam = max && larg > max ? Math.floor(s * max / larg) : s;
  return `<text x="${x}" y="${y}" font-size="${tam}" font-weight="${w}" fill="${f}" text-anchor="${a}">${esc(texto)}</text>`;
}
const retang = (x, y, w, h, f, r = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}"/>`;
const folha = (fundo, corpo, claro) => `<svg xmlns="http://www.w3.org/2000/svg" width="${IMG_L}" height="${IMG_A}" viewBox="0 0 ${IMG_L} ${IMG_A}" font-family="${IMG_FONTE}">${retang(0, 0, IMG_L, IMG_A, fundo)}${corpo}`
  + tx(64, 1298, 'PUBG XUPA', { s: 26, w: 700, f: claro ? '#000' : IMG_OURO }) + tx(1016, 1298, location.host, { s: 26, f: claro ? '#000' : '#8a8a8a', a: 'end' }) + '</svg>';

// números do dia, por jogador, do maior para o menor
function resumoDoDia(k) {
  const d = mvpDias(grupos(dados.partidas))[k], jogos = d.jogos.slice().sort((a, b) => a.data.localeCompare(b.data));
  const J = d.lista.map(({ nome, nota }) => {
    const xs = jogos.map(p => p.jogadores.find(x => x.nome === nome)), s = q => xs.reduce((t, x) => t + (q(x) || 0), 0), porJogo = xs.map(pontosDe);
    return { nome, nota, cor: corJs(nome), kills: s(x => x.kills), bots: s(x => x.killsBot), dano: Math.round(s(x => x.dano)), assist: s(x => x.assists), revives: s(x => x.revives),
      derrub: s(x => x.dbnos), hs: s(x => x.headshots), longe: Math.max(0, ...xs.map(x => x.maiorKill || 0)), receb: Math.round(s(x => x.tel?.recebido?.inimigo)), zona: Math.round(s(x => x.tel?.recebido?.zona)), porJogo, melhor: Math.max(...porJogo) };
  });
  const lider = J[0].nota > J[1].nota ? J[0] : null;
  return { J, jogos, lider, conta: d.conta, n: d.partidas, dia: dmk(k), semana: new Date(k + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'long' }),
    partidas: plural(d.partidas, 'partida', 'partidas') + ' do trio' + (d.conta ? '' : ' (parcial)') };
}

function imgPodio(R) {
  const { J, lider } = R, base = 1226, pos = [[1, 378, 560], [0, 54, 330], [2, 702, 210]];
  const titulo = !lider ? 'Empate na ponta' : R.conta ? 'MVP do dia: ' + lider.nome : 'Na frente: ' + lider.nome;
  return folha('#000', tx(540, 144, titulo, { s: 84, w: 900, a: 'middle', f: IMG_OURO, max: 952 })
    + tx(540, 204, R.semana + ', ' + R.dia + ' · ' + R.partidas + ' · melhor colocação #' + Math.min(...R.jogos.map(p => p.colocacao)), { s: 34, f: '#9a9a9a', a: 'middle', max: 952 })
    + J.map((j, i) => {
      // empate divide o mesmo degrau
      const lugar = J.findIndex(x => x.nota === j.nota), x = [378, 54, 702][i], h = [560, 330, 210][lugar], y = base - h, c = x + 162;
      return `<path d="M${x} ${base}V${y + 20}a20 20 0 0 1 20-20h284a20 20 0 0 1 20 20V${base}z" fill="${j.cor}"/>` + tx(c, y + 140, String(lugar + 1), { s: 150, w: 900, f: '#000', a: 'middle' })
        + tx(c, y - 190, j.nome, { s: 40, w: 800, f: j.cor, a: 'middle', max: 310 }) + tx(c, y - 112, pts(j.nota), { s: 76, w: 900, a: 'middle', max: 310 })
        + tx(c, y - 66, plural(j.kills, 'kill', 'kills'), { s: 28, f: '#b5b5b5', a: 'middle' }) + tx(c, y - 28, fmt(j.dano) + ' de dano', { s: 28, f: '#b5b5b5', a: 'middle' });
    }).join(''));
}

function imgCartaz(R) {
  const { J, lider } = R, M = J[0], fundo = lider ? M.cor : IMG_OURO, preto = { f: '#000' };
  const corpo = tx(64, 100, R.semana + ', ' + R.dia + ' · ' + R.partidas, { s: 34, w: 700, ...preto, max: 952 })
    + tx(52, 420, !lider ? 'EMPATE' : R.conta ? 'MVP' : 'PARCIAL', { s: 340, w: 900, ...preto, max: 960 })
    + tx(60, 610, lider ? M.nome : J.filter(j => j.nota === M.nota).map(j => j.nome).join(' e '), { s: 170, w: 900, ...preto, max: 956 }) + tx(64, 700, pts(M.nota) + ' pontos', { s: 60, w: 800, ...preto })
    + retang(64, 748, 952, 6, '#000')
    + (lider ? [[M.kills, M.kills === 1 ? 'kill' : 'kills'], [fmt(M.dano), 'de dano'], [M.derrub, M.derrub === 1 ? 'derrubada' : 'derrubadas'], [M.hs, M.hs === 1 ? 'headshot' : 'headshots']]
      .map(([v, r], i) => tx(64 + i * 238, 848, String(v), { s: 80, w: 900, ...preto, max: 195 }) + tx(64 + i * 238, 892, r, { s: 28, w: 600, ...preto })).join('') : '')
    + retang(0, 960, IMG_L, 390, '#000')
    + J.map((j, i) => tx(64, 1038 + i * 74, (J.findIndex(x => x.nota === j.nota) + 1) + 'º ' + j.nome, { s: 44, w: 700, f: j.cor, max: 480 })
      + tx(1016, 1038 + i * 74, pts(j.nota) + ' pts · ' + plural(j.kills, 'kill', 'kills'), { s: 40, w: 600, a: 'end' })).join('');
  return folha(fundo, corpo);
}

function imgPlacar(R) {
  const { J, lider } = R, linhas = [['Kills', 'kills', ''], ['Dano', 'dano', ''], ['Derrubadas', 'derrub', ''], ['Assistências', 'assist', ''], ['Revives', 'revives', ''], ['Headshots', 'hs', ''], ['Maior distância', 'longe', ' m'], ['Melhor partida', 'melhor', ' pts'], ['Pontos', 'nota', '']];
  const X = [556, 786, 1016];
  return folha('#000', tx(64, 124, 'Placar do dia', { s: 74, w: 900 }) + tx(1016, 88, R.semana + ', ' + R.dia, { s: 30, f: '#9a9a9a', a: 'end' }) + tx(1016, 128, R.partidas, { s: 30, f: '#9a9a9a', a: 'end' })
    + J.map((j, i) => retang(X[i] - 170, 180, 170, 10, j.cor, 5) + tx(X[i], 232, j.nome, { s: 34, w: 700, a: 'end', max: 205 })).join('')
    + linhas.map(([r, k, u], q) => {
      const fim = k === 'nota', y = 326 + q * 100 + (fim ? 24 : 0), v = J.map(j => Math.round(j[k])), m = unicoMaior(v);
      return (fim ? '' : retang(64, y + 32, 952, 2, '#242424')) + tx(64, y, r, { s: fim ? 42 : 32, w: fim ? 800 : 500, f: fim ? '#fff' : '#a5a5a5' })
        + v.map((x, i) => tx(X[i], y, fmt(x) + u, { s: fim ? 64 : 46, w: fim ? 900 : 700, a: 'end', f: i === m ? IMG_OURO : '#fff', max: 215 })).join('');
    }).join('')
    + (lider && R.conta ? retang(X[0] - 190, 1178, 190, 44, IMG_OURO, 8) + tx(X[0] - 95, 1209, 'MVP DO DIA', { s: 25, w: 800, f: '#000', a: 'middle' }) : ''));
}

function imgZoeira(R) {
  const { J, lider } = R;
  // mesmos nomes do Resumo geral; empate não dá o título a ninguém, e entra o próximo da lista
  const nomes = [['Artilheiro', 'kills', v => plural(v, 'kill', 'kills')], ['Garçom', 'assist', v => plural(v, 'assistência', 'assistências')], ['Médico', 'revives', v => 'levantou ' + plural(v, 'vez', 'vezes')],
    ['Sniper', 'longe', v => 'kill a ' + v + ' m'], ['Saco de pancada', 'receb', v => fmt(v) + ' de dano recebido'], ['Cabeceador', 'hs', v => plural(v, 'headshot', 'headshots')],
    ['Derruba-poste', 'derrub', v => plural(v, 'derrubada', 'derrubadas')], ['Caça-bot', 'bots', v => plural(v, 'bot', 'bots')], ['Amigo do gás', 'zona', v => fmt(v) + ' de dano da zona']];
  const premios = nomes.map(([t, k, f]) => { const i = unicoMaior(J.map(j => j[k])); return i >= 0 && J[i]?.[k] > 0 ? [t, J[i], f(J[i][k])] : null; }).filter(Boolean).slice(0, 5);
  return folha(IMG_OURO, tx(60, 92, R.semana + ', ' + R.dia + ' · ' + R.partidas, { s: 32, w: 600, f: '#000', max: 960 }) + tx(60, 136, J.map(j => j.nome + ' ' + pts(j.nota)).join(' · '), { s: 32, w: 600, f: '#000', max: 960 })
    + tx(56, 250, lider ? lider.nome : 'Ninguém', { s: 112, w: 900, f: '#000', max: 964 }) + tx(56, 354, lider && !R.conta ? 'está carregando o trio' : 'carregou o trio', { s: 112, w: 900, f: '#000', max: 964 })
    + premios.map(([t, j, v], i) => { const y = 404 + i * 164; return retang(60, y, 960, 148, '#000', 22) + tx(94, y + 68, t, { s: 50, w: 900, max: 500 }) + tx(94, y + 114, v, { s: 30, f: '#b8b8b8', max: 520 }) + tx(986, y + 88, j.nome, { s: 42, w: 800, f: j.cor, a: 'end', max: 350 }); }).join(''), true);
}

function imgCorrida(R) {
  const { J, jogos, lider } = R, N = jogos.length, x0 = 70, x1 = 820, y0 = 900, alt = 560;
  const soma = J.map(j => { let s = 0; return [0, ...j.porJogo.map(v => s += v)]; }), maximo = Math.max(1, ...soma.flat());
  const X = i => x0 + i * (x1 - x0) / N, Y = v => y0 - v / maximo * alt;
  // nomes no fim da linha, afastados quando as notas ficam perto
  const fim = J.map((j, i) => ({ j, y: Y(soma[i][N]) })).sort((a, b) => a.y - b.y);
  fim.forEach((f, i) => { if (i) f.y = Math.max(f.y, fim[i - 1].y + 86); });
  const sobra = Math.max(0, fim[fim.length - 1].y - (y0 - 30)); fim.forEach(f => { f.y -= sobra; });
  let desde = N; while (lider && desde > 1 && J.every((j, i) => j === lider || soma[i][desde - 1] < soma[0][desde - 1])) desde--;
  const frase = !lider ? 'A ponta terminou com a mesma nota' : desde > 1 ? 'Assumiu a ponta na partida das ' + horaBR(jogos[desde - 1].data) + ' e não largou mais' : 'Na frente do começo ao fim';
  const passo = Math.ceil(N / 10);
  return folha('#000', tx(64, 130, !lider ? 'Empate no dia' : lider.nome + (R.conta ? ' levou o dia' : ' na frente'), { s: 84, w: 900, f: IMG_OURO, max: 952 }) + tx(64, 190, frase, { s: 34, f: '#b5b5b5', max: 952 }) + tx(64, 236, R.semana + ', ' + R.dia + ' · ' + R.partidas, { s: 30, f: '#8f8f8f', max: 952 })
    + [0, .25, .5, .75, 1].map(q => retang(x0, y0 - alt * q, x1 - x0, 2, '#232323')).join('')
    + jogos.map((p, i) => (N - 1 - i) % passo ? '' : tx(X(i + 1), y0 + 44, horaBR(p.data), { s: 23, f: '#8f8f8f', a: 'middle' }) + tx(X(i + 1), y0 + 78, '#' + p.colocacao, { s: 25, w: 700, f: p.colocacao <= 5 ? IMG_OURO : '#777', a: 'middle' })).join('')
    + J.map((j, i) => `<polyline points="${soma[i].map((v, q) => X(q).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ')}" fill="none" stroke="${j.cor}" stroke-width="9" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x1}" cy="${Y(soma[i][N])}" r="13" fill="${j.cor}"/>`).reverse().join('')
    + fim.map(f => tx(850, f.y + 2, f.j.nome, { s: 32, w: 800, f: f.j.cor, max: 200 }) + tx(850, f.y + 40, pts(f.j.nota), { s: 38, w: 900 })).join('')
    + J.map((j, i) => { const x = 64 + i * 324; return retang(x, 1030, 304, 190, '#141414', 18) + retang(x, 1030, 304, 8, j.cor, 4) + tx(x + 26, 1104, plural(j.kills, 'kill', 'kills'), { s: 52, w: 900, max: 252 }) + tx(x + 26, 1150, fmt(j.dano) + ' de dano', { s: 28, f: '#a5a5a5' }) + tx(x + 26, 1190, 'melhor: ' + pts(j.melhor) + ' pts', { s: 28, f: '#a5a5a5', max: 252 }); }).join(''));
}

const MODELOS = [['podio', 'Pódio', imgPodio], ['cartaz', 'Cartaz', imgCartaz], ['placar', 'Placar', imgPlacar], ['zoeira', 'Zoeira', imgZoeira], ['corrida', 'Corrida', imgCorrida]];
const urlSvg = s => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
async function paraPng(svg) {
  const im = new Image(); im.src = urlSvg(svg); await im.decode();
  const c = document.createElement('canvas'); c.width = IMG_L; c.height = IMG_A;
  c.getContext('2d').drawImage(im, 0, 0, IMG_L, IMG_A);
  return new Promise((ok, falha) => c.toBlob(b => b ? ok(b) : falha(new Error('sem imagem')), 'image/png'));
}

function exportarDia(k) {
  const R = resumoDoDia(k), svgs = Object.fromEntries(MODELOS.map(([id, , faz]) => [id, faz(R)]));
  let modelo = null; try { modelo = localStorage.getItem('modeloImagem'); } catch (_) { /* sem memória no navegador */ }
  if (!svgs[modelo]) modelo = MODELOS[0][0];
  const d = document.createElement('dialog'); d.className = 'exporta'; d.setAttribute('aria-label', 'Exportar imagem do dia');
  d.innerHTML = '<div class="exp-cab"><b>Imagem do dia ' + R.dia + '</b><button class="filtro" data-x>Fechar</button></div><img class="exp-grande" alt="Prévia da imagem"><div class="exp-op">'
    + MODELOS.map(([id, nome]) => '<button data-m="' + id + '"><img src="' + esc(urlSvg(svgs[id])) + '" alt=""><span>' + nome + '</span></button>').join('')
    + '</div><div class="exp-acoes"><button data-zap hidden>Compartilhar</button><button data-copiar hidden>Copiar imagem</button><button data-baixar>Baixar</button></div><div class="sub" role="status"></div>';
  document.body.append(d);
  const q = s => d.querySelector(s), aviso = t => { q('[role=status]').textContent = t; };
  let arquivo = null;
  const escolher = async id => {
    modelo = id; arquivo = null; aviso('');
    try { localStorage.setItem('modeloImagem', id); } catch (_) { /* só não lembra da próxima vez */ }
    d.querySelectorAll('[data-m]').forEach(b => { b.classList.toggle('ativo', b.dataset.m === id); b.setAttribute('aria-pressed', b.dataset.m === id); });
    q('.exp-grande').src = urlSvg(svgs[id]);
    d.querySelectorAll('.exp-acoes button').forEach(b => { b.disabled = true; });
    try {
      // o PNG fica pronto antes do toque: o iPhone só deixa compartilhar na hora do toque
      const b = await paraPng(svgs[id]);
      if (modelo !== id) return;
      arquivo = new File([b], 'mvp-' + k + '-' + id + '.png', { type: 'image/png' });
      q('[data-zap]').hidden = !navigator.canShare?.({ files: [arquivo] });
      q('[data-copiar]').hidden = !(window.ClipboardItem && navigator.clipboard?.write);
      d.querySelectorAll('.exp-acoes button').forEach(x => { x.disabled = false; });
    } catch (_) { if (modelo === id) aviso('Não consegui gerar a imagem neste navegador.'); }
  };
  d.querySelectorAll('[data-m]').forEach(b => { b.onclick = () => escolher(b.dataset.m); });
  q('[data-zap]').onclick = async () => { try { await navigator.share({ files: [arquivo] }); } catch (e) { if (e.name !== 'AbortError') aviso('Não consegui compartilhar. Use Baixar.'); } };
  q('[data-copiar]').onclick = async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': arquivo })]); aviso('Copiada. Agora é só colar na conversa.'); } catch (_) { aviso('Não consegui copiar. Use Baixar.'); } };
  q('[data-baixar]').onclick = () => { const a = document.createElement('a'), u = URL.createObjectURL(arquivo); a.href = u; a.download = arquivo.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000); };
  q('[data-x]').onclick = () => d.close();
  d.onclick = ev => { if (ev.target === d) d.close(); };
  d.onclose = () => d.remove();
  addEventListener('popstate', () => d.close(), { once: true });
  d.showModal();
  escolher(modelo);
}
