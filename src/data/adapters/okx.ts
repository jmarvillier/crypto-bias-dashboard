/**
 * Adaptateur OKX (SPEC_TECHNIQUE §3.4 / §4).
 * Conventions de sortie : temps en ms UTC, taux en fractions, volumes/notionnels en USD
 * (contrats convertis via `ctVal`). Jamais de valeur inventée : donnée manquante ou
 * invalide => ligne ignorée ; réponse d'erreur => `OkxError`.
 */
import type { Asset, BookLevel, Candle, FundingPoint, Liquidation, LSPoint, OIPoint, Trade } from '@/core/types';
import { SYMBOLS } from '@/config/assets';
import { getJson as defaultGetJson } from '@/data/rest/http';
import { createWsManager as defaultCreateWsManager } from '@/data/ws/manager';
import type { WsManager } from '@/data/ws/manager';
import type { BasisPoint, Bar, BookSnapshot, Capability, Stream, Ticker, VenueAdapter } from './types';

const REST = 'https://www.okx.com/api/v5';
const WS_PUBLIC = 'wss://ws.okx.com:8443/ws/v5/public';

export type OkxErrorKind = 'http' | 'api' | 'parse';
export class OkxError extends Error {
  constructor(
    public readonly kind: OkxErrorKind,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'OkxError';
  }
}

export interface OkxDeps {
  getJson: typeof defaultGetJson;
  createWsManager: typeof defaultCreateWsManager;
  /**
   * Active OI / L-S via Rubik. Désactivé par défaut : Rubik n'envoie pas d'en-tête CORS, donc
   * inutilisable depuis un navigateur (OI et L/S viennent alors de Binance/Bybit).
   */
  rubik: boolean;
}

/** Barre dashboard -> barre OKX (UTC pour >= 12h, cf. SPEC_TECHNIQUE §3.4). */
export const OKX_BAR: Record<Bar, string> = {
  '1m': '1m',
  '3m': '3m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1H',
  '2h': '2H',
  '4h': '4H',
  '12h': '12Hutc',
  '1D': '1Dutc',
  '3D': '3Dutc',
  '1W': '1Wutc',
};

const BAR_MS: Record<Bar, number> = {
  '1m': 60e3,
  '3m': 180e3,
  '5m': 300e3,
  '15m': 900e3,
  '30m': 1800e3,
  '1h': 3600e3,
  '2h': 7200e3,
  '4h': 14400e3,
  '12h': 43200e3,
  '1D': 86400e3,
  '3D': 259200e3,
  '1W': 604800e3,
};

/** Périodes supportées par Rubik : 5m, 1H, 1D. */
export function rubikPeriod(bar: Bar): '5m' | '1H' | '1D' {
  const ms = BAR_MS[bar];
  if (ms <= 1800e3) return '5m';
  if (ms <= 14400e3) return '1H';
  return '1D';
}

const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

interface Envelope<T> {
  code?: string;
  msg?: string;
  data?: T[];
}

export function parseCandles(rows: unknown): Candle[] {
  if (!Array.isArray(rows)) return [];
  const out: Candle[] = [];
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 9) continue;
    const t = num(r[0]);
    const o = num(r[1]);
    const h = num(r[2]);
    const l = num(r[3]);
    const c = num(r[4]);
    // r[7] = volCcyQuote (USDT, notionnel). Pas de repli sur un autre champ.
    const v = num(r[7]);
    if (t === null || o === null || h === null || l === null || c === null || v === null) continue;
    out.push({ t, o, h, l, c, v, closed: r[8] === '1' });
  }
  out.sort((a, b) => a.t - b.t);
  return out.filter((x, i) => i === 0 || x.t !== out[i - 1]!.t);
}

/** Clé de multiplexage OKX : canal + instrument (ou type d'instrument). */
export function okxChannelKey(c: unknown): string {
  const a = c as Record<string, string>;
  return `${a.channel}|${a.instId ?? a.instType ?? ''}`;
}

export function createOkxAdapter(deps: Partial<OkxDeps> = {}): VenueAdapter {
  const getJson = deps.getJson ?? defaultGetJson;
  const mkWs = deps.createWsManager ?? defaultCreateWsManager;

  const symbol = (asset: Asset): string | null => SYMBOLS[asset].OKX ?? null;
  const need = (asset: Asset): string => {
    const s = symbol(asset);
    if (!s) throw new OkxError('api', `OKX: ${asset} non listé`);
    return s;
  };

  async function call<T>(path: string, signal?: AbortSignal): Promise<T[]> {
    let body: Envelope<T>;
    try {
      body = await getJson<Envelope<T>>(`${REST}${path}`, { signal, venue: 'OKX' });
    } catch (e) {
      if (e instanceof OkxError) throw e;
      if (signal?.aborted) throw e;
      throw new OkxError('http', e instanceof Error ? e.message : String(e));
    }
    if (!body || typeof body !== 'object') throw new OkxError('parse', 'OKX: réponse invalide');
    if (body.code !== '0') throw new OkxError('api', `OKX: ${body.msg ?? 'erreur'}`, body.code);
    if (!Array.isArray(body.data)) throw new OkxError('parse', 'OKX: champ data manquant');
    return body.data;
  }

  // ctVal (taille d'un contrat en actif de base) : requis pour contrats -> USD.
  const ctValCache = new Map<Asset, Promise<number | null>>();
  function ctVal(asset: Asset): Promise<number | null> {
    let p = ctValCache.get(asset);
    if (!p) {
      const s = symbol(asset);
      p = s
        ? call<{ ctVal?: string }>(`/public/instruments?instType=SWAP&instId=${s}`)
            .then((d) => {
              const v = num(d[0]?.ctVal);
              return v !== null && v > 0 ? v : null;
            })
            .catch(() => {
              // échec : nouvel essai possible après 30 s (évite un appel REST par message WS)
              setTimeout(() => ctValCache.delete(asset), 30_000);
              return null;
            })
        : Promise.resolve(null);
      ctValCache.set(asset, p);
    }
    return p;
  }

  async function candles(
    asset: Asset,
    bar: Bar,
    opts: { before?: number; limit?: number; signal?: AbortSignal } = {},
  ): Promise<Candle[]> {
    const inst = need(asset);
    const want = Math.max(1, opts.limit ?? 300);
    const okxBar = OKX_BAR[bar];
    const all = new Map<number, Candle>();
    let after = opts.before; // plus ancien que ce ts
    // Sans `before` : endpoint récent (300) ; ensuite/avec `before` : history (100).
    let useHistory = after !== undefined;
    while (all.size < want) {
      const remaining = want - all.size;
      const page = Math.min(remaining, useHistory ? 100 : 300);
      const q =
        `instId=${inst}&bar=${okxBar}&limit=${page}` + (after !== undefined ? `&after=${after}` : '');
      const rows = await call<unknown>(`/market/${useHistory ? 'history-candles' : 'candles'}?${q}`, opts.signal);
      const parsed = parseCandles(rows);
      if (parsed.length === 0) break;
      for (const c of parsed) all.set(c.t, c);
      const oldest = parsed[0]!.t;
      if (after !== undefined && oldest >= after) break; // pas de progression
      after = oldest;
      useHistory = true;
      if (rows.length < page) break; // fin de l'historique
    }
    return [...all.values()].sort((a, b) => a.t - b.t).slice(-want);
  }

  async function funding(asset: Asset, opts: { signal?: AbortSignal } = {}): Promise<FundingPoint[]> {
    const inst = need(asset);
    const hist = await call<{ fundingRate?: string; realizedRate?: string; fundingTime?: string }>(
      `/public/funding-rate-history?instId=${inst}&limit=100`,
      opts.signal,
    );
    const out: FundingPoint[] = [];
    for (const h of hist) {
      const t = num(h.fundingTime);
      const rate = num(h.realizedRate) ?? num(h.fundingRate);
      if (t !== null && rate !== null) out.push({ t, rate, venue: 'OKX' });
    }
    out.sort((a, b) => a.t - b.t);
    try {
      const cur = await call<{ fundingRate?: string; ts?: string }>(
        `/public/funding-rate?instId=${inst}`,
        opts.signal,
      );
      const t = num(cur[0]?.ts);
      const rate = num(cur[0]?.fundingRate);
      if (t !== null && rate !== null && (out.length === 0 || t > out[out.length - 1]!.t)) {
        out.push({ t, rate, venue: 'OKX' });
      }
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      // le taux courant est optionnel : l'historique reste valide
    }
    return out;
  }

  /** Rubik ne couvre pas toutes les devises : erreur API => série vide (rien d'inventé). */
  async function rubik(q: string, signal?: AbortSignal): Promise<unknown[]> {
    try {
      return await call<unknown>(`/rubik/stat/contracts/${q}`, signal);
    } catch (e) {
      if (e instanceof OkxError && e.kind === 'api') return [];
      throw e;
    }
  }

  async function openInterest(asset: Asset, bar: Bar, opts: { signal?: AbortSignal } = {}): Promise<OIPoint[]> {
    need(asset);
    // Rubik est agrégé par devise (tous contrats), déjà en USD.
    const rows = await rubik(`open-interest-volume?ccy=${asset}&period=${rubikPeriod(bar)}`, opts.signal);
    const out: OIPoint[] = [];
    for (const r of rows) {
      if (!Array.isArray(r)) continue;
      const t = num(r[0]);
      const oiUsd = num(r[1]);
      if (t !== null && oiUsd !== null) out.push({ t, oiUsd, venue: 'OKX' });
    }
    return out.sort((a, b) => a.t - b.t);
  }

  async function longShortRatio(asset: Asset, bar: Bar, opts: { signal?: AbortSignal } = {}): Promise<LSPoint[]> {
    need(asset);
    const rows = await rubik(`long-short-account-ratio?ccy=${asset}&period=${rubikPeriod(bar)}`, opts.signal);
    const out: LSPoint[] = [];
    for (const r of rows) {
      if (!Array.isArray(r)) continue;
      const t = num(r[0]);
      const ratio = num(r[1]);
      if (t !== null && ratio !== null) out.push({ t, ratio, venue: 'OKX' });
    }
    return out.sort((a, b) => a.t - b.t);
  }

  async function basis(asset: Asset, opts: { signal?: AbortSignal } = {}): Promise<BasisPoint[]> {
    const inst = need(asset);
    const [mark, idx] = await Promise.all([
      call<{ markPx?: string; ts?: string }>(`/public/mark-price?instType=SWAP&instId=${inst}`, opts.signal),
      call<{ idxPx?: string; ts?: string }>(`/market/index-tickers?instId=${inst.replace(/-SWAP$/, '')}`, opts.signal),
    ]);
    const m = num(mark[0]?.markPx);
    const i = num(idx[0]?.idxPx);
    const t = num(mark[0]?.ts) ?? num(idx[0]?.ts);
    if (m === null || i === null || i <= 0 || t === null) return [];
    return [{ t, basis: (m - i) / i, venue: 'OKX' }];
  }

  // --- WebSocket public (une connexion partagée, ouverte au premier abonnement) ---
  let ws: WsManager | null = null;
  const getWs = (): WsManager =>
    (ws ??= mkWs({
      url: WS_PUBLIC,
      heartbeat: () => 'ping',
      channelKey: okxChannelKey,
      subscribeMsg: (c) => JSON.stringify({ op: 'subscribe', args: [c] }),
      unsubscribeMsg: (c) => JSON.stringify({ op: 'unsubscribe', args: [c] }),
      // les trames de données portent `arg` ; pong / event sans arg => ignorés par route (clé inconnue)
      route: (d) => {
        const a = (d as { arg?: Record<string, string> } | null)?.arg;
        return a ? okxChannelKey(a) : '\u0000';
      },
    }));

  /** `handle` reçoit chaque élément de `data` du message (async autorisé pour ctVal). */
  function stream<T>(
    arg: Record<string, string>,
    map: (item: unknown, frame: { arg?: Record<string, string> }) => Promise<T[]> | T[],
  ): Stream<T> {
    return {
      subscribe(cb) {
        let active = true;
        const unsub = getWs().subscribe(arg, (frame) => {
          if (!frame || typeof frame !== 'object') return; // ex. 'pong'
          const f = frame as { arg?: Record<string, string>; data?: unknown };
          if (!Array.isArray(f.data)) return;
          for (const item of f.data) {
            try {
              void Promise.resolve(map(item, f))
                .then((vals) => {
                  if (active) for (const v of vals) cb(v);
                })
                .catch(() => undefined); // message mal formé : ignoré
            } catch {
              /* item null / mal formé : ignoré */
            }
          }
        });
        return () => {
          active = false;
          unsub();
        };
      },
    };
  }

  const emptyStream = <T,>(): Stream<T> => ({ subscribe: () => () => undefined });

  function ticker$(asset: Asset): Stream<Ticker> {
    const s = symbol(asset);
    if (!s) return emptyStream();
    return stream({ channel: 'tickers', instId: s }, (item) => {
      const d = item as { last?: string; open24h?: string; ts?: string };
      const last = num(d.last);
      const open24h = num(d.open24h);
      const t = num(d.ts);
      return last === null || open24h === null || t === null ? [] : [{ last, open24h, t, venue: 'OKX' as const }];
    });
  }

  function book$(asset: Asset): Stream<BookSnapshot> {
    const s = symbol(asset);
    if (!s) return emptyStream();
    return stream({ channel: 'books5', instId: s }, async (item) => {
      const d = item as { asks?: unknown; bids?: unknown; ts?: string };
      const k = await ctVal(asset);
      const t = num(d.ts);
      if (k === null || t === null || !Array.isArray(d.asks) || !Array.isArray(d.bids)) return [];
      const lv = (rows: unknown[]): BookLevel[] => {
        const o: BookLevel[] = [];
        for (const r of rows) {
          if (!Array.isArray(r)) continue;
          const price = num(r[0]);
          const sz = num(r[1]);
          if (price !== null && sz !== null) o.push({ price, usd: sz * k * price });
        }
        return o;
      };
      return [{ asks: lv(d.asks), bids: lv(d.bids), t, venue: 'OKX' as const }];
    });
  }

  function trades$(asset: Asset): Stream<Trade> {
    const s = symbol(asset);
    if (!s) return emptyStream();
    return stream({ channel: 'trades', instId: s }, async (item) => {
      const d = item as { px?: string; sz?: string; side?: string; ts?: string };
      const k = await ctVal(asset);
      const price = num(d.px);
      const sz = num(d.sz);
      const t = num(d.ts);
      if (k === null || price === null || sz === null || t === null) return [];
      if (d.side !== 'buy' && d.side !== 'sell') return [];
      return [{ t, price, usd: sz * k * price, side: d.side, venue: 'OKX' as const }];
    });
  }

  function liquidations$(asset: Asset): Stream<Liquidation> {
    const s = symbol(asset);
    if (!s) return emptyStream();
    // Canal par instType, partagé entre actifs (1 abonnement WS, refcount) ; filtre sur instId.
    return {
      subscribe(cb) {
        let active = true;
        const un = liqHub.add(s, (item) => {
          void parseLiq(asset, s, item)
            .then((vals) => {
              if (active) for (const v of vals) cb(v);
            })
            .catch(() => undefined);
        });
        return () => {
          active = false;
          un();
        };
      },
    };
  }

  const liqListeners = new Map<string, Set<(item: unknown) => void>>();
  let liqUnsub: (() => void) | null = null;
  const liqHub = {
    add(inst: string, fn: (item: unknown) => void): () => void {
      let set = liqListeners.get(inst);
      if (!set) liqListeners.set(inst, (set = new Set()));
      set.add(fn);
      if (!liqUnsub) {
        liqUnsub = getWs().subscribe({ channel: 'liquidation-orders', instType: 'SWAP' }, (frame) => {
          const data = (frame as { data?: unknown } | null)?.data;
          if (!Array.isArray(data)) return;
          for (const it of data) {
            const id = (it as { instId?: string } | null)?.instId;
            if (typeof id === 'string') liqListeners.get(id)?.forEach((l) => l(it));
          }
        });
      }
      return () => {
        set.delete(fn);
        if (liqUnsub && [...liqListeners.values()].every((x) => x.size === 0)) {
          liqUnsub();
          liqUnsub = null;
        }
      };
    },
  };

  async function parseLiq(asset: Asset, s: string, item: unknown): Promise<Liquidation[]> {
    const d = item as { instId?: string; details?: unknown };
    if (d.instId !== s || !Array.isArray(d.details)) return [];
    const k = await ctVal(asset);
    if (k === null) return [];
    const out: Liquidation[] = [];
    for (const raw of d.details) {
      const x = raw as { side?: string; posSide?: string; sz?: string; bkPx?: string; ts?: string };
      const sz = num(x.sz);
      const price = num(x.bkPx);
      const t = num(x.ts);
      if (sz === null || price === null || t === null) continue;
      // Mode long/short : posSide ; mode net : side 'sell' = long liquidé.
      let side: 'long' | 'short';
      if (x.posSide === 'long' || x.posSide === 'short') side = x.posSide;
      else if (x.side === 'sell') side = 'long';
      else if (x.side === 'buy') side = 'short';
      else continue;
      out.push({ t, side, usd: sz * k * price, price, venue: 'OKX' });
    }
    return out;
  }

  const capabilities: ReadonlySet<Capability> = new Set<Capability>([
    'candles',
    'ticker',
    'book',
    'trades',
    'liquidations',
    'funding',
    'basis',
    ...(deps.rubik ? (['openInterest', 'longShort'] as const) : []),
  ]);

  return {
    id: 'OKX',
    symbol,
    capabilities,
    candles,
    ticker$,
    book$,
    trades$,
    liquidations$,
    funding,
    openInterest,
    longShortRatio,
    basis,
  };
}

/** Alias historique du stub. */
export const createOKXAdapter = createOkxAdapter;
