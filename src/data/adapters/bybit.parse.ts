/** Parseurs défensifs Bybit v5 (linear USDT). Jamais de valeur inventée : ligne invalide = ignorée. */
import type { BookLevel, Candle, FundingPoint, Liquidation, LSPoint, OIPoint, Trade } from '@/core/types';
import type { BasisPoint } from './types';

const VENUE = 'Bybit' as const;

export function num(x: unknown): number {
  if (typeof x === 'number') return Number.isFinite(x) ? x : NaN;
  if (typeof x === 'string' && x.trim() !== '') {
    const n = Number(x);
    return Number.isFinite(n) ? n : NaN;
  }
  return NaN;
}

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

export interface BybitEnvelope {
  retCode?: unknown;
  retMsg?: unknown;
  result?: unknown;
  time?: unknown;
}

/** Vérifie l'enveloppe REST et renvoie `result` ; lève si retCode != 0 ou forme inattendue. */
export function unwrap(resp: unknown): { result: Record<string, unknown>; time: number } {
  if (!isObj(resp)) throw new Error('Bybit: réponse invalide');
  if (num(resp.retCode) !== 0) throw new Error(`Bybit: retCode=${String(resp.retCode)} ${String(resp.retMsg ?? '')}`);
  if (!isObj(resp.result)) throw new Error('Bybit: result manquant');
  return { result: resp.result, time: num(resp.time) };
}

function list(result: Record<string, unknown>): unknown[] {
  return Array.isArray(result.list) ? result.list : [];
}

function sortAsc<T extends { t: number }>(a: T[]): T[] {
  return a.sort((x, y) => x.t - y.t);
}

/** kline : [startTime, open, high, low, close, volume, turnover] (décroissant). v = turnover (USDT). */
export function parseCandles(resp: unknown, barMs: number, now: number): Candle[] {
  const out: Candle[] = [];
  for (const row of list(unwrap(resp).result)) {
    if (!Array.isArray(row)) continue;
    const t = num(row[0]);
    const o = num(row[1]);
    const h = num(row[2]);
    const l = num(row[3]);
    const c = num(row[4]);
    const v = num(row[6]);
    if ([t, o, h, l, c, v].some(Number.isNaN)) continue;
    out.push({ t, o, h, l, c, v, closed: t + barMs <= now });
  }
  return sortAsc(out);
}

export function parseFundingHistory(resp: unknown): FundingPoint[] {
  const out: FundingPoint[] = [];
  for (const r of list(unwrap(resp).result)) {
    if (!isObj(r)) continue;
    const t = num(r.fundingRateTimestamp);
    const rate = num(r.fundingRate);
    if (Number.isNaN(t) || Number.isNaN(rate)) continue;
    out.push({ t, rate, venue: VENUE });
  }
  return sortAsc(out);
}

export interface TickerRow {
  last: number;
  mark: number;
  index: number;
  funding: number;
  prev24h: number;
}

/** /v5/market/tickers (une seule entrée attendue). */
export function parseTickerRow(resp: unknown): { row: TickerRow; time: number } | null {
  const { result, time } = unwrap(resp);
  const r = list(result)[0];
  if (!isObj(r)) return null;
  return {
    time,
    row: {
      last: num(r.lastPrice),
      mark: num(r.markPrice),
      index: num(r.indexPrice),
      funding: num(r.fundingRate),
      prev24h: num(r.prevPrice24h),
    },
  };
}

/** Funding courant (prévisionnel) issu des tickers, horodaté à l'instant serveur. */
export function currentFunding(resp: unknown): FundingPoint | null {
  const p = parseTickerRow(resp);
  if (!p || Number.isNaN(p.row.funding) || Number.isNaN(p.time)) return null;
  return { t: p.time, rate: p.row.funding, venue: VENUE };
}

/** Basis = (mark − index) / index ; l'index est le composite spot Bybit. */
export function parseBasis(resp: unknown): BasisPoint[] {
  const p = parseTickerRow(resp);
  if (!p || Number.isNaN(p.time)) return [];
  const { mark, index } = p.row;
  if (Number.isNaN(mark) || Number.isNaN(index) || index <= 0) return [];
  return [{ t: p.time, basis: (mark - index) / index, venue: VENUE }];
}

/** open-interest : openInterest en unités de base ; converti en USD via `priceAt(t)` (null = ignoré). */
export function parseOpenInterest(resp: unknown, priceAt: (t: number) => number | null): OIPoint[] {
  const out: OIPoint[] = [];
  for (const r of list(unwrap(resp).result)) {
    if (!isObj(r)) continue;
    const t = num(r.timestamp);
    const oi = num(r.openInterest);
    if (Number.isNaN(t) || Number.isNaN(oi)) continue;
    const px = priceAt(t);
    if (px === null || !(px > 0)) continue;
    out.push({ t, oiUsd: oi * px, venue: VENUE });
  }
  return sortAsc(out);
}

/** account-ratio : ratio = buyRatio / sellRatio (comptes long / comptes short). */
export function parseLongShort(resp: unknown): LSPoint[] {
  const out: LSPoint[] = [];
  for (const r of list(unwrap(resp).result)) {
    if (!isObj(r)) continue;
    const t = num(r.timestamp);
    const buy = num(r.buyRatio);
    const sell = num(r.sellRatio);
    if (Number.isNaN(t) || Number.isNaN(buy) || Number.isNaN(sell) || sell <= 0) continue;
    out.push({ t, ratio: buy / sell, venue: VENUE });
  }
  return sortAsc(out);
}

// ---------------------------------------------------------------- WebSocket

/** Accepte une trame objet ou chaîne JSON. */
export function frame(msg: unknown): Record<string, unknown> | null {
  if (typeof msg === 'string') {
    try {
      const j: unknown = JSON.parse(msg);
      return isObj(j) ? j : null;
    } catch {
      return null;
    }
  }
  return isObj(msg) ? msg : null;
}

function dataArray(m: Record<string, unknown>): unknown[] {
  return Array.isArray(m.data) ? m.data : [];
}

export function parseTrades(msg: unknown): Trade[] {
  const m = frame(msg);
  if (!m) return [];
  const out: Trade[] = [];
  for (const d of dataArray(m)) {
    if (!isObj(d)) continue;
    const t = num(d.T);
    const price = num(d.p);
    const qty = num(d.v);
    const side = d.S === 'Buy' ? 'buy' : d.S === 'Sell' ? 'sell' : null;
    if (Number.isNaN(t) || Number.isNaN(price) || Number.isNaN(qty) || !side) continue;
    out.push({ t, price, usd: price * qty, side, venue: VENUE });
  }
  return out;
}

/** S = côté de la POSITION liquidée : Buy = long liquidé, Sell = short liquidé. v = taille en base. */
export function parseLiquidations(msg: unknown): Liquidation[] {
  const m = frame(msg);
  if (!m) return [];
  const out: Liquidation[] = [];
  for (const d of dataArray(m)) {
    if (!isObj(d)) continue;
    const t = num(d.T);
    const price = num(d.p);
    const qty = num(d.v);
    const side = d.S === 'Buy' ? 'long' : d.S === 'Sell' ? 'short' : null;
    if (Number.isNaN(t) || Number.isNaN(price) || Number.isNaN(qty) || !side) continue;
    out.push({ t, side, usd: price * qty, price, venue: VENUE });
  }
  return out;
}

/** Carnet local : prix -> taille en base. */
export interface BookState {
  /** true après un snapshot ; les deltas sont ignorés avant. */
  synced: boolean;
  bids: Map<number, number>;
  asks: Map<number, number>;
}
export function newBook(): BookState {
  return { synced: false, bids: new Map(), asks: new Map() };
}

function applySide(map: Map<number, number>, rows: unknown): void {
  if (!Array.isArray(rows)) return;
  for (const r of rows) {
    if (!Array.isArray(r)) continue;
    const p = num(r[0]);
    const q = num(r[1]);
    if (Number.isNaN(p) || Number.isNaN(q)) continue;
    if (q === 0) map.delete(p);
    else map.set(p, q);
  }
}

/** Applique snapshot/delta ; renvoie le timestamp du message ou null si message ignoré. */
export function applyBook(state: BookState, msg: unknown): number | null {
  const m = frame(msg);
  if (!m || !isObj(m.data)) return null;
  const d = m.data;
  const isSnapshot = m.type === 'snapshot' || num(d.u) === 1;
  if (m.type !== 'snapshot' && m.type !== 'delta') return null;
  if (isSnapshot) {
    state.bids.clear();
    state.asks.clear();
    state.synced = true;
  } else if (!state.synced) {
    return null;
  }
  applySide(state.bids, d.b);
  applySide(state.asks, d.a);
  const ts = num(m.ts);
  return Number.isNaN(ts) ? null : ts;
}

export function bookLevels(state: BookState): { bids: BookLevel[]; asks: BookLevel[] } {
  const toLv = (e: [number, number]): BookLevel => ({ price: e[0], usd: e[0] * e[1] });
  return {
    bids: [...state.bids.entries()].sort((a, b) => b[0] - a[0]).map(toLv),
    asks: [...state.asks.entries()].sort((a, b) => a[0] - b[0]).map(toLv),
  };
}

export interface TickerState {
  last: number;
  open24h: number;
}

/** tickers.* : snapshot puis deltas partiels ; fusionne dans `state`. */
export function applyTicker(state: TickerState, msg: unknown): number | null {
  const m = frame(msg);
  if (!m || !isObj(m.data)) return null;
  const last = num(m.data.lastPrice);
  const prev = num(m.data.prevPrice24h);
  if (!Number.isNaN(last)) state.last = last;
  if (!Number.isNaN(prev)) state.open24h = prev;
  const ts = num(m.ts);
  if (Number.isNaN(ts) || Number.isNaN(state.last) || Number.isNaN(state.open24h)) return null;
  return ts;
}
