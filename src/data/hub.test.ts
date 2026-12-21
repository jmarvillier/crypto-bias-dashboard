import { describe, expect, it, vi } from 'vitest';
import type { Bar, Capability, Stream, VenueAdapter } from '@/data/adapters/types';
import type { Candle, Liquidation, Venue } from '@/core/types';
import { TF_MINUTES } from '@/core/types';
import type { CandleCache } from '@/data/cache/idb';
import {
  WallTracker,
  alignSeries,
  applyPrice,
  bucketLiquidations,
  createHub,
  detectWallLevels,
  mergeCandles,
  regridLS,
} from './hub';

const NOW = Date.UTC(2026, 11, 18, 12, 0, 30);

function mkCandles(bar: Bar, n: number, before?: number): Candle[] {
  const ms = TF_MINUTES[bar] * 60000;
  const end = before !== undefined ? before - ms : Math.floor(NOW / ms) * ms;
  return Array.from({ length: n }, (_, i) => {
    const t = end - (n - 1 - i) * ms;
    return { t, o: 100, h: 101, l: 99, c: 100 + (i % 3), v: 10, closed: before !== undefined || i < n - 1 };
  });
}

function mkStream<T>() {
  const cbs = new Set<(v: T) => void>();
  const s: Stream<T> = {
    subscribe(cb) {
      cbs.add(cb);
      return () => cbs.delete(cb);
    },
  };
  return { s, push: (v: T) => cbs.forEach((c) => c(v)), count: () => cbs.size };
}

function mkAdapter(id: Venue, over: Partial<VenueAdapter> & { fail?: boolean } = {}) {
  const tick = mkStream<{ last: number; open24h: number; t: number; venue: Venue }>();
  const book = mkStream<{
    asks: { price: number; usd: number }[];
    bids: { price: number; usd: number }[];
    t: number;
    venue: Venue;
  }>();
  const liq = mkStream<Liquidation>();
  const caps = new Set<Capability>([
    'candles',
    'ticker',
    'book',
    'liquidations',
    'funding',
    'openInterest',
    'longShort',
    'basis',
  ]);
  const candles = vi.fn(async (_a: string, bar: Bar, o?: { before?: number; limit?: number }) => {
    if (over.fail) throw new Error('down');
    return mkCandles(bar, o?.limit ?? 300, o?.before);
  });
  const a: VenueAdapter = {
    id,
    symbol: () => 'SYM',
    capabilities: caps,
    candles,
    ticker$: () => tick.s,
    book$: () => book.s,
    trades$: () => mkStream<never>().s,
    liquidations$: () => liq.s,
    funding: async () => {
      if (over.fail) throw new Error('down');
      return [{ t: NOW - 3600000, rate: id === 'OKX' ? 0.0001 : 0.0003, venue: id }];
    },
    openInterest: async () => {
      if (over.fail) throw new Error('down');
      return Array.from({ length: 5 }, (_, i) => ({
        t: NOW - (5 - i) * 3600000,
        oiUsd: id === 'OKX' ? 1e9 : 3e9,
        venue: id,
      }));
    },
    longShortRatio: async () => {
      if (over.fail) throw new Error('down');
      return [
        { t: NOW - 7200000, ratio: 1, venue: id },
        { t: NOW - 3600000, ratio: 2, venue: id },
        { t: NOW, ratio: 3, venue: id },
      ];
    },
    basis: async () => {
      if (over.fail) throw new Error('down');
      return [
        { t: NOW - 2 * 3600000, basis: 0.001, venue: id },
        { t: NOW - 3600000, basis: id === 'OKX' ? 0.001 : 0.003, venue: id },
        { t: NOW, basis: id === 'OKX' ? 0.001 : 0.003, venue: id },
      ];
    },
    ...over,
  };
  delete (a as { fail?: boolean }).fail;
  return { a, tick, book, liq, candles };
}

const memCache = (): CandleCache => {
  const m = new Map<string, Candle[]>();
  return { get: async (k) => m.get(k), put: async (k, c) => void m.set(k, c) };
};

const opts = {
  cache: memCache(),
  now: () => NOW,
  pollMs: 0,
  emitIntervalMs: 0,
  firstTickMs: 20,
  tunnelTfs: () => ['15m' as const],
  loadEtf: async () => ({ flows: [1, 2], updatedAt: NOW }),
};

describe('utilitaires', () => {
  it('mergeCandles : fusion, tri, clôture des anciennes', () => {
    const a = [{ t: 1, o: 1, h: 1, l: 1, c: 1, v: 1, closed: false }];
    const b = [
      { t: 1, o: 1, h: 1, l: 1, c: 2, v: 1, closed: true },
      { t: 2, o: 1, h: 1, l: 1, c: 3, v: 1, closed: false },
    ];
    const m = mergeCandles(a, b);
    expect(m.map((c) => c.c)).toEqual([2, 3]);
    expect(m[0]!.closed).toBe(true);
    expect(m[1]!.closed).toBe(false);
  });
  it('applyPrice : met à jour la bougie en formation puis en ouvre une', () => {
    const c: Candle[] = [{ t: 0, o: 10, h: 11, l: 9, c: 10, v: 1, closed: false }];
    const u = applyPrice(c, 12, 30, 60);
    expect(u[0]).toMatchObject({ h: 12, c: 12 });
    expect(c[0]!.c).toBe(10);
    const n = applyPrice(u, 8, 125, 60);
    expect(n).toHaveLength(2);
    expect(n[0]!.closed).toBe(true);
    expect(n[1]).toMatchObject({ t: 120, o: 8, c: 8, closed: false });
    expect(applyPrice(u, 1, -5, 60)).toBe(u);
  });
  it('alignSeries : report de valeur et ignore les séries très courtes', () => {
    const long = [1, 2, 3, 4].map((t) => ({ t, x: t }));
    const rows = alignSeries([long, [{ t: 4, x: 100 }]]);
    expect(rows.map((r) => r.xs)).toEqual([[1], [2], [3], [4]]);
    expect(alignSeries([])).toEqual([]);
    const two = alignSeries([
      [
        { t: 1, x: 1 },
        { t: 3, x: 3 },
      ],
      [{ t: 2, x: 5 }],
    ]);
    expect(two.map((r) => r.xs)).toEqual([
      [1, 5],
      [3, 5],
    ]);
  });
  it('alignSeries from=min : garde l’historique de la série la plus profonde', () => {
    const deep = [1, 2, 3, 4].map((t) => ({ t, x: 10 }));
    const short = [3, 4, 5].map((t) => ({ t, x: 20 }));
    expect(alignSeries([deep, short], 'min').map((r) => r.xs)).toEqual([[10], [10], [10, 20], [10, 20], [10, 20]]);
    expect(alignSeries([deep, short]).map((r) => r.t)).toEqual([3, 4, 5]);
  });
  it('regridLS : 1W = moyenne de 1D par semaine (lundi UTC) ; 1D arrondi à la grille UTC', () => {
    const D = 86400000;
    const mon = Date.UTC(2026, 11, 14); // lundi
    const days = Array.from({ length: 14 }, (_, i) => ({ t: mon + i * D, ratio: i < 7 ? 1 : 3, venue: 'OKX' as const }));
    const w = regridLS(days, 7 * D);
    expect(w).toEqual([
      { t: mon, ratio: 1, venue: 'OKX' },
      { t: mon + 7 * D, ratio: 3, venue: 'OKX' },
    ]);
    // OKX 1D est horodaté 16:00 UTC la veille : arrondi sur le 00:00 UTC suivant (comme Binance/Bybit)
    const okx = regridLS([{ t: mon - 8 * 3600000, ratio: 2, venue: 'OKX' }], D);
    expect(okx[0]!.t).toBe(mon);
  });
  it('detectWallLevels : niveau ≥ 3× médiane', () => {
    const lv = [1, 1, 1, 1, 10].map((usd, i) => ({ price: 100 + i, usd }));
    expect(detectWallLevels(lv).map((l) => l.price)).toEqual([104]);
    expect(detectWallLevels(lv.slice(0, 3))).toEqual([]);
  });
  it('WallTracker : apparition, contact, disparition', () => {
    const w = new WallTracker();
    const asks = [1, 1, 1, 1, 10].map((usd, i) => ({ price: 100 + i, usd }));
    w.update('OKX', { asks, bids: [] }, 1000);
    expect(w.list()).toHaveLength(1);
    expect(w.list()[0]).toMatchObject({ side: 'ask', startT: 1000, touched: false, z: 1 });
    w.touch(104.5);
    expect(w.list()[0]!.touched).toBe(true);
    w.update('OKX', { asks: asks.map((l) => ({ ...l, usd: 1 })), bids: [] }, 2000);
    expect(w.list()[0]!.endT).toBe(2000);
  });
  it('bucketLiquidations : somme par seau, au moins 24 seaux', () => {
    const step = 3600000;
    const ev: Liquidation[] = [
      { t: NOW - 100, side: 'long', usd: 5, price: 1, venue: 'OKX' },
      { t: NOW - 200, side: 'long', usd: 7, price: 1, venue: 'Bybit' },
      { t: NOW - 100, side: 'short', usd: 1, price: 1, venue: 'OKX' },
    ];
    const b = bucketLiquidations(ev, step, NOW);
    expect(b.length).toBeGreaterThanOrEqual(24);
    expect(b[b.length - 1]).toMatchObject({ long: 12, short: 1 });
  });
});

describe('detectWallLevels (seuil et plafond)', () => {
  const lv = [1, 1, 1, 1, 2, 2.5, 3].map((u, i) => ({ price: 100 + i, usd: u }));
  it('seuil relatif à la médiane', () => {
    expect(detectWallLevels(lv).length).toBe(1); // ≥ 3 × 1
    expect(detectWallLevels(lv, 1.8).length).toBe(3);
  });
  it('plafonne au plus gros', () => {
    expect(detectWallLevels(lv, 1.8, 2).map((l) => l.usd)).toEqual([3, 2.5]);
  });
});

describe('carnet profond', () => {
  const deep = () => ({
    asks: Array.from({ length: 400 }, (_, i) => ({ price: 100.005 + i * 0.01, usd: i === 10 ? 9e6 : 1e5 })),
    bids: Array.from({ length: 400 }, (_, i) => ({ price: 99.995 - i * 0.01, usd: 1e5 })),
    t: NOW,
    venue: 'Binance' as const,
  });
  it('interroge le REST profond, expose depth et dérive les murs des tranches', async () => {
    const depth = vi.fn(async () => deep());
    const bn = mkAdapter('Binance', { depth });
    const hub = createHub({ ...opts, depthMs: 0, adapters: [bn.a] });
    // depthMs = 0 : désactivé
    const s0 = await hub.load('BTC', '1h');
    expect(depth).not.toHaveBeenCalled();
    expect(s0.depth ?? null).toBeNull();
    hub.dispose();
  });
  it('avec depthMs > 0 : un appel au chargement, depth présent, murs depuis les tranches', async () => {
    const depth = vi.fn(async () => deep());
    const bn = mkAdapter('Binance', { depth });
    const hub = createHub({ ...opts, depthMs: 60_000, adapters: [bn.a] });
    const s = await hub.load('BTC', '1h');
    expect(depth).toHaveBeenCalledTimes(1);
    expect(s.depth?.asks.length).toBe(400);
    expect(s.walls.some((w) => w.side === 'ask' && w.venue === 'Binance')).toBe(true);
    hub.dispose();
  });
  it("une panne REST n'empêche pas le chargement", async () => {
    const bn = mkAdapter('Binance', { depth: async () => { throw new Error('429'); } });
    const hub = createHub({ ...opts, depthMs: 60_000, adapters: [bn.a] });
    const s = await hub.load('BTC', '1h');
    expect(s.depth ?? null).toBeNull();
    hub.dispose();
  });
});

describe('createHub', () => {
  it('charge, agrège (funding pondéré OI, OI sommé) et expose les sources', async () => {
    const okx = mkAdapter('OKX');
    const bn = mkAdapter('Binance');
    const hub = createHub({ ...opts, adapters: [okx.a, bn.a] });
    const p = hub.load('BTC', '1h');
    setTimeout(() => {
      okx.tick.push({ last: 105, open24h: 100, t: NOW, venue: 'OKX' });
    }, 0);
    const s = await p;
    expect(s.candles.length).toBe(900);
    expect(s.candlesByTf['15m']!.length).toBe(720);
    expect(s.daily.length).toBe(400);
    expect(s.oi[s.oi.length - 1]!.oiUsd).toBe(4e9);
    expect(s.oiTotal).toBe(4e9);
    expect(s.funding.map((f) => f.venue).sort()).toEqual(['Binance', 'OKX']);
    expect(s.fundingHist[s.fundingHist.length - 1]).toBeCloseTo((0.0001 * 1e9 + 0.0003 * 3e9) / 4e9, 10);
    expect(s.ls[s.ls.length - 1]!.ratio).toBe(3);
    expect(s.basis[s.basis.length - 1]).toBeCloseTo(0.002, 10);
    expect(s.basisSpread[s.basisSpread.length - 1]).toBeCloseTo(0.002, 10);
    expect(s.etf).toEqual([1, 2]);
    expect(s.last).toBe(105);
    expect(s.open24).toBe(100);
    expect(s.sources.find((x) => x.venue === 'OKX')!.state).toBe('live');
    expect(s.sources.find((x) => x.venue === 'Farside')!.state).toBe('live');
    hub.dispose();
  });

  it('ETF : null pour SOL, source Farside absente', async () => {
    const okx = mkAdapter('OKX');
    const loadEtf = vi.fn(async () => null);
    const hub = createHub({ ...opts, loadEtf, adapters: [okx.a] });
    const s = await hub.load('SOL', '1h');
    expect(s.etf).toBeNull();
    expect(s.sources.some((x) => x.venue === 'Farside')).toBe(false);
    hub.dispose();
  });

  it('bascule de source : candles OKX en échec -> Binance, OKX marqué down', async () => {
    const okx = mkAdapter('OKX', { fail: true });
    const bn = mkAdapter('Binance');
    const hub = createHub({ ...opts, adapters: [okx.a, bn.a] });
    const s = await hub.load('BTC', '1h');
    expect(s.candles).toHaveLength(900);
    expect(bn.candles).toHaveBeenCalled();
    expect(s.sources.find((x) => x.venue === 'OKX')!.state).toBe('down');
    expect(s.sources.find((x) => x.venue === 'Binance')!.state).toBe('live');
    expect(s.funding.map((f) => f.venue)).toEqual(['Binance']);
    hub.dispose();
  });

  it('rejette si aucune bougie disponible', async () => {
    const hub = createHub({ ...opts, adapters: [mkAdapter('OKX', { fail: true }).a] });
    await expect(hub.load('BTC', '1h')).rejects.toThrow(/aucune bougie/);
    hub.dispose();
  });

  it('ignore un adaptateur qui ne liste pas l’actif', async () => {
    const okx = mkAdapter('OKX');
    const bn = mkAdapter('Binance', { symbol: () => null });
    const hub = createHub({ ...opts, adapters: [okx.a, bn.a] });
    const s = await hub.load('HYPE', '1h');
    expect(s.sources.map((x) => x.venue)).not.toContain('Binance');
    hub.dispose();
  });

  it('sans aucun adaptateur : load rejette', async () => {
    const hub = createHub({ ...opts, adapters: [] });
    await expect(hub.load('BTC', '1h')).rejects.toThrow();
    hub.dispose();
  });

  it('annulation par AbortSignal et par chargement suivant', async () => {
    const okx = mkAdapter('OKX');
    let release!: () => void;
    const gate = { promise: new Promise<void>((r) => (release = r)), resolve: () => release() };
    okx.candles.mockImplementation(async (_a, bar, o) => {
      await gate.promise;
      return mkCandles(bar, o?.limit ?? 300, o?.before);
    });
    const hub = createHub({ ...opts, adapters: [okx.a] });
    const ac = new AbortController();
    const p = hub.load('BTC', '1h', ac.signal);
    ac.abort();
    gate.resolve();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(okx.tick.count()).toBe(0);
    hub.dispose();
  });

  it('un nouveau load annule le précédent et coupe ses flux', async () => {
    const okx = mkAdapter('OKX');
    const hub = createHub({ ...opts, adapters: [okx.a] });
    await hub.load('BTC', '1h');
    expect(okx.tick.count()).toBe(1);
    await hub.load('ETH', '4h');
    expect(okx.tick.count()).toBe(1);
    hub.dispose();
    expect(okx.tick.count()).toBe(0);
    expect(okx.book.count()).toBe(0);
    expect(okx.liq.count()).toBe(0);
  });

  it('temps réel : bougie en formation, liquidations, murs', async () => {
    const okx = mkAdapter('OKX');
    const hub = createHub({ ...opts, adapters: [okx.a] });
    const got: ReturnType<typeof Object>[] = [];
    await hub.load('BTC', '1h');
    hub.subscribe((s) => got.push(s));
    okx.tick.push({ last: 150, open24h: 100, t: NOW, venue: 'OKX' });
    let s = got[got.length - 1] as Awaited<ReturnType<typeof hub.load>>;
    expect(s.last).toBe(150);
    expect(s.candles[s.candles.length - 1]!.c).toBe(150);
    expect(s.candles[s.candles.length - 1]!.h).toBe(150);
    expect(s.candlesByTf['15m']![s.candlesByTf['15m']!.length - 1]!.c).toBe(150);
    okx.liq.push({ t: NOW, side: 'long', usd: 42, price: 150, venue: 'OKX' });
    s = got[got.length - 1] as typeof s;
    expect(s.liqFeed).toHaveLength(1);
    expect(s.liqBuckets[s.liqBuckets.length - 1]!.long).toBe(42);
    const asks = [1, 1, 1, 1, 10].map((usd, i) => ({ price: 151 + i, usd }));
    okx.book.push({ asks, bids: [], t: NOW, venue: 'OKX' });
    s = got[got.length - 1] as typeof s;
    expect(s.walls).toHaveLength(1);
    expect(s.book.asks[0]!.price).toBe(151);
    // clôture : tick dans la bougie suivante
    okx.tick.push({ last: 160, open24h: 100, t: NOW + 3600000, venue: 'OKX' });
    s = got[got.length - 1] as typeof s;
    expect(s.candles).toHaveLength(901);
    expect(s.candles[899]!.closed).toBe(true);
    hub.dispose();
  });

  it('fraîcheur : flux silencieux -> degraded puis down', async () => {
    let t = NOW;
    const okx = mkAdapter('OKX');
    const hub = createHub({ ...opts, now: () => t, adapters: [okx.a] });
    const got: Awaited<ReturnType<typeof hub.load>>[] = [];
    hub.subscribe((s) => got.push(s));
    const p = hub.load('BTC', '1h');
    setTimeout(() => okx.tick.push({ last: 100, open24h: 100, t, venue: 'OKX' }), 0);
    await p;
    t += 40_000;
    okx.liq.push({ t, side: 'short', usd: 1, price: 1, venue: 'OKX' });
    expect(got[got.length - 1]!.sources[0]!.state).toBe('degraded');
    t += 100_000;
    okx.liq.push({ t, side: 'short', usd: 1, price: 1, venue: 'OKX' });
    expect(got[got.length - 1]!.sources[0]!.state).toBe('down');
    hub.dispose();
  });

  it('cache : relit le cache et ne redemande que le delta', async () => {
    const okx = mkAdapter('OKX');
    const cache = memCache();
    const hub = createHub({ ...opts, cache, adapters: [okx.a], tunnelTfs: () => [] });
    await hub.load('BTC', '1h');
    const first = okx.candles.mock.calls.length;
    await hub.load('BTC', '1h');
    const second = okx.candles.mock.calls.length - first;
    expect(first).toBeGreaterThan(second);
    hub.dispose();
  });

  it('rafraîchissement périodique REST', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const okx = mkAdapter('OKX');
    const fund = vi.spyOn(okx.a, 'funding');
    const hub = createHub({ ...opts, pollMs: 1000, adapters: [okx.a] });
    await hub.load('BTC', '1h');
    const n = fund.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1100);
    expect(fund.mock.calls.length).toBe(n + 1);
    hub.dispose();
    vi.useRealTimers();
  });
});

describe('weeklyFlows', () => {
  it('somme par blocs de 5 séances depuis la plus récente', async () => {
    const { weeklyFlows } = await import('./hub');
    expect(weeklyFlows([1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3])).toEqual([2, 7, 12]);
    expect(weeklyFlows([])).toEqual([]);
  });
});
