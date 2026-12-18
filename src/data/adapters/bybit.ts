/** Adaptateur Bybit v5 (linear USDT) — SPEC_TECHNIQUE §3.4 / §4. */
import type { Asset, Candle, FundingPoint, Liquidation, LSPoint, OIPoint, Trade, Venue } from '@/core/types';
import { SYMBOLS } from '@/config/assets';
import { getJson as defaultGetJson, type HttpOptions } from '@/data/rest/http';
import { createWsManager as defaultCreateWsManager, type WsManager, type WsManagerOptions } from '@/data/ws/manager';
import type { Bar, BasisPoint, BookSnapshot, Capability, Stream, Ticker, VenueAdapter } from './types';
import {
  applyBook,
  applyTicker,
  bookLevels,
  currentFunding,
  newBook,
  parseBasis,
  parseCandles,
  parseFundingHistory,
  parseLiquidations,
  parseLongShort,
  parseOpenInterest,
  parseTrades,
  type TickerState,
} from './bybit.parse';

export const BYBIT_REST = 'https://api.bybit.com';
export const BYBIT_WS = 'wss://stream.bybit.com/v5/public/linear';

export interface BybitDeps {
  getJson: <T>(url: string, opts?: HttpOptions) => Promise<T>;
  createWsManager: (opts: WsManagerOptions) => WsManager;
  now: () => number;
}

const VENUE: Venue = 'Bybit';

const KLINE: Partial<Record<Bar, { interval: string; ms: number }>> = {
  '1m': { interval: '1', ms: 60_000 },
  '3m': { interval: '3', ms: 180_000 },
  '5m': { interval: '5', ms: 300_000 },
  '15m': { interval: '15', ms: 900_000 },
  '30m': { interval: '30', ms: 1_800_000 },
  '1h': { interval: '60', ms: 3_600_000 },
  '2h': { interval: '120', ms: 7_200_000 },
  '4h': { interval: '240', ms: 14_400_000 },
  '12h': { interval: '720', ms: 43_200_000 },
  '1D': { interval: 'D', ms: 86_400_000 },
  '1W': { interval: 'W', ms: 604_800_000 },
  // '3D' : non supporté par Bybit (pas d'intervalle natif).
};

/** open-interest `intervalTime` : 5min,15min,30min,1h,4h,1d. */
const OI_INTERVAL: Partial<Record<Bar, string>> = {
  '5m': '5min',
  '15m': '15min',
  '30m': '30min',
  '1h': '1h',
  '4h': '4h',
  '1D': '1d',
};
/** account-ratio `period` : mêmes valeurs. */
const LS_PERIOD = OI_INTERVAL;

const MAX_KLINE = 1000;
const MAX_OI = 200;

const CAPS: ReadonlySet<Capability> = new Set<Capability>([
  'candles',
  'ticker',
  'book',
  'trades',
  'liquidations',
  'funding',
  'openInterest',
  'longShort',
  'basis',
]);

export function createBybitAdapter(deps?: Partial<BybitDeps>): VenueAdapter {
  const getJson = deps?.getJson ?? defaultGetJson;
  const mkWs = deps?.createWsManager ?? defaultCreateWsManager;
  const now = deps?.now ?? Date.now;

  let ws: WsManager | null = null;
  const manager = (): WsManager => {
    ws ??= mkWs({
      url: BYBIT_WS,
      heartbeat: () => JSON.stringify({ op: 'ping' }),
      staleMs: 30_000,
      channelKey: (c) => String(c),
      subscribeMsg: (c) => JSON.stringify({ op: 'subscribe', args: [String(c)] }),
      unsubscribeMsg: (c) => JSON.stringify({ op: 'unsubscribe', args: [String(c)] }),
      route: (d) => {
        const topic = (d as { topic?: unknown } | null)?.topic;
        return typeof topic === 'string' ? topic : '\u0000'; // pong / ack : aucun canal
      },
    });
    return ws;
  };

  const symbol = (asset: Asset): string | null => SYMBOLS[asset]?.[VENUE] ?? null;
  const need = (asset: Asset): string => {
    const s = symbol(asset);
    if (!s) throw new Error(`Bybit: ${asset} non listé`);
    return s;
  };
  const get = <T>(path: string, params: Record<string, string | number | undefined>, signal?: AbortSignal) => {
    const q = Object.entries(params)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
      .join('&');
    return getJson<T>(`${BYBIT_REST}${path}?${q}`, { signal, venue: VENUE });
  };

  /** Flux WS : topic Bybit passé tel quel comme `channel` au gestionnaire (convention : chaîne). */
  function stream<T>(asset: Asset, topicPrefix: string, handler: () => (msg: unknown) => T[]): Stream<T> {
    return {
      subscribe(cb) {
        const sym = symbol(asset);
        if (!sym) return () => undefined; // non listé : flux vide
        const onMsg = handler();
        return manager().subscribe(`${topicPrefix}.${sym}`, (data) => {
          for (const v of onMsg(data)) cb(v);
        });
      },
    };
  }

  async function candles(
    asset: Asset,
    bar: Bar,
    opts?: { before?: number; limit?: number; signal?: AbortSignal },
  ): Promise<Candle[]> {
    const k = KLINE[bar];
    if (!k) throw new Error(`Bybit: barre ${bar} non supportée`);
    const limit = Math.min(Math.max(opts?.limit ?? 300, 1), MAX_KLINE);
    const resp = await get<unknown>(
      '/v5/market/kline',
      {
        category: 'linear',
        symbol: need(asset),
        interval: k.interval,
        limit,
        end: opts?.before !== undefined ? opts.before - 1 : undefined,
      },
      opts?.signal,
    );
    const out = parseCandles(resp, k.ms, now());
    return opts?.before !== undefined ? out.filter((c) => c.t < opts.before!) : out;
  }

  async function tickersResp(asset: Asset, signal?: AbortSignal): Promise<unknown> {
    return get<unknown>('/v5/market/tickers', { category: 'linear', symbol: need(asset) }, signal);
  }

  async function funding(asset: Asset, opts?: { signal?: AbortSignal }): Promise<FundingPoint[]> {
    const [hist, tick] = await Promise.allSettled([
      get<unknown>('/v5/market/funding/history', { category: 'linear', symbol: need(asset), limit: 200 }, opts?.signal),
      tickersResp(asset, opts?.signal),
    ]);
    if (hist.status === 'rejected') throw hist.reason;
    const out = parseFundingHistory(hist.value);
    if (tick.status === 'fulfilled') {
      const cur = currentFunding(tick.value);
      // Point courant (prévisionnel) horodaté à l'instant serveur, ajouté s'il est postérieur à l'historique.
      if (cur && (out.length === 0 || cur.t > out[out.length - 1]!.t)) out.push(cur);
    }
    return out;
  }

  async function openInterest(asset: Asset, bar: Bar, opts?: { signal?: AbortSignal }): Promise<OIPoint[]> {
    const interval = OI_INTERVAL[bar];
    const k = KLINE[bar];
    if (!interval || !k) throw new Error(`Bybit: OI barre ${bar} non supportée`);
    const sym = need(asset);
    const [oi, kl] = await Promise.all([
      get<unknown>(
        '/v5/market/open-interest',
        { category: 'linear', symbol: sym, intervalTime: interval, limit: MAX_OI },
        opts?.signal,
      ),
      get<unknown>(
        '/v5/market/kline',
        { category: 'linear', symbol: sym, interval: k.interval, limit: MAX_OI },
        opts?.signal,
      ),
    ]);
    // OI en unités de base -> USD via la clôture de la bougie de même horodatage.
    const px = new Map(parseCandles(kl, k.ms, now()).map((c) => [c.t, c.c]));
    return parseOpenInterest(oi, (t) => px.get(t) ?? null);
  }

  async function longShortRatio(asset: Asset, bar: Bar, opts?: { signal?: AbortSignal }): Promise<LSPoint[]> {
    const period = LS_PERIOD[bar];
    if (!period) throw new Error(`Bybit: L/S barre ${bar} non supportée`);
    const resp = await get<unknown>(
      '/v5/market/account-ratio',
      { category: 'linear', symbol: need(asset), period, limit: 500 },
      opts?.signal,
    );
    return parseLongShort(resp);
  }

  async function basis(asset: Asset, opts?: { signal?: AbortSignal }): Promise<BasisPoint[]> {
    return parseBasis(await tickersResp(asset, opts?.signal));
  }

  return {
    id: VENUE,
    symbol,
    capabilities: CAPS,
    candles,
    ticker$: (asset): Stream<Ticker> =>
      stream<Ticker>(asset, 'tickers', () => {
        const st: TickerState = { last: NaN, open24h: NaN };
        return (msg) => {
          const t = applyTicker(st, msg);
          return t === null ? [] : [{ last: st.last, open24h: st.open24h, t, venue: VENUE }];
        };
      }),
    book$: (asset): Stream<BookSnapshot> =>
      stream<BookSnapshot>(asset, 'orderbook.50', () => {
        const st = newBook();
        return (msg) => {
          const t = applyBook(st, msg);
          if (t === null) return [];
          const { bids, asks } = bookLevels(st);
          return [{ bids, asks, t, venue: VENUE }];
        };
      }),
    trades$: (asset): Stream<Trade> => stream<Trade>(asset, 'publicTrade', () => parseTrades),
    liquidations$: (asset): Stream<Liquidation> => stream<Liquidation>(asset, 'allLiquidation', () => parseLiquidations),
    funding,
    openInterest,
    longShortRatio,
    basis,
  };
}
