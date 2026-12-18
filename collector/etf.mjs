// Collecteur des flux nets quotidiens des ETF spot US (BTC, ETH) -> JSON statiques lus par le dashboard.
//
// Source : API SoSoValue v2 (clé requise, voir README « Collecteur ETF »). Farside n'est PAS utilisable : protégé par un
// contrôle anti-robot (Cloudflare), que nous ne contournons pas.
// ATTENTION : le format exact de la réponse n'a pas pu être vérifié sans clé. Le parseur est défensif et
// ÉCHOUE BRUYAMMENT (exit 1, avec les clés reçues) plutôt que d'écrire une donnée douteuse.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const ENDPOINT = 'https://api.sosovalue.xyz/openapi/v2/etf/historicalInflowChart';
export const TYPES = { btc: 'us-btc-spot', eth: 'us-eth-spot' };
const VALUE_KEYS = ['totalNetInflow', 'netInflow', 'total_net_inflow', 'net_inflow', 'totalNetFlow'];

/** Extrait le tableau d'enregistrements d'une réponse (`data`, `data.list`, `data.data`…). */
export function records(resp) {
  const d = resp && typeof resp === 'object' ? resp.data : undefined;
  if (Array.isArray(d)) return d;
  if (d && typeof d === 'object') for (const k of ['list', 'data', 'items', 'rows']) if (Array.isArray(d[k])) return d[k];
  return null;
}

/**
 * Réponse API -> `{ updatedAt: ms, flows: number[] (USD, ordre croissant par date) }`.
 * Lève une erreur si rien d'exploitable (jamais de valeur inventée).
 */
export function parseInflows(resp, { days = 30, now = Date.now() } = {}) {
  const rows = records(resp);
  if (!rows) throw new Error(`réponse inattendue (clés : ${Object.keys(resp ?? {}).join(',')})`);
  const pts = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const t = Date.parse(r.date ?? r.day ?? r.time ?? '');
    const key = VALUE_KEYS.find((k) => r[k] !== undefined && r[k] !== null && r[k] !== '' && Number.isFinite(Number(r[k])));
    if (!Number.isFinite(t) || !key) continue;
    pts.push({ t, v: Number(r[key]) });
  }
  if (pts.length === 0) throw new Error(`aucun point exploitable (exemple : ${JSON.stringify(rows[0])})`);
  pts.sort((a, b) => a.t - b.t);
  const last = pts[pts.length - 1].t;
  if (now - last > 7 * 86400000) throw new Error(`données périmées (dernier jour : ${new Date(last).toISOString()})`);
  return { updatedAt: now, flows: pts.slice(-days).map((p) => p.v) };
}

export async function fetchInflows(type, apiKey, fetchImpl = fetch) {
  const res = await fetchImpl(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-soso-api-key': apiKey },
    body: JSON.stringify({ type }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function main() {
  const key = process.env.SOSOVALUE_API_KEY;
  const out = process.argv[2] ?? 'out/etf';
  if (!key) {
    console.log('::warning::SOSOVALUE_API_KEY absent : collecte ETF ignorée (voir README).');
    return;
  }
  await mkdir(out, { recursive: true });
  let failed = false;
  for (const [asset, type] of Object.entries(TYPES)) {
    try {
      const data = parseInflows(await fetchInflows(type, key));
      await writeFile(`${out}/${asset}.json`, JSON.stringify(data) + '\n');
      console.log(`${asset}: ${data.flows.length} jours, dernier flux ${data.flows.at(-1)}`);
    } catch (e) {
      failed = true;
      console.error(`::error::${asset}: ${e.message}`);
    }
  }
  if (failed) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
