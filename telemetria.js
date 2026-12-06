// Resume a telemetria de uma partida para os jogadores do trio.
// Telemetria não conta no limite da API; o arquivo bruto (5 a 30 MB) é descartado, só o resumo fica.
const { nomeCausador, nomeItem } = require('./dicionarios');

const ehBot = c => !!c && String(c.accountId || '').startsWith('ai.');
// itens da categoria Weapon que não são armas de verdade
const NAO_ARMA = /IntegratedRepair/;
const ehArma = it => it?.category === 'Weapon' && !NAO_ARMA.test(it.itemId);
const VERSAO_TELE = 3;
// hit chart: parte do corpo de cada acerto de arma de fogo em inimigo
const PARTE = { HeadShot: 'cabeca', TorsoShot: 'tronco', PelvisShot: 'pelvis', ArmShot: 'braco', LegShot: 'perna' };
const PEGAS = new Set(['LogItemPickup', 'LogItemPickupFromLootBox', 'LogItemPickupFromCarepackage']);

async function baixarTelemetria(url) {
  const r = await fetch(url, { headers: { 'Accept-Encoding': 'gzip' } });
  if (!r.ok) throw new Error('telemetria HTTP ' + r.status);
  return r.json();
}

function resumirTelemetria(eventos, trio) {
  const inicio = eventos.find(e => e._T === 'LogMatchStart');
  const t0 = inicio ? Date.parse(inicio._D) : Date.parse(eventos[0]._D);
  const seg = e => Math.max(0, Math.round((Date.parse(e._D) - t0) / 1000));
  const nosso = c => !!c && trio.includes(c.name);
  const m = v => Math.round((v || 0) / 100);                    // cm -> m
  const xy = c => c?.location ? [m(c.location.x), m(c.location.y)] : null;

  const j = {};
  const pj = nome => j[nome] ??= { armas: {}, kh: 0, kb: 0, pegas: 0, mortoPor: null, derrubadoPor: null, pouso: null, kp: [], rota: [], hits: { cabeca: 0, tronco: 0, pelvis: 0, braco: 0, perna: 0 } };
  const zona = [];
  const arma = (nome, a) => pj(nome).armas[a] ??= { k: 0, d: 0, dano: 0, hs: 0, p: 0, e: 0 };
  const feed = [];

  for (const e of eventos) {
    switch (e._T) {
      case 'LogPlayerKillV2': {
        const inf = e.killerDamageInfo || e.finishDamageInfo || {};
        const a = inf.damageCauserName ? nomeCausador(inf.damageCauserName) : (e.finishDamageInfo?.damageTypeCategory === 'Damage_BlueZone' ? 'Zona azul' : '?');
        const k = e.killer;
        feed.push({ t: seg(e), m: k?.name || null, mt: k?.teamId ?? null, mb: ehBot(k), v: e.victim?.name, vt: e.victim?.teamId, vb: ehBot(e.victim),
          a, dist: Math.round((inf.distance || 0) / 100), hs: inf.damageReason === 'HeadShot', mp: xy(k), vp: xy(e.victim) });
        if (nosso(k)) {
          const s = arma(k.name, a); s.k++; if (inf.damageReason === 'HeadShot') s.hs++;
          if (ehBot(e.victim)) pj(k.name).kb++; else pj(k.name).kh++;
          const vp = xy(e.victim); if (vp) pj(k.name).kp.push(vp);
        }
        if (nosso(e.victim)) pj(e.victim.name).mortoPor = { nome: k?.name || null, arma: a, dist: Math.round((inf.distance || 0) / 100), bot: ehBot(k), t: seg(e), pos: xy(e.victim) };
        break;
      }
      case 'LogPlayerMakeGroggy':
        if (nosso(e.attacker)) arma(e.attacker.name, nomeCausador(e.damageCauserName)).d++;
        if (nosso(e.victim)) pj(e.victim.name).derrubadoPor = { nome: e.attacker?.name || null, arma: nomeCausador(e.damageCauserName), bot: ehBot(e.attacker) };
        break;
      case 'LogPlayerTakeDamage':
        if (nosso(e.attacker) && e.damage > 0 && e.victim && e.victim.teamId !== e.attacker.teamId) {
          arma(e.attacker.name, nomeCausador(e.damageCauserName)).dano += e.damage;
          if (String(e.damageTypeCategory).startsWith('Damage_Gun') && PARTE[e.damageReason]) pj(e.attacker.name).hits[PARTE[e.damageReason]]++;
        }
        break;
      case 'LogPlayerPosition':
        // rota a cada ~10 s (inclui o avião); elapsedTime 0 é o lobby de espera
        if (nosso(e.character) && e.elapsedTime > 0) pj(e.character.name).rota.push([e.elapsedTime, ...xy(e.character)]);
        break;
      case 'LogParachuteLanding':
        if (nosso(e.character) && !pj(e.character.name).pouso) pj(e.character.name).pouso = [...xy(e.character), seg(e)];
        break;
      case 'LogGameStatePeriodic': {
        const g = e.gameState || {};
        // zona azul (atual) e círculo branco (próxima), em metros
        zona.push([g.elapsedTime, m(g.safetyZonePosition?.x), m(g.safetyZonePosition?.y), m(g.safetyZoneRadius),
          m(g.poisonGasWarningPosition?.x), m(g.poisonGasWarningPosition?.y), m(g.poisonGasWarningRadius)]);
        break;
      }
      case 'LogItemEquip':
        if (nosso(e.character) && ehArma(e.item)) arma(e.character.name, nomeItem(e.item.itemId)).e++;
        break;
      default:
        if (PEGAS.has(e._T) && nosso(e.character) && ehArma(e.item)) {
          arma(e.character.name, nomeItem(e.item.itemId)).p++;
          pj(e.character.name).pegas++;
        }
    }
  }
  for (const s of Object.values(j)) for (const a of Object.values(s.armas)) a.dano = Math.round(a.dano);
  return { versao: VERSAO_TELE, mapa: inicio?.mapName || null, jogadores: j, feed, zona };
}

module.exports = { baixarTelemetria, resumirTelemetria, VERSAO_TELE };
