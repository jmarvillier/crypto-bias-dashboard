import { describe, expect, it } from 'vitest';
import { defaultConfig } from '@/config/defaults';
import { thresholds } from '@/config/thresholds';
import type { Candle, CardId, ScoreResult, TF, Tunnel } from '@/core/types';
import type { Snapshot } from '@/store/types';
import { computeBias, verdictOf } from './bias';
import { type ScoreDeps, createAlertTracker, scoreAll } from './index';

const cfg = defaultConfig();
const N = 60;

function candles(close = 100, n = N): Candle[] {
  return Array.from({ length: n }, (_, i) => ({
    t: i * 6e4,
    o: close,
    h: close + 1,
    l: close - 1,
    c: close,
    v: 1,
    closed: true,
  }));
}

interface Over {
  mid?: number;
  atr?: number;
  hist?: number;
  wt?: number;
  tunnels?: (Tunnel | null)[];
}
function deps(o: Over = {}): Partial<ScoreDeps> {
  return {
    ema: (a) => a.map(() => o.mid ?? 100),
    atr: (c) => c.map(() => o.atr ?? 1),
    macd: (a) => ({ macd: a.map(() => 0), signal: a.map(() => 0), hist: a.map(() => o.hist ?? 1) }),
    waveTrend: (a) => ({ wt1: a.map(() => o.wt ?? 0), wt2: a.map(() => 0) }),
    buildTunnels: () => o.tunnels ?? [],
  };
}
function snap(p: Partial<Snapshot> = {}): Snapshot {
  return {
    asset: 'BTC',
    tf: '1h',
    now: 1_000_000,
    candles: candles(),
    candlesByTf: {},
    daily: [],
    last: 100,
    open24: 100,
    funding: [{ t: 0, rate: 0, venue: 'OKX' }],
    fundingHist: [],
    oi: Array.from({ length: 30 }, (_, i) => ({ t: i, oiUsd: 1e9, venue: 'OKX' as const })),
    ls: [{ t: 0, ratio: 1, venue: 'OKX' }],
    basis: [0.0004],
    basisSpread: [],
    liqBuckets: Array.from({ length: 72 }, (_, i) => ({ t: i, long: 1e6, short: 1e6 })),
    liqFeed: [],
    book: { asks: [{ price: 101, usd: 1e6 }], bids: [{ price: 99, usd: 1e6 }] },
    walls: [],
    etf: [0, 0, 0, 0, 0],
    oiTotal: 1e10,
    sources: [],
    ...p,
  };
}
const run = (p: Partial<Snapshot> = {}, o: Over = {}, tf: TF = '1h') => scoreAll(snap(p), tf, cfg, deps(o));
const s = (r: ReturnType<typeof run>, k: CardId): number => r.scores[k].s as number;
const tun = (lo: number, hi: number): Tunnel => ({
  tf: '1h',
  lo: Array(N).fill(lo),
  mid: Array(N).fill((lo + hi) / 2),
  hi: Array(N).fill(hi),
  ready: true,
});
const fund = (pct: number): Partial<Snapshot> => ({ funding: [{ t: 0, rate: pct / 100, venue: 'OKX' }] });

describe('prix', () => {
  it('tunnel + MTF + MACD, borné ±5', () => {
    const r = run(
      { candles: candles(110) },
      { mid: 100, atr: 1, hist: 1, tunnels: [tun(90, 95), tun(80, 90), null] },
    );
    expect(s(r, 'price')).toBe(5); // 3 + 1 + 1
    const d = run({ candles: candles(90) }, { mid: 100, atr: 1, hist: -1, tunnels: [tun(110, 120)] });
    expect(s(d, 'price')).toBe(-5);
  });
  it('z/3 borné, composantes', () => {
    const r = run(
      { candles: candles(101.5) },
      { mid: 100, atr: 1, hist: -1, tunnels: [{ ...tun(0, 1), ready: false }] },
    );
    expect(s(r, 'price')).toBeCloseTo(1.5 - 1); // z=1.5 → 1.5 ; MTF 0 ; MACD −1
    expect(r.scores.price.inputs.mtf).toBe(0);
  });
  it('ATR nul et hist=0', () => {
    expect(s(run({}, { atr: 0, hist: 0 }), 'price')).toBe(1);
  });
  it('sans bougies : n/a', () => {
    expect(run({ candles: [] }).scores.price.s).toBeNull();
  });
  it('alignement MTF égal et hors bornes', () => {
    const r = run(
      { candles: candles(100) },
      { mid: 100, tunnels: [tun(90, 95), tun(105, 110), { ...tun(0, 0), hi: [], lo: [] }] },
    );
    expect(r.scores.price.inputs.mtf).toBe(0);
  });
});

describe('carnet', () => {
  it('déséquilibre ×8, borné', () => {
    const r = run({ book: { asks: [{ price: 1, usd: 1 }], bids: [{ price: 1, usd: 3 }] } });
    expect(s(r, 'book')).toBeCloseTo(4);
    const b = run({ book: { asks: [], bids: [{ price: 1, usd: 3 }] } });
    expect(s(b, 'book')).toBe(5);
  });
  it('vide : n/a ; seuls 8 niveaux comptent', () => {
    expect(run({ book: { asks: [], bids: [] } }).scores.book.s).toBeNull();
    const lv = Array.from({ length: 10 }, () => ({ price: 1, usd: 1 }));
    expect(s(run({ book: { asks: lv, bids: [...lv.slice(0, 8), { price: 1, usd: 1e9 }] } }), 'book')).toBe(0);
  });
});

describe('funding', () => {
  it.each([
    [0.01, 0],
    [0.03, -2.5],
    [0.05, -5],
    [0.2, -5],
    [0, 0],
    [-0.005, 0],
    [-0.02, 2.5],
    [-0.035, 5],
    [-0.1, 5],
  ])('funding %s%% → %s', (f, e) => {
    expect(s(run(fund(f)), 'funding')).toBeCloseTo(e);
  });
  it('moyenne multi-bourses ; vide : n/a', () => {
    const r = run({
      funding: [
        { t: 0, rate: 0.0005, venue: 'OKX' },
        { t: 0, rate: 0.0003, venue: 'Binance' },
      ],
    });
    expect(r.scores.funding.inputs.funding).toBeCloseTo(0.04);
    expect(run({ funding: [] }).scores.funding.s).toBeNull();
  });
});

describe('OI vs prix', () => {
  const mk = (pc: number, oc: number): Partial<Snapshot> => ({
    candles: candles(100).map((c, i, a) => (i === a.length - 1 ? { ...c, c: 100 * (1 + pc) } : c)),
    oi: Array.from({ length: 30 }, (_, i) => ({
      t: i,
      oiUsd: i === 29 ? 1e9 * (1 + oc) : 1e9,
      venue: 'OKX' as const,
    })),
  });
  it('zone morte', () => expect(s(run(mk(0.001, 0.001)), 'oi')).toBe(0));
  it('4 cas', () => {
    expect(s(run(mk(0.05, 0.05)), 'oi')).toBeCloseTo(5);
    expect(s(run(mk(-0.05, 0.05)), 'oi')).toBeCloseTo(-5);
    expect(s(run(mk(0.05, -0.05)), 'oi')).toBeCloseTo(2);
    expect(s(run(mk(-0.05, -0.05)), 'oi')).toBeCloseTo(1.5);
  });
  it('OI = 0 ou série courte : n/a', () => {
    const z = run({ oi: Array.from({ length: 30 }, (_, i) => ({ t: i, oiUsd: 0, venue: 'OKX' as const })) });
    expect(z.scores.oi.s).toBeNull();
    expect(run({ oi: [] }).scores.oi.s).toBeNull();
    expect(run({ candles: candles(100, 5) }).scores.oi.s).toBeNull();
  });
  it('prix de référence nul : n/a', () => {
    expect(run({ candles: candles(0) }).scores.oi.s).toBeNull();
  });
});

describe('L/S WaveTrend', () => {
  it.each([
    [0, 0],
    [40, 0],
    [-40, 0],
    [60, -2.5],
    [-60, 2.5],
    [80, -5],
    [-100, 5],
  ])('WT %s → %s', (wt, e) => expect(s(run({}, { wt }), 'ls')).toBeCloseTo(e));
  it('sans ratio : n/a', () => expect(run({ ls: [] }).scores.ls.s).toBeNull());
});

describe('liquidations', () => {
  const lq = (l: number, sh: number): Partial<Snapshot> => ({
    liqBuckets: Array.from({ length: 30 }, () => ({ t: 0, long: l, short: sh })),
  });
  it('zone morte < 10 %', () => expect(s(run(lq(100, 90)), 'liq')).toBe(0));
  it('longs liquidés = baissier, borné', () => {
    expect(s(run(lq(200, 100)), 'liq')).toBeCloseTo(-2);
    expect(s(run(lq(1, 0)), 'liq')).toBe(-5);
    expect(s(run(lq(0, 1)), 'liq')).toBe(5);
  });
  it('vide : n/a ; 0/0 : 0', () => {
    expect(run({ liqBuckets: [] }).scores.liq.s).toBeNull();
    expect(s(run(lq(0, 0)), 'liq')).toBe(0);
  });
});

describe('basis', () => {
  const b = (pct: number): number => s(run({ basis: [pct / 100] }), 'basis');
  it.each([
    [-0.05, -5],
    [-0.1, -5],
    [-0.025, -2.5],
    [0, 0],
    [0.04, 2.5],
    [0.02, 1.25],
    [0.08, 2.5],
    [0.13, 0],
    [0.18, -2.5],
    [0.5, -2.5],
  ])('basis %s%% → %s', (x, e) => expect(b(x)).toBeCloseTo(e));
  it('vide : n/a', () => expect(run({ basis: [] }).scores.basis.s).toBeNull());
});

describe('ETF', () => {
  it('absent : n/a, exclu du biais', () => {
    const r = run({ etf: null });
    expect(r.scores.etf.s).toBeNull();
    expect(r.reading.etf.text).toContain('n/a');
  });
  it('somme 5 dernières périodes / (normal×3)', () => {
    expect(s(run({ etf: [0, 0, 300e6, 300e6, 300e6, 0, 0] }), 'etf')).toBeCloseTo(5 * (900 / 900));
    expect(s(run({ etf: [-90e6] }), 'etf')).toBeCloseTo(-0.5);
    expect(s(run({ etf: [1e12] }), 'etf')).toBe(5);
  });
  it('1W : normal ×5', () => {
    expect(s(run({ etf: [450e6] }, {}, '1W'), 'etf')).toBeCloseTo((450 / (300 * 5 * 3)) * 5);
  });
});

describe('biais', () => {
  const mkScores = (v: Partial<Record<CardId, number | null>>): Record<CardId, ScoreResult> => {
    const o = {} as Record<CardId, ScoreResult>;
    for (const k of ['price', 'book', 'funding', 'oi', 'ls', 'liq', 'basis', 'etf'] as CardId[])
      o[k] = { s: v[k] === undefined ? 0 : v[k]!, why: '', inputs: {} };
    return o;
  };
  it('tout à +5 → +100', () => {
    const b = computeBias(
      mkScores({ price: 5, book: 5, funding: 5, oi: 5, ls: 5, liq: 5, basis: 5, etf: 5 }),
      '1h',
    );
    expect(b.net).toBeCloseTo(100);
    expect(b.neutral).toBeCloseTo(0);
    expect(b.verdict).toBe('Haussier fort');
  });
  it('poids du carnet 0,5 et n/a exclu', () => {
    const b = computeBias(mkScores({ liq: 0, etf: 0, book: 5 }), '1h');
    expect(b.families.flow.bull).toBeCloseTo(((0.5 * 5) / 2.5 / 5) * 100);
    const n = computeBias(mkScores({ liq: 0, etf: null, book: 5 }), '1h');
    expect(n.families.flow.bull).toBeCloseTo(((0.5 * 5) / 1.5 / 5) * 100);
  });
  it('famille entièrement n/a ignorée', () => {
    const b = computeBias(mkScores({ price: null, funding: 5, oi: 5, ls: 5, basis: 5 }), '1h');
    expect(b.families.trend.net).toBe(0);
    expect(b.net).toBeCloseTo(50); // (100 + 0)/2 familles actives = 100/2 ... 2 familles actives
    const all = computeBias(
      mkScores({
        price: null,
        funding: null,
        oi: null,
        ls: null,
        basis: null,
        liq: null,
        etf: null,
        book: null,
      }),
      '1h',
    );
    expect(all.net).toBe(0);
    expect(all.neutral).toBe(100);
  });
  it('verdict aux seuils', () => {
    const v = (n: number): string => verdictOf(n, '1h');
    expect([v(40), v(39.9), v(15), v(14.9), v(0), v(-14.9), v(-15), v(-39.9), v(-40)]).toEqual([
      'Haussier fort',
      'Haussier',
      'Haussier',
      'Neutre',
      'Neutre',
      'Neutre',
      'Baissier',
      'Baissier',
      'Baissier fort',
    ]);
  });
});

describe('alertes', () => {
  const t = thresholds['1h'];
  it('aucune par défaut', () => {
    const r = run();
    expect(Object.values(r.alerts).some(Boolean)).toBe(false);
    expect(r.alertTexts).toEqual({});
  });
  it('funding / basis / ls / oi', () => {
    expect(run(fund(0.031)).alertTexts.funding).toBe('Funding extrême (0.031%)');
    expect(run(fund(-0.03)).alerts.funding).toBe(false);
    expect(run(fund(-0.031)).alerts.funding).toBe(true);
    expect(run({ basis: [0.0007] }).alerts.basis).toBe(true);
    expect(run({ basis: [0.0006] }).alerts.basis).toBe(false);
    expect(run({}, { wt: 76 }).alerts.ls).toBe(true);
    expect(run({}, { wt: 75 }).alerts.ls).toBe(false);
    const oi = Array.from({ length: 30 }, (_, i) => ({
      t: i,
      oiUsd: i === 29 ? 1.05e9 : 1e9,
      venue: 'OKX' as const,
    }));
    expect(run({ oi }).alerts.oi).toBe(true);
    expect(run({ oi }).alertTexts.oi).toContain('+5.0%');
    expect(t.oiAlert).toBe(0.04);
  });
  it('liquidation unique récente et grosse', () => {
    const f = (age: number, usd: number) => ({
      liqFeed: [{ t: 1_000_000 - age, side: 'long' as const, usd, price: 1, venue: 'OKX' as const }],
    });
    expect(run(f(1000, 8e6)).alertTexts.liq).toBe('Grosse liquidation 8.0 M$ (long)');
    expect(run(f(9000, 8e6)).alerts.liq).toBe(false);
    expect(run(f(1000, 6e6)).alerts.liq).toBe(false);
    const sh = {
      liqFeed: [{ t: 999_999, side: 'short' as const, usd: 8e6, price: 1, venue: 'OKX' as const }],
    };
    expect(run(sh).alertTexts.liq).toContain('short');
  });
  it('ETF', () => {
    expect(run({ etf: [0, 331e6] }).alertTexts.etf).toBe('Flux ETF 331 M$');
    expect(run({ etf: [0, 329e6] }).alerts.etf).toBe(false);
    expect(run({ etf: null }).alerts.etf).toBe(false);
    expect(run({ etf: [] }).alerts.etf).toBe(false);
    expect(run({ etf: [] }).scores.etf.s).toBeNull();
  });
  it('carnet : mur actif, gros, proche', () => {
    const w = (o: object) => ({
      walls: [
        {
          side: 'bid' as const,
          price: 100.1,
          usd: 1,
          startT: 0,
          venue: 'OKX' as const,
          touched: false,
          z: 0.9,
          ...o,
        },
      ],
    });
    expect(run(w({})).alerts.book).toBe(true);
    expect(run(w({ endT: 5 })).alerts.book).toBe(false);
    expect(run(w({ z: 0.8 })).alerts.book).toBe(false);
    expect(run(w({ price: 100.2 })).alerts.book).toBe(false);
  });
  it('cassure du tunnel sur les 3 dernières bougies', () => {
    const c = candles(100);
    c[N - 2] = { ...c[N - 2]!, c: 95 };
    c[N - 1] = { ...c[N - 1]!, c: 105 };
    const r = run({ candles: c }, { mid: 100 });
    expect(r.alerts.price).toBe(true);
    expect(run({ candles: candles(100) }, { mid: 100 }).alerts.price).toBe(false);
  });
});

describe('lecture rapide', () => {
  it('phrases et signes', () => {
    const r = run(fund(0.03), { wt: 70, mid: 90 });
    expect(r.reading.price.sign).toBe(1);
    expect(r.reading.funding.sign).toBe(-1);
    expect(r.reading.ls.sign).toBe(-1);
    expect(run(fund(-0.01), { wt: -70, mid: 110 }).reading.funding.sign).toBe(1);
    expect(run({}, { wt: -70, mid: 110 }).reading.price.sign).toBe(-1);
    expect(run({}, { wt: -70 }).reading.ls.sign).toBe(1);
    expect(run({}, { wt: 0 }).reading.ls.sign).toBe(0);
    expect(run({}, { mid: 100 }).reading.price.text).toContain('Dans le tunnel');
  });
  it('liquidations et OI', () => {
    const lq = (l: number, sh: number) => ({ liqBuckets: [{ t: 0, long: l, short: sh }] });
    expect(run(lq(10, 1)).reading.liq.sign).toBe(-1);
    expect(run(lq(1, 10)).reading.liq.sign).toBe(1);
    expect(run(lq(1, 1)).reading.liq.sign).toBe(0);
    const oi = (c: number, o: number) => ({
      candles: candles(100).map((k, i, a) => (i === a.length - 1 ? { ...k, c } : k)),
      oi: Array.from({ length: 30 }, (_, i) => ({ t: i, oiUsd: i === 29 ? o : 1e9, venue: 'OKX' as const })),
    });
    expect(run(oi(101, 2e9)).reading.oi.sign).toBe(1);
    expect(run(oi(101, 5e8)).reading.oi.sign).toBe(0);
    expect(run(oi(99, 2e9)).reading.oi.sign).toBe(-1);
    expect(run(oi(99, 5e8)).reading.oi.sign).toBe(1);
  });
  it('données absentes', () => {
    const r = run({
      funding: [],
      oi: [],
      ls: [],
      liqBuckets: [],
      basis: [],
      etf: null,
      book: { asks: [], bids: [] },
      candles: [],
    });
    for (const k of ['price', 'funding', 'oi', 'ls', 'liq', 'basis', 'etf', 'book'] as CardId[])
      expect(r.reading[k].text).toContain('n/a');
  });
  it('basis, etf, carnet suivent la note', () => {
    const r = run({
      basis: [0.0004],
      etf: [300e6],
      book: { asks: [{ price: 1, usd: 1 }], bids: [{ price: 1, usd: 5 }] },
    });
    expect(r.reading.basis.sign).toBe(1);
    expect(r.reading.etf.sign).toBe(1);
    expect(r.reading.book.sign).toBe(1);
  });
});

describe('scoreAll avec deps par défaut', () => {
  it('ne plante pas sans injection', () => {
    const r = scoreAll(snap(), '1h', cfg);
    expect(r.bias.tf).toBe('1h');
    expect(Object.keys(r.scores)).toHaveLength(8);
  });
});

describe('createAlertTracker', () => {
  const out = (on: Partial<Record<CardId, boolean>>) => {
    const r = run();
    for (const k of Object.keys(on) as CardId[]) {
      r.alerts[k] = !!on[k];
      if (on[k]) r.alertTexts[k] = 'Funding extrême';
    }
    return r;
  };
  it('première observation silencieuse, puis front faux→vrai une seule fois', () => {
    const tr = createAlertTracker();
    expect(tr.update('BTC', '1h', out({ funding: true }), 1)).toEqual([]);
    expect(tr.update('BTC', '1h', out({ funding: false }), 2)).toEqual([]);
    const ev = tr.update('BTC', '1h', out({ funding: true }), 3);
    expect(ev).toEqual([{ t: 3, asset: 'BTC', tf: '1h', card: 'funding', text: '1h · Funding extrême' }]);
    expect(tr.update('BTC', '1h', out({ funding: true }), 4)).toEqual([]);
    expect(tr.log()).toHaveLength(1);
  });
  it('indexé par (actif, tf) ; reset sans fausse alerte', () => {
    const tr = createAlertTracker();
    tr.update('BTC', '1h', out({}), 1);
    tr.reset('ETH', '4h', out({ funding: true }));
    expect(tr.update('ETH', '4h', out({ funding: true }), 2)).toEqual([]);
    expect(tr.update('BTC', '1h', out({}), 3)).toEqual([]);
  });
  it('journal borné à 20, plus récent en tête', () => {
    const tr = createAlertTracker();
    tr.update('BTC', '1h', out({}), 0);
    for (let i = 1; i <= 25; i++) {
      tr.update('BTC', '1h', out({ funding: true }), i * 2);
      tr.update('BTC', '1h', out({}), i * 2 + 1);
    }
    const log = tr.log();
    expect(log).toHaveLength(20);
    expect(log[0]!.t).toBe(50);
  });
  it('plusieurs cartes simultanées', () => {
    const tr = createAlertTracker();
    tr.update('BTC', '1h', out({}), 0);
    expect(tr.update('BTC', '1h', out({ funding: true, basis: true }), 1)).toHaveLength(2);
    expect(tr.log()).toHaveLength(2);
  });
});
