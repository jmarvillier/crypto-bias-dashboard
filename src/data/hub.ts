/**
 * Hub de données multi-bourses (SPEC_TECHNIQUE §3.4, §4, §6).
 * Orchestre les adaptateurs selon leurs `capabilities`, charge tout en parallèle, agrège
 * (moyenne pondérée OI pour le funding, somme pour OI/liquidations), bascule de source,
 * suit la fraîcheur par flux et pousse les mises à jour temps réel.
 * Une série indisponible reste vide / `null` : jamais inventée.
 */
import { ETF_ASSETS } from '@/config/assets';
import { defaultConfig } from '@/config/defaults';
import { ETF_DEFAULT_MAX_AGE_MS, loadEtfFlows } from '@/data/collected/etf';
import { createBinanceAdapter } from '@/data/adapters/binance';
import { createBybitAdapter } from '@/data/adapters/bybit';
import { createOKXAdapter } from '@/data/adapters/okx';
import type { Bar, BasisPoint, BookSnapshot, Capability, Ticker, VenueAdapter } from '@/data/adapters/types';
import { openCandleCache } from '@/data/cache/idb';
import type { CandleCache } from '@/data/cache/idb';
import type { Hub } from '@/data/types';
import { bucketBook, WALL_BUCKETS, type DeepBook } from '@/core/book';
import { TF_MINUTES } from '@/core/types';
import type {
  Asset,
  BookLevel,
  Candle,
  FundingPoint,
  Liquidation,
  LSPoint,
  OIPoint,
  TF,
  TunnelTF,
  Venue,
  Wall,
} from '@/core/types';
import type { Snapshot, SourceState, SourceStatus } from '@/store/types';

export interface HubDeps {
  /** Adaptateurs injectés (tests). Défaut : OKX, Binance, Bybit (ceux dont la construction échoue sont ignorés). Ordre = priorité. */
  adapters?: VenueAdapter[];
  cache?: CandleCache;
  loadEtf?: typeof loadEtfFlows;
  /** Timeframes de tunnel à charger. Défaut : tunnels actifs de `defaultConfig()`. */
  tunnelTfs?: () => TunnelTF[];
  now?: () => number;
  /** Période de rafraîchissement REST (funding/OI/L-S/basis), ms. 0 = désactivé. Défaut 60 000. */
  pollMs?: number;
  /** Délai max d'attente des premiers ticks/carnets pendant `load` (ms). Défaut 2 500. */
  firstTickMs?: number;
  /** Intervalle mini entre deux émissions aux abonnés (ms, coalescence en fin de fenêtre). Défaut 100 ; 0 = synchrone. */
  emitIntervalMs?: number;
  /** Période de rafraîchissement du carnet profond REST (ms). 0 = désactivé. Défaut 8 000. */
  depthMs?: number;
}

export const CHART_CANDLES = 900;
export const TUNNEL_CANDLES = 720;
export const DAILY_CANDLES = 400;
const PAGE = 300;
const MAX_PAGES = 30;
const FEED_MAX = 50;
const LIQ_EVENTS_MAX = 5000;
const STALE_DEGRADED_MS = 30_000;
const STALE_DOWN_MS = 90_000;
/** Un échec REST ne dégrade la source que pendant cette fenêtre. */
const FAIL_WINDOW_MS = 5 * 60_000;
const WALL_KEEP_MS = 30 * 60_000;
/** Au-delà, le carnet profond est jugé périmé (échecs REST) et on retombe sur le flux WebSocket. */
const DEPTH_MAX_AGE_MS = 40_000;
/** Murs du carnet profond : au moins 1,8× la médiane des tranches (un carnet regroupé est plus plat), 4 par côté au plus. */
const DEEP_WALL_RATIO = 1.8;
const DEEP_WALL_MAX = 4;

// ---------- utilitaires purs (exportés pour les tests) ----------

const isAbort = (e: unknown, signal?: AbortSignal): boolean =>
  signal?.aborted === true || (e instanceof Error && e.name === 'AbortError');

const abortError = (): Error => {
  const e = new Error('aborted');
  e.name = 'AbortError';
  return e;
};

/** Fusionne deux séries de bougies (la seconde l'emporte à `t` égal) ; tout sauf la dernière est clôturé. */
export function mergeCandles(older: Candle[], newer: Candle[]): Candle[] {
  const m = new Map<number, Candle>();
  for (const c of older) m.set(c.t, c);
  for (const c of newer) m.set(c.t, c);
  const out = [...m.values()].sort((a, b) => a.t - b.t);
  return out.map((c, i) => (i < out.length - 1 && !c.closed ? { ...c, closed: true } : c));
}

/** Applique un prix à la bougie en formation (ou ouvre la suivante) sans modifier l'entrée. */
export function applyPrice(c: Candle[], price: number, t: number, ms: number): Candle[] {
  const last = c[c.length - 1];
  if (!last || t < last.t) return c;
  if (t < last.t + ms) {
    const out = c.slice();
    out[out.length - 1] = {
      ...last,
      h: Math.max(last.h, price),
      l: Math.min(last.l, price),
      c: price,
      closed: false,
    };
    return out;
  }
  const start = last.t + Math.floor((t - last.t) / ms) * ms;
  const out = c.slice();
  out[out.length - 1] = { ...last, closed: true };
  out.push({ t: start, o: price, h: price, l: price, c: price, v: 0, closed: false });
  return out;
}

interface Row {
  t: number;
  xs: number[];
}
const DAY_MS = 86_400_000;
const WEEK_ANCHOR = 4 * DAY_MS; // l'epoch est un jeudi : décale pour des semaines débutant le lundi 00:00 UTC

/**
 * Ramène une série L/S sur la grille de la barre `ms` (moyenne par case). Les bourses n'ont ni le même
 * horodatage (OKX 1D = 00:00 UTC+8) ni les mêmes périodes (1W absent de Binance/Bybit) : on rééchantillonne
 * donc la série journalière en hebdomadaire et on arrondit les horodatages journaliers à la même case.
 */
export function regridLS(pts: LSPoint[], ms: number): LSPoint[] {
  const weekly = ms >= 7 * DAY_MS;
  const cell = (t: number): number =>
    weekly ? Math.floor((t - WEEK_ANCHOR) / ms) * ms + WEEK_ANCHOR : Math.round(t / ms) * ms;
  const acc = new Map<number, { sum: number; n: number; venue: LSPoint['venue'] }>();
  for (const p of pts) {
    if (!Number.isFinite(p.ratio)) continue;
    const t = ms >= DAY_MS ? cell(p.t) : p.t;
    const a = acc.get(t) ?? { sum: 0, n: 0, venue: p.venue };
    a.sum += p.ratio;
    a.n++;
    acc.set(t, a);
  }
  return [...acc.entries()].sort((a, b) => a[0] - b[0]).map(([t, a]) => ({ t, ratio: a.sum / a.n, venue: a.venue }));
}

/**
 * Aligne plusieurs séries sur l'union de leurs horodatages avec report de la dernière valeur.
 * Les séries très courtes (< 3 points) sont ignorées de l'historique si une série longue existe
 * (évite un saut artificiel en fin de série).
 */
export function alignSeries(series: { t: number; x: number }[][], from: 'max' | 'min' = 'max'): Row[] {
  const nonEmpty = series.filter((s) => s.length > 0);
  const long = nonEmpty.filter((s) => s.length >= 3);
  const use = (long.length ? long : nonEmpty).map((s) => [...s].sort((a, b) => a.t - b.t));
  if (!use.length) return [];
  // 'max' : on démarre quand toutes les séries existent ; 'min' : on garde l'historique de la plus profonde
  // (les séries plus courtes rejoignent la moyenne quand elles commencent — cf. Binance/Bybit ~30 j).
  const start = (from === 'min' ? Math.min : Math.max)(...use.map((s) => s[0]!.t));
  const ts = [...new Set(use.flatMap((s) => s.map((p) => p.t)))]
    .filter((t) => t >= start)
    .sort((a, b) => a - b);
  const idx = use.map(() => 0);
  const val = use.map(() => NaN);
  const rows: Row[] = [];
  for (const t of ts) {
    use.forEach((s, k) => {
      while (idx[k]! < s.length && s[idx[k]!]!.t <= t) val[k] = s[idx[k]!++]!.x;
    });
    rows.push({ t, xs: val.filter((v) => !Number.isNaN(v)) });
  }
  // dernière valeur connue de chaque série (même si antérieure à `start`)
  return rows;
}

/** Détecte les murs d'un côté du carnet : niveau ≥ 3× la médiane des niveaux. */
export function detectWallLevels(levels: BookLevel[], ratio = 3, max = Infinity): BookLevel[] {
  if (levels.length < 5) return [];
  const sorted = levels.map((l) => l.usd).sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length / 2)]!;
  if (!(med > 0)) return [];
  const w = levels.filter((l) => l.usd >= ratio * med);
  return w.length <= max ? w : [...w].sort((a, b) => b.usd - a.usd).slice(0, max);
}

/** Suivi des murs : apparition (startT), disparition (endT), contact du prix (touched), score z. */
export class WallTracker {
  private walls = new Map<string, Wall>();

  /** `ratio`/`max` : seuil (× médiane) et nombre maximal de murs par côté ; défaut 3× la médiane, sans plafond. */
  update(
    venue: Venue,
    book: { asks: BookLevel[]; bids: BookLevel[] },
    now: number,
    ratio = 3,
    max = Infinity,
  ): void {
    for (const [side, levels] of [
      ['ask', book.asks],
      ['bid', book.bids],
    ] as const) {
      const found = new Map(detectWallLevels(levels, ratio, max).map((l) => [l.price, l.usd]));
      for (const [key, w] of this.walls) {
        if (w.venue === venue && w.side === side && w.endT === undefined && !found.has(w.price)) {
          this.walls.set(key, { ...w, endT: now });
        }
      }
      for (const [price, usd] of found) {
        const key = `${venue}|${side}|${price}`;
        const w = this.walls.get(key);
        if (w && w.endT === undefined) this.walls.set(key, { ...w, usd });
        else this.walls.set(key, { side, price, usd, startT: now, venue, touched: false, z: 0 });
      }
    }
    this.prune(now);
  }

  touch(last: number): void {
    for (const [k, w] of this.walls) {
      if (w.endT !== undefined || w.touched) continue;
      if ((w.side === 'ask' && last >= w.price) || (w.side === 'bid' && last <= w.price)) {
        this.walls.set(k, { ...w, touched: true });
      }
    }
  }

  private prune(now: number): void {
    for (const [k, w] of this.walls)
      if (w.endT !== undefined && now - w.endT > WALL_KEEP_MS) this.walls.delete(k);
  }

  list(): Wall[] {
    const all = [...this.walls.values()];
    const max = Math.max(0, ...all.filter((w) => w.endT === undefined).map((w) => w.usd));
    return all
      .map((w) => ({ ...w, z: max > 0 ? Math.min(1, w.usd / max) : 0 }))
      .sort((a, b) => b.usd - a.usd);
  }
}

/** Liquidations agrégées par bougie du timeframe, de la 1re observation jusqu'à `now` (min. 24 seaux). */
export function bucketLiquidations(
  events: Liquidation[],
  stepMs: number,
  now: number,
  minBuckets = 24,
): { t: number; long: number; short: number }[] {
  const end = Math.floor(now / stepMs) * stepMs;
  const first = events.length ? Math.min(...events.map((e) => e.t)) : now;
  const start = Math.min(Math.floor(first / stepMs) * stepMs, end - (minBuckets - 1) * stepMs);
  const out: { t: number; long: number; short: number }[] = [];
  for (let t = start; t <= end; t += stepMs) out.push({ t, long: 0, short: 0 });
  for (const e of events) {
    const b = out[Math.floor((Math.floor(e.t / stepMs) * stepMs - start) / stepMs)];
    if (b) b[e.side] += e.usd;
  }
  return out;
}

// ---------- hub ----------

interface Stat {
  ok: number;
  fail: number;
  latSum: number;
  lastOk?: number;
  lastFail?: number;
  lastTick?: number;
}

interface State {
  asset: Asset;
  tf: TF;
  ac: AbortController;
  ready: boolean;
  candles: Candle[];
  candlesByTf: Partial<Record<TunnelTF, Candle[]>>;
  daily: Candle[];
  funding: Map<Venue, FundingPoint[]>;
  oi: Map<Venue, OIPoint[]>;
  ls: Map<Venue, LSPoint[]>;
  basis: Map<Venue, BasisPoint[]>;
  tick: Map<Venue, Ticker>;
  book: Map<Venue, BookSnapshot>;
  liqEvents: Liquidation[];
  liqFeed: Liquidation[];
  walls: WallTracker;
  /** Carnet profond (REST) et sa bourse ; `deepVenue` non nul = les murs viennent du carnet profond. */
  deep: DeepBook | null;
  deepVenue: Venue | null;
  depthTimer?: ReturnType<typeof setInterval>;
  etf: { flows: number[]; updatedAt: number } | null;
  stats: Map<Venue, Stat>;
  unsubs: (() => void)[];
  timer?: ReturnType<typeof setInterval>;
}

function defaultAdapters(): VenueAdapter[] {
  const out: VenueAdapter[] = [];
  for (const f of [createOKXAdapter, createBinanceAdapter, createBybitAdapter]) {
    try {
      out.push(f());
    } catch {
      /* adaptateur indisponible : ignoré */
    }
  }
  return out;
}

/** Flux ETF quotidiens (séances ouvrées) -> sommes hebdomadaires de 5 séances, en partant de la plus récente. */
export function weeklyFlows(daily: number[]): number[] {
  const out: number[] = [];
  for (let end = daily.length; end > 0; end -= 5) {
    out.unshift(daily.slice(Math.max(0, end - 5), end).reduce((a, b) => a + b, 0));
  }
  return out;
}

export function createHub(deps: HubDeps = {}): Hub {
  const adapters = deps.adapters ?? defaultAdapters();
  const cache = deps.cache ?? openCandleCache();
  const etfLoader = deps.loadEtf ?? loadEtfFlows;
  const now = deps.now ?? Date.now;
  const pollMs = deps.pollMs ?? 60_000;
  const firstTickMs = deps.firstTickMs ?? 2_500;
  const emitIntervalMs = deps.emitIntervalMs ?? 100;
  const depthMs = deps.depthMs ?? 8_000;
  let lastEmit = 0;
  let pending: ReturnType<typeof setTimeout> | undefined;
  const tunnelTfs =
    deps.tunnelTfs ??
    (() =>
      defaultConfig()
        .tun.filter((t) => t.on)
        .map((t) => t.tf));

  const subs = new Set<(s: Snapshot) => void>();
  let st: State | null = null;
  let cur: Snapshot | null = null;
  let disposed = false;

  const withCap = (asset: Asset, cap: Capability): VenueAdapter[] =>
    adapters.filter((a) => a.capabilities.has(cap) && a.symbol(asset) !== null);
  const stat = (s: State, v: Venue): Stat => {
    let x = s.stats.get(v);
    if (!x) s.stats.set(v, (x = { ok: 0, fail: 0, latSum: 0 }));
    return x;
  };

  /** Exécute `fn` en notant succès/échec/latence ; renvoie `null` en cas d'échec (sauf annulation). */
  async function track<T>(s: State, a: VenueAdapter, fn: () => Promise<T>): Promise<T | null> {
    const t0 = now();
    try {
      const r = await fn();
      const x = stat(s, a.id);
      x.ok++;
      x.latSum += now() - t0;
      x.lastOk = now();
      return r;
    } catch (e) {
      if (isAbort(e, s.ac.signal)) throw e;
      const x = stat(s, a.id);
      x.fail++;
      x.lastFail = now();
      return null;
    }
  }

  async function fetchHistory(
    s: State,
    a: VenueAdapter,
    asset: Asset,
    bar: Bar,
    count: number,
  ): Promise<Candle[]> {
    const signal = s.ac.signal;
    const key = `${a.id}:${asset}:${bar}`;
    const ms = TF_MINUTES[bar] * 60000;
    let cached: Candle[] = [];
    try {
      cached = (await cache.get(key)) ?? [];
    } catch {
      cached = [];
    }
    const newest = await a.candles(asset, bar, { limit: PAGE, signal });
    if (!newest.length) return [];
    // une bougie encore en formation au moment de la mise en cache est périmée : on la redemande
    while (cached.length && !cached[cached.length - 1]!.closed) cached.pop();
    if (cached.length && newest[0]!.t > cached[cached.length - 1]!.t + ms) cached = []; // trou : cache inutilisable
    let merged = mergeCandles(cached, newest);
    for (let i = 0; i < MAX_PAGES && merged.length < count; i++) {
      const page = await a.candles(asset, bar, { before: merged[0]!.t, limit: PAGE, signal });
      if (!page.length) break;
      merged = mergeCandles(page, merged);
    }
    cache.put(key, merged).catch(() => undefined);
    return merged.slice(-count);
  }

  /** Bougies d'une barre : première bourse qui répond (bascule sur la suivante si elle tombe). */
  async function candleSeries(s: State, asset: Asset, bar: Bar, count: number): Promise<Candle[]> {
    for (const a of withCap(asset, 'candles')) {
      const r = await track(s, a, () => fetchHistory(s, a, asset, bar, count));
      if (r && r.length) return r;
    }
    return [];
  }

  async function perVenue<T>(
    s: State,
    asset: Asset,
    cap: Capability,
    fn: (a: VenueAdapter) => Promise<T> | undefined,
    into: Map<Venue, T>,
  ): Promise<void> {
    await Promise.all(
      withCap(asset, cap).map(async (a) => {
        const r = await track(s, a, async () => (await fn(a)) as T);
        if (r !== null && r !== undefined) into.set(a.id, r);
      }),
    );
  }

  async function loadSlow(s: State): Promise<void> {
    const { asset, tf } = s;
    const sig = s.ac.signal;
    const bar = tf as Bar;
    await Promise.all([
      perVenue(s, asset, 'funding', (a) => a.funding(asset, { signal: sig }), s.funding),
      perVenue(s, asset, 'openInterest', (a) => a.openInterest(asset, bar, { signal: sig }), s.oi),
      // 1W : aucune bourse ne l'expose (Binance [], Bybit erreur, OKX renvoie du 1D) → 1D rééchantillonné.
      perVenue(
        s,
        asset,
        'longShort',
        async (a) => {
          const src = bar === '1W' ? ('1D' as Bar) : bar;
          const pts = await a.longShortRatio?.(asset, src, { signal: sig });
          return pts && regridLS(pts, TF_MINUTES[tf] * 60_000);
        },
        s.ls,
      ),
      perVenue(s, asset, 'basis', (a) => a.basis?.(asset, { signal: sig }), s.basis),
    ]);
  }

  function primaryTick(s: State): Ticker | undefined {
    const t = now();
    for (const a of adapters) {
      const k = s.tick.get(a.id);
      if (k && t - k.t < STALE_DEGRADED_MS * 2) return k;
    }
    return undefined;
  }

  function sources(s: State): SourceStatus[] {
    const t = now();
    const out: SourceStatus[] = [];
    for (const a of adapters) {
      if (a.symbol(s.asset) === null) continue;
      const x = s.stats.get(a.id);
      if (!x && !s.tick.has(a.id)) continue;
      let state: SourceState = 'live';
      if (x && x.ok === 0 && x.fail > 0) state = 'down';
      else if (x?.lastFail !== undefined && t - x.lastFail < FAIL_WINDOW_MS) state = 'degraded';
      const lt = x?.lastTick;
      if (lt !== undefined) {
        const age = t - lt;
        if (age > STALE_DOWN_MS) state = 'down';
        else if (age > STALE_DEGRADED_MS && state === 'live') state = 'degraded';
      }
      const r: SourceStatus = { venue: a.id, state };
      if (x && x.ok > 0) r.latencyMs = Math.round(x.latSum / x.ok);
      const u = Math.max(x?.lastOk ?? 0, lt ?? 0);
      if (u) r.updatedAt = u;
      out.push(r);
    }
    if (s.etf || ETF_ASSETS.includes(s.asset)) {
      if (!s.etf) out.push({ venue: 'Farside', state: 'down' });
      else
        out.push({
          venue: 'Farside',
          state: t - s.etf.updatedAt > ETF_DEFAULT_MAX_AGE_MS ? 'degraded' : 'live',
          updatedAt: s.etf.updatedAt,
        });
    }
    return out;
  }

  function build(s: State): Snapshot {
    const t = now();
    const stepMs = TF_MINUTES[s.tf] * 60000;
    const tk = primaryTick(s);
    const lastClose = s.candles[s.candles.length - 1]?.c ?? 0;
    const last = tk?.last ?? lastClose;

    // OI agrégé (somme)
    const oiRows = alignSeries([...s.oi.values()].map((v) => v.map((p) => ({ t: p.t, x: p.oiUsd }))));
    const firstOi = s.oi.values().next().value?.[0]?.venue ?? adapters[0]?.id ?? 'OKX';
    const oi: OIPoint[] = oiRows.map((r) => ({
      t: r.t,
      oiUsd: r.xs.reduce((a, b) => a + b, 0),
      venue: firstOi,
    }));
    const oiTotal = oi.length ? oi[oi.length - 1]!.oiUsd : 0;

    // funding courant par bourse + historique moyen pondéré par OI
    const funding: FundingPoint[] = [];
    for (const pts of s.funding.values()) {
      const p = pts[pts.length - 1];
      if (p) funding.push(p);
    }
    const w = new Map<Venue, number>();
    for (const [v, pts] of s.oi) w.set(v, pts[pts.length - 1]?.oiUsd ?? 0);
    const bucket = Math.max(stepMs, 3600000);
    const buckets = new Map<number, Map<Venue, number>>();
    for (const [v, pts] of s.funding)
      for (const p of pts) {
        const b = Math.floor(p.t / bucket) * bucket;
        let m = buckets.get(b);
        if (!m) buckets.set(b, (m = new Map()));
        m.set(v, p.rate);
      }
    const fundingHist = [...buckets.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, m]) => {
        let num = 0,
          den = 0,
          sum = 0;
        for (const [v, r] of m) {
          const wt = w.get(v) ?? 0;
          num += r * wt;
          den += wt;
          sum += r;
        }
        return den > 0 ? num / den : sum / m.size;
      })
      .slice(-180);

    // L/S : moyenne des bourses
    const lsRows = alignSeries([...s.ls.values()].map((v) => v.map((p) => ({ t: p.t, x: p.ratio }))), 'min');
    const lsVenue = s.ls.values().next().value?.[0]?.venue ?? 'OKX';
    const ls: LSPoint[] = lsRows.map((r) => ({
      t: r.t,
      ratio: r.xs.reduce((a, b) => a + b, 0) / r.xs.length,
      venue: lsVenue,
    }));

    // basis moyen + écart entre bourses (si ≥ 2 bourses)
    const bRows = alignSeries([...s.basis.values()].map((v) => v.map((p) => ({ t: p.t, x: p.basis }))));
    const basis = bRows.map((r) => r.xs.reduce((a, b) => a + b, 0) / r.xs.length);
    const basisSpread = s.basis.size >= 2 ? bRows.map((r) => Math.max(...r.xs) - Math.min(...r.xs)) : [];

    // carnet agrégé
    const asks: BookLevel[] = [];
    const bids: BookLevel[] = [];
    for (const b of s.book.values()) {
      asks.push(...b.asks);
      bids.push(...b.bids);
    }
    asks.sort((a, b) => a.price - b.price);
    bids.sort((a, b) => b.price - a.price);

    const c24 = t - 86400000;
    let open24 = tk?.open24h;
    if (open24 === undefined) {
      const k = [...s.candles].reverse().find((c) => c.t <= c24);
      open24 = k ? k.c : last;
    }

    return {
      asset: s.asset,
      tf: s.tf,
      now: t,
      candles: s.candles,
      candlesByTf: s.candlesByTf,
      daily: s.daily,
      last,
      open24,
      funding,
      fundingHist,
      oi,
      ls,
      basis,
      basisSpread,
      liqBuckets: bucketLiquidations(s.liqEvents, stepMs, t),
      liqFeed: s.liqFeed,
      book: { asks: asks.slice(0, 100), bids: bids.slice(0, 100) },
      depth: s.deep && t - s.deep.t < DEPTH_MAX_AGE_MS ? s.deep : null,
      walls: s.walls.list(),
      etf: s.etf ? (s.tf === '1W' ? weeklyFlows(s.etf.flows) : s.etf.flows) : null,
      oiTotal,
      sources: sources(s),
    };
  }

  function emitNow(s: State): void {
    pending = undefined;
    if (disposed || st !== s || !s.ready) return;
    lastEmit = Date.now();
    cur = build(s);
    for (const cb of [...subs]) cb(cur);
  }
  function emit(s: State): void {
    if (disposed || st !== s || !s.ready) return;
    const wait = emitIntervalMs - (Date.now() - lastEmit);
    if (wait <= 0) emitNow(s);
    else pending ??= setTimeout(() => emitNow(s), wait);
  }

  function onTick(s: State, k: Ticker): void {
    stat(s, k.venue).lastTick = now();
    s.tick.set(k.venue, k);
    if (!s.ready) return;
    const p = primaryTick(s);
    if (p && p.venue === k.venue) {
      s.candles = applyPrice(s.candles, k.last, k.t, TF_MINUTES[s.tf] * 60000);
      for (const tf of Object.keys(s.candlesByTf) as TunnelTF[]) {
        s.candlesByTf[tf] = applyPrice(s.candlesByTf[tf]!, k.last, k.t, TF_MINUTES[tf] * 60000);
      }
      s.candlesByTf = { ...s.candlesByTf };
      s.daily = applyPrice(s.daily, k.last, k.t, 86400000);
      s.walls.touch(k.last);
    }
    emit(s);
  }

  function startStreams(s: State, onFirst: () => void): void {
    const { asset } = s;
    const seenT = new Set<Venue>();
    const seenB = new Set<Venue>();
    const need = () => {
      const tv = withCap(asset, 'ticker').length;
      const bv = withCap(asset, 'book').length;
      if (seenT.size >= tv && seenB.size >= bv) onFirst();
    };
    if (!withCap(asset, 'ticker').length && !withCap(asset, 'book').length) onFirst();
    for (const a of withCap(asset, 'ticker')) {
      s.unsubs.push(
        a.ticker$(asset).subscribe((k) => {
          seenT.add(a.id);
          onTick(s, { ...k, venue: a.id });
          need();
        }),
      );
    }
    for (const a of withCap(asset, 'book')) {
      s.unsubs.push(
        a.book$(asset).subscribe((b) => {
          s.book.set(a.id, { ...b, venue: a.id });
          if (!s.deepVenue) s.walls.update(a.id, b, now());
          seenB.add(a.id);
          emit(s);
          need();
        }),
      );
    }
    for (const a of withCap(asset, 'liquidations')) {
      s.unsubs.push(
        a.liquidations$(asset).subscribe((l) => {
          s.liqEvents.push({ ...l, venue: a.id });
          if (s.liqEvents.length > LIQ_EVENTS_MAX) s.liqEvents.splice(0, s.liqEvents.length - LIQ_EVENTS_MAX);
          s.liqFeed = [...s.liqFeed, { ...l, venue: a.id }].slice(-FEED_MAX);
          emit(s);
        }),
      );
    }
  }

  /** Une seule bourse fournit le carnet profond (1 appel REST par période) ; en pause quand l'onglet est caché. */
  async function pollDepth(s: State): Promise<void> {
    if (!s.deepVenue) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const a = adapters.find((x) => x.id === s.deepVenue);
    if (!a?.depth) return;
    try {
      const b = await a.depth(s.asset, { signal: s.ac.signal });
      if (st !== s || s.ac.signal.aborted) return;
      s.deep = { asks: b.asks, bids: b.bids, t: now() };
      const bk = bucketBook(s.deep, s.tf, WALL_BUCKETS);
      if (bk) s.walls.update(a.id, { asks: bk.asks, bids: bk.bids }, now(), DEEP_WALL_RATIO, DEEP_WALL_MAX);
      emit(s);
    } catch {
      /* échec REST : on garde le dernier carnet profond jusqu'à DEPTH_MAX_AGE_MS, puis repli sur le WebSocket */
    }
  }

  function teardown(): void {
    if (!st) return;
    st.ac.abort();
    if (st.timer) clearInterval(st.timer);
    if (st.depthTimer) clearInterval(st.depthTimer);
    clearTimeout(pending);
    pending = undefined;
    for (const u of st.unsubs) {
      try {
        u();
      } catch {
        /* ignore */
      }
    }
    st.unsubs = [];
    st = null;
  }

  return {
    async load(asset, tf, signal) {
      if (disposed) throw new Error('hub: disposé');
      teardown();
      const s: State = {
        asset,
        tf,
        ac: new AbortController(),
        ready: false,
        candles: [],
        candlesByTf: {},
        daily: [],
        funding: new Map(),
        oi: new Map(),
        ls: new Map(),
        basis: new Map(),
        tick: new Map(),
        book: new Map(),
        liqEvents: [],
        liqFeed: [],
        walls: new WallTracker(),
        deep: null,
        deepVenue: null,
        etf: null,
        stats: new Map(),
        unsubs: [],
      };
      s.deepVenue = depthMs > 0 ? (adapters.find((x) => x.depth && x.symbol(asset) !== null)?.id ?? null) : null;
      st = s;
      cur = null;
      const onAbort = () => s.ac.abort();
      if (signal) {
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
      }
      try {
        // besoins en bougies par barre (le plus grand l'emporte)
        const need = new Map<Bar, number>([[tf as Bar, CHART_CANDLES]]);
        const bump = (b: Bar, n: number) => need.set(b, Math.max(need.get(b) ?? 0, n));
        const tunnels = [...new Set(tunnelTfs())];
        for (const t of tunnels) bump(t as Bar, TUNNEL_CANDLES);
        bump('1D', DAILY_CANDLES);

        let resolveFirst!: () => void;
        const first = new Promise<void>((r) => (resolveFirst = r));
        startStreams(s, resolveFirst);
        let firstTimer: ReturnType<typeof setTimeout> | undefined;
        const firstOrTimeout = Promise.race([
          first,
          new Promise<void>((r) => (firstTimer = setTimeout(r, firstTickMs))),
        ]).finally(() => clearTimeout(firstTimer));

        const bars = [...need.entries()];
        const etfP = ETF_ASSETS.includes(asset)
          ? etfLoader(asset, s.ac.signal).catch((e: unknown) => {
              if (isAbort(e, s.ac.signal)) throw e;
              return null;
            })
          : Promise.resolve(null);
        const [series, etf] = await Promise.all([
          Promise.all(bars.map(([b, n]) => candleSeries(s, asset, b, n))),
          etfP,
          loadSlow(s),
          pollDepth(s),
          firstOrTimeout,
        ]);
        if (s.ac.signal.aborted) throw abortError();

        const byBar = new Map<Bar, Candle[]>(bars.map(([b], i) => [b, series[i]!]));
        s.candles = byBar.get(tf as Bar)!.slice(-CHART_CANDLES);
        for (const t of tunnels) {
          const c = byBar.get(t as Bar);
          if (c && c.length) s.candlesByTf[t] = c.slice(-TUNNEL_CANDLES);
        }
        s.daily = (byBar.get('1D') ?? []).slice(-DAILY_CANDLES);
        s.etf = etf;
        if (!s.candles.length) throw new Error(`hub: aucune bougie disponible pour ${asset} ${tf}`);
        const tk = primaryTick(s);
        if (tk) s.walls.touch(tk.last);
        s.ready = true;
        cur = build(s);
        if (s.deepVenue) s.depthTimer = setInterval(() => void pollDepth(s), depthMs);
        if (pollMs > 0) {
          s.timer = setInterval(() => {
            loadSlow(s).then(
              () => emit(s),
              () => undefined,
            );
          }, pollMs);
        }
        return cur;
      } catch (e) {
        const aborted = isAbort(e, s.ac.signal) || signal?.aborted === true;
        if (st === s) teardown();
        if (aborted) throw abortError();
        throw e;
      } finally {
        signal?.removeEventListener('abort', onAbort);
      }
    },
    subscribe(cb) {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    dispose() {
      disposed = true;
      teardown();
      subs.clear();
      cur = null;
    },
  };
}
