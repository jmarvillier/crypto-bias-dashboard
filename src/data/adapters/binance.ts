/** Adaptateur Binance USDT-M futures (SPEC_TECHNIQUE §3.4/§4). Parseurs défensifs : une valeur invalide est écartée, jamais inventée. */
import type { Asset, Candle, FundingPoint, Liquidation, LSPoint, OIPoint, Trade, BookLevel } from '@/core/types';
import { SYMBOLS } from '@/config/assets';
import { getJson } from '@/data/rest/http';
import { createWsManager } from '@/data/ws/manager';
import type { WsManager, WsManagerOptions } from '@/data/ws/manager';
import type { BasisPoint, Bar, BookSnapshot, Capability, Stream, Ticker, VenueAdapter } from './types';

const REST = 'https://fapi.binance.com';
const WS = 'wss://fstream.binance.com/ws';

export interface BinanceDeps {
  getJson: <T>(url: string, opts?: { signal?: AbortSignal; venue?: string }) => Promise<T>;
  createWs: (opts: WsManagerOptions) => WsManager;
  now: () => number;
}

const KLINE_INTERVAL: Record<Bar, string> = {
  '1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '2h': '2h',
  '4h': '4h', '12h': '12h', '1D': '1d', '3D': '3d', '1W': '1w',
};
/** /futures/data/* : périodes supportées uniquement (pas de 1m/3m/3D/1W → liste vide). */
const DATA_PERIOD: Partial<Record<Bar, string>> = {
  '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '2h': '2h', '4h': '4h', '12h': '12h', '1D': '1d',
};
const BAR_MS: Record<Bar, number> = {
  '1m': 60e3, '3m': 180e3, '5m': 300e3, '15m': 900e3, '30m': 1800e3, '1h': 3600e3, '2h': 7200e3,
  '4h': 14400e3, '12h': 43200e3, '1D': 86400e3, '3D': 259200e3, '1W': 604800e3,
};

function num(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
function rec(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

export function parseKlines(raw: unknown, now: number): Candle[] {
  const out: Candle[] = [];
  for (const row of arr(raw)) {
    const r = arr(row);
    const t = num(r[0]), o = num(r[1]), h = num(r[2]), l = num(r[3]), c = num(r[4]);
    const closeT = num(r[6]);
    // Volume en USD notionnel (quote volume) ; à défaut on n'invente rien : bougie écartée.
    const v = num(r[7]);
    if (t === null || o === null || h === null || l === null || c === null || v === null || closeT === null) continue;
    out.push({ t, o, h, l, c, v, closed: closeT < now });
  }
  return out.sort((a, b) => a.t - b.t);
}

export function parseFunding(raw: unknown): FundingPoint[] {
  const out: FundingPoint[] = [];
  for (const it of arr(raw)) {
    const r = rec(it);
    if (!r) continue;
    const t = num(r.fundingTime), rate = num(r.fundingRate);
    if (t === null || rate === null) continue;
    out.push({ t, rate, venue: 'Binance' });
  }
  return out.sort((a, b) => a.t - b.t);
}

export function parseOIHist(raw: unknown): OIPoint[] {
  const out: OIPoint[] = [];
  for (const it of arr(raw)) {
    const r = rec(it);
    if (!r) continue;
    const t = num(r.timestamp), oiUsd = num(r.sumOpenInterestValue);
    if (t === null || oiUsd === null) continue;
    out.push({ t, oiUsd, venue: 'Binance' });
  }
  return out.sort((a, b) => a.t - b.t);
}

export function parseLS(raw: unknown): LSPoint[] {
  const out: LSPoint[] = [];
  for (const it of arr(raw)) {
    const r = rec(it);
    if (!r) continue;
    const t = num(r.timestamp), ratio = num(r.longShortRatio);
    if (t === null || ratio === null) continue;
    out.push({ t, ratio, venue: 'Binance' });
  }
  return out.sort((a, b) => a.t - b.t);
}

export function parseBasis(raw: unknown): BasisPoint[] {
  const r = rec(Array.isArray(raw) ? raw[0] : raw);
  if (!r) return [];
  const mark = num(r.markPrice), index = num(r.indexPrice), t = num(r.time);
  if (mark === null || index === null || t === null || index <= 0) return [];
  return [{ t, basis: (mark - index) / index, venue: 'Binance' }];
}

export function parseTicker(m: unknown): Ticker | null {
  const r = rec(m);
  if (!r) return null;
  const last = num(r.c), open24h = num(r.o), t = num(r.E);
  if (last === null || open24h === null || t === null) return null;
  return { last, open24h, t, venue: 'Binance' };
}

function levels(v: unknown): BookLevel[] {
  const out: BookLevel[] = [];
  for (const x of arr(v)) {
    const p = num(arr(x)[0]), q = num(arr(x)[1]);
    if (p === null || q === null || q <= 0) continue;
    out.push({ price: p, usd: p * q });
  }
  return out;
}
export function parseDepth(m: unknown): BookSnapshot | null {
  const r = rec(m);
  if (!r) return null;
  const t = num(r.T) ?? num(r.E);
  if (t === null || !Array.isArray(r.b) || !Array.isArray(r.a)) return null;
  return { bids: levels(r.b), asks: levels(r.a), t, venue: 'Binance' };
}

/** Réponse REST /fapi/v1/depth : { bids: [[p, q]], asks: [[p, q]], T }. */
export function parseDepthRest(m: unknown, now: number): BookSnapshot | null {
  const r = rec(m);
  if (!r || !Array.isArray(r.bids) || !Array.isArray(r.asks)) return null;
  const bids = levels(r.bids);
  const asks = levels(r.asks);
  if (!bids.length || !asks.length) return null;
  return { bids, asks, t: num(r.T) ?? num(r.E) ?? now, venue: 'Binance' };
}

export function parseAggTrade(m: unknown): Trade | null {
  const r = rec(m);
  if (!r) return null;
  const t = num(r.T), price = num(r.p), q = num(r.q);
  if (t === null || price === null || q === null || typeof r.m !== 'boolean') return null;
  // m = true : l'acheteur est maker => l'agresseur vend.
  return { t, price, usd: price * q, side: r.m ? 'sell' : 'buy', venue: 'Binance' };
}

export function parseForceOrder(m: unknown): Liquidation | null {
  const r = rec(m);
  const o = r ? rec(r.o) : null;
  if (!o) return null;
  const t = num(o.T) ?? num(r?.E), side = o.S;
  const z = num(o.z);
  const qty = z !== null && z > 0 ? z : num(o.q);
  const price = num(o.ap) && (num(o.ap) as number) > 0 ? num(o.ap) : num(o.p);
  if (t === null || qty === null || price === null || (side !== 'SELL' && side !== 'BUY')) return null;
  // Ordre SELL de liquidation = position longue liquidée.
  return { t, side: side === 'SELL' ? 'long' : 'short', usd: price * qty, price, venue: 'Binance' };
}

function decode(data: unknown): unknown {
  if (typeof data === 'string') {
    try {
      return JSON.parse(data);
    } catch {
      return null;
    }
  }
  return data;
}

export function createBinanceAdapter(deps?: Partial<BinanceDeps>): VenueAdapter {
  const d: BinanceDeps = {
    getJson: (u, o) => getJson(u, o),
    createWs: (o) => createWsManager(o),
    now: () => Date.now(),
    ...deps,
  };

  const symbol = (asset: Asset): string | null => SYMBOLS[asset]?.Binance ?? null;
  const need = (asset: Asset): string => {
    const s = symbol(asset);
    if (!s) throw new Error(`Binance: ${asset} non listé`);
    return s;
  };
  const get = <T>(path: string, signal?: AbortSignal): Promise<T> =>
    d.getJson<T>(`${REST}${path}`, { signal, venue: 'Binance' });

  function stream<T>(asset: Asset, name: string, parse: (m: unknown) => T | null): Stream<T> {
    return {
      subscribe(cb) {
        const sym = symbol(asset);
        if (!sym) return () => undefined;
        const channel = `${sym.toLowerCase()}@${name}`;
        const ws = d.createWs({ url: `${WS}/${channel}` });
        const off = ws.subscribe(channel, (data) => {
          const v = parse(decode(data));
          if (v !== null) cb(v);
        });
        return () => {
          off();
          ws.close();
        };
      },
    };
  }

  const capabilities: ReadonlySet<Capability> = new Set<Capability>([
    'candles', 'ticker', 'book', 'trades', 'liquidations', 'funding', 'openInterest', 'longShort', 'basis',
  ]);

  return {
    id: 'Binance',
    symbol,
    capabilities,

    async candles(asset, bar, opts = {}) {
      const sym = need(asset);
      const limit = Math.min(Math.max(opts.limit ?? 500, 1), 1500);
      let q = `symbol=${sym}&interval=${KLINE_INTERVAL[bar]}&limit=${limit}`;
      if (opts.before !== undefined) q += `&endTime=${opts.before - 1}`;
      const raw = await get<unknown>(`/fapi/v1/klines?${q}`, opts.signal);
      return parseKlines(raw, d.now()).filter((c) => opts.before === undefined || c.t < opts.before);
    },

    async depth(asset, opts = {}) {
      const raw = await get<unknown>(`/fapi/v1/depth?symbol=${need(asset)}&limit=1000`, opts.signal);
      const book = parseDepthRest(raw, d.now());
      if (!book) throw new Error('Binance: carnet profond invalide');
      return book;
    },

    ticker$: (asset) => stream(asset, 'ticker', parseTicker),
    book$: (asset) => stream(asset, 'depth20@500ms', parseDepth),
    trades$: (asset) => stream(asset, 'aggTrade', parseAggTrade),
    liquidations$: (asset) => stream(asset, 'forceOrder', parseForceOrder),

    async funding(asset, opts = {}) {
      const sym = need(asset);
      return parseFunding(await get<unknown>(`/fapi/v1/fundingRate?symbol=${sym}&limit=200`, opts.signal));
    },

    async openInterest(asset, bar, opts = {}) {
      const sym = need(asset);
      const period = DATA_PERIOD[bar];
      if (!period) return [];
      const pts = parseOIHist(
        await get<unknown>(`/futures/data/openInterestHist?symbol=${sym}&period=${period}&limit=500`, opts.signal),
      );
      // Point courant : OI en base × prix mark. Best-effort, ignoré en cas d'échec.
      try {
        const [oi, prem] = await Promise.all([
          get<unknown>(`/fapi/v1/openInterest?symbol=${sym}`, opts.signal),
          get<unknown>(`/fapi/v1/premiumIndex?symbol=${sym}`, opts.signal),
        ]);
        const o = rec(oi), p = rec(prem);
        const qty = num(o?.openInterest), mark = num(p?.markPrice), t = num(o?.time);
        const last = pts[pts.length - 1];
        if (qty !== null && mark !== null && t !== null && (!last || t >= last.t + BAR_MS[bar] / 2)) {
          pts.push({ t, oiUsd: qty * mark, venue: 'Binance' });
        }
      } catch (e) {
        if (opts.signal?.aborted) throw e;
      }
      return pts;
    },

    async longShortRatio(asset, bar, opts = {}) {
      const sym = need(asset);
      const period = DATA_PERIOD[bar];
      if (!period) return [];
      return parseLS(
        await get<unknown>(
          `/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=${period}&limit=500`,
          opts.signal,
        ),
      );
    },

    async basis(asset, opts = {}) {
      const sym = need(asset);
      return parseBasis(await get<unknown>(`/fapi/v1/premiumIndex?symbol=${sym}`, opts.signal));
    },
  };
}
