// Deixa o app abrir sem internet. Com internet, a rede vem sempre primeiro: página e dados nunca ficam velhos.
const PAGINA = 'xupa-pagina-2',DADOS = 'xupa-dados-1', IMAGENS = 'xupa-imagens-1';
const ESPERA = 8000, MAX_PARTIDAS = 30;

self.addEventListener('install', e => e.waitUntil(caches.open(PAGINA)
  .then(c => c.addAll(['/', '/app.js', '/imagem.js', '/manifest.webmanifest', '/icone-192.png'].map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith('xupa-') && ![PAGINA, DADOS, IMAGENS].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim())));

async function guardar(nome, chave, r) {
  const c = await caches.open(nome);
  await c.put(chave, r);
  if (nome !== DADOS) return;
  const ps = (await c.keys()).filter(k => k.url.includes('/api/partida/'));
  await Promise.all(ps.slice(0, Math.max(0, ps.length - MAX_PARTIDAS)).map(k => c.delete(k)));
}
// rede primeiro; sem rede (ou rede travada por 8 s), a última cópia guardada, marcada com x-guardado
async function redeAntes(e, nome, chave) {
  const rede = fetch(e.request.url, { cache: 'no-cache' }).then(r => { if (r.ok) e.waitUntil(guardar(nome, chave, r.clone()).catch(() => {})); return r; });
  const guardado = async () => {
    const r = await (await caches.open(nome)).match(chave);
    if (!r) return null;
    const h = new Headers(r.headers); h.set('x-guardado', '1'); h.delete('content-encoding');
    return new Response(r.body, { status: r.status, headers: h });
  };
  try {
    const r = await Promise.race([rede, new Promise(ok => setTimeout(ok, ESPERA))]);
    if (r) return r;
  } catch (_) { return (await guardado()) || Response.error(); }
  return (await guardado()) || rede;
}
async function guardadoAntes(e) {
  const c = await caches.open(IMAGENS), g = await c.match(e.request);
  if (g) return g;
  const r = await fetch(e.request);
  if (r.ok) e.waitUntil(c.put(e.request, r.clone()).catch(() => {}));
  return r;
}

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (/^\/(arma|mapa|guia)\//.test(u.pathname)) return e.respondWith(guardadoAntes(e));
  if (u.pathname === '/api/dados' || u.pathname.startsWith('/api/partida/')) return e.respondWith(redeAntes(e, DADOS, u.pathname));
  if (u.pathname.startsWith('/api/')) return;
  e.respondWith(redeAntes(e, PAGINA, u.pathname));
});
