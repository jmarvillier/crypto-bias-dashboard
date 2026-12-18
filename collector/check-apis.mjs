// Contrôle hebdomadaire : les endpoints publics critiques répondent-ils encore avec le format attendu ?
// 451/403 = blocage géographique des runners GitHub (US) : signalé « ignoré », pas un échec.
import { fileURLToPath } from 'node:url';

const arr = (v) => Array.isArray(v) && v.length > 0;
export const CHECKS = [
  ['OKX candles', 'https://www.okx.com/api/v5/market/candles?instId=BTC-USDT-SWAP&bar=1H&limit=5', (j) => j.code === '0' && arr(j.data) && j.data[0].length >= 6],
  ['OKX funding', 'https://www.okx.com/api/v5/public/funding-rate-history?instId=BTC-USDT-SWAP&limit=3', (j) => j.code === '0' && arr(j.data) && 'fundingRate' in j.data[0]],
  ['OKX book', 'https://www.okx.com/api/v5/market/books?instId=BTC-USDT-SWAP&sz=5', (j) => j.code === '0' && arr(j.data?.[0]?.bids)],
  ['Binance klines', 'https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=1h&limit=5', (j) => arr(j) && j[0].length >= 6],
  ['Binance L/S', 'https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=BTCUSDT&period=1h&limit=3', (j) => arr(j) && 'longShortRatio' in j[0]],
  ['Binance OI', 'https://fapi.binance.com/futures/data/openInterestHist?symbol=BTCUSDT&period=1h&limit=3', (j) => arr(j) && 'sumOpenInterestValue' in j[0]],
  ['Bybit kline', 'https://api.bybit.com/v5/market/kline?category=linear&symbol=BTCUSDT&interval=60&limit=5', (j) => j.retCode === 0 && arr(j.result?.list)],
  ['Bybit L/S', 'https://api.bybit.com/v5/market/account-ratio?category=linear&symbol=BTCUSDT&period=1h&limit=3', (j) => j.retCode === 0 && arr(j.result?.list)],
  ['Bybit OI', 'https://api.bybit.com/v5/market/open-interest?category=linear&symbol=BTCUSDT&intervalTime=1h&limit=3', (j) => j.retCode === 0 && arr(j.result?.list)],
];

export async function run(checks = CHECKS, fetchImpl = fetch) {
  const out = [];
  for (const [name, url, ok] of checks) {
    try {
      const res = await fetchImpl(url);
      if (res.status === 451 || res.status === 403) out.push({ name, status: 'skip', msg: `HTTP ${res.status} (blocage géographique ?)` });
      else if (!res.ok) out.push({ name, status: 'fail', msg: `HTTP ${res.status}` });
      else out.push(ok(await res.json()) ? { name, status: 'ok' } : { name, status: 'fail', msg: 'format inattendu' });
    } catch (e) {
      out.push({ name, status: 'fail', msg: e.message });
    }
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const res = await run();
  for (const r of res) console.log(`${r.status.toUpperCase().padEnd(4)} ${r.name}${r.msg ? ' — ' + r.msg : ''}`);
  if (res.some((r) => r.status === 'fail')) process.exit(1);
}
