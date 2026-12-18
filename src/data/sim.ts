/**
 * Données SIMULÉES déterministes (portées du prototype) — pour développer / tester l'UI sans réseau (`?sim=1`).
 * Fournie par le scaffold ; ne pas modifier sans nécessité (contrat `Snapshot`).
 */
import { ASSET_LIST, SIM_PARAMS } from '@/config/assets';
import { TF_MINUTES } from '@/core/types';
import type { Asset, Candle, TF, TunnelTF, Venue, Wall } from '@/core/types';
import type { Hub } from '@/data/types';
import type { Snapshot } from '@/store/types';

export function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
export function rng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SIM_TUNNEL_TFS: TunnelTF[] = ['3m', '15m', '1h', '4h', '1D', '3D'];
const VENUES: Venue[] = ['OKX', 'Binance', 'Bybit'];

function genCandles(
  r: () => number,
  count: number,
  endT: number,
  ms: number,
  price: number,
  vol: number,
  v0: number,
): Candle[] {
  const m = Math.sqrt(ms / 3600000) * 1.0 + 0.2;
  const out: Candle[] = [];
  let p = price;
  let drift = 0;
  const lastStart = Math.floor(endT / ms) * ms;
  for (let i = 0; i < count; i++) {
    if (i % 90 === 0) drift = (r() - 0.52) * vol * 0.5 * m;
    const o = p;
    const mv = drift + (r() - 0.5) * vol * 2.2 * m;
    p = o * (1 + mv);
    const h = Math.max(o, p) * (1 + r() * vol * 0.8 * m);
    const l = Math.min(o, p) * (1 - r() * vol * 0.8 * m);
    const v = (0.5 + r()) * v0 * (1 + (Math.abs(mv) / (vol * m)) * 1.2);
    out.push({ t: lastStart - (count - 1 - i) * ms, o, h, l, c: p, v: v * price, closed: i < count - 1 });
  }
  const f = price / p; // recale la dernière clôture sur le prix de référence
  for (const k of out) {
    k.o *= f;
    k.h *= f;
    k.l *= f;
    k.c *= f;
  }
  return out;
}

export function simSnapshot(asset: Asset, tf: TF, now = Date.now()): Snapshot {
  const a = SIM_PARAMS[asset];
  const r = rng(hash(asset + tf));
  const ms = TF_MINUTES[tf] * 60000;
  const candles = genCandles(r, 900, now, ms, a.p, a.vol, a.v);
  const candlesByTf: Snapshot['candlesByTf'] = {};
  for (const t of SIM_TUNNEL_TFS) {
    candlesByTf[t] = genCandles(rng(hash(asset + t)), 760, now, TF_MINUTES[t] * 60000, a.p, a.vol, a.v);
  }
  const daily = genCandles(rng(hash(asset + 'D')), 800, now, 86400000, a.p, a.vol, a.v);
  const last = candles[candles.length - 1]!.c;
  const q = rng(hash(asset + 'aux'));
  const tfh = TF_MINUTES[tf] / 60;
  const base = (q() - 0.6) * 0.00025;
  const nFund = Math.max(30, Math.min(180, Math.round((150 * tfh) / 8)));
  const fundingHist: number[] = [];
  let fh = base;
  for (let i = 0; i < nFund; i++) {
    fh += (q() - 0.5) * 0.00004 + (base - fh) * 0.1;
    fundingHist.push(fh);
  }
  const oi: Snapshot['oi'] = [];
  let o = a.oi;
  for (let i = 0; i < 200; i++) {
    o *= 1 + (q() - 0.5) * 0.012;
    oi.push({ t: now - (200 - i) * ms, oiUsd: o, venue: 'OKX' });
  }
  const ls: Snapshot['ls'] = [];
  let l = 1.2;
  for (let i = 0; i < 200; i++) {
    l += (q() - 0.5) * 0.09 + (1.2 - l) * 0.03;
    ls.push({ t: now - (200 - i) * ms, ratio: l, venue: 'OKX' });
  }
  const basis: number[] = [];
  let b = 0.0002;
  for (let i = 0; i < 120; i++) {
    b += (q() - 0.5) * 0.00012 + (0.0002 - b) * 0.08;
    basis.push(b);
  }
  const basisSpread: number[] = [];
  let xs = 0;
  for (let i = 0; i < 120; i++) {
    xs += (q() - 0.5) * 0.00006 - xs * 0.15;
    basisSpread.push(xs);
  }
  const liqBuckets = Array.from({ length: 72 }, (_, i) => ({
    t: now - (72 - i) * ms,
    long: Math.pow(q(), 3) * a.oi * 0.004 * Math.pow(tfh, 0.7) * (q() + 0.2),
    short: Math.pow(q(), 3) * a.oi * 0.004 * Math.pow(tfh, 0.7) * (q() + 0.2),
  }));
  const liqFeed: Snapshot['liqFeed'] = Array.from({ length: 6 }, (_, i) => ({
    t: now - (6 - i) * 7000,
    side: q() > 0.5 ? 'long' : 'short',
    usd: Math.pow(q(), 2) * a.oi * 0.0006,
    price: last * (1 + (q() - 0.5) * 0.002),
    venue: VENUES[Math.floor(q() * 3)]!,
  }));
  const lvl = (dir: 1 | -1) =>
    Array.from({ length: 8 }, (_, i) => ({
      price: last * (1 + dir * (i + 1) * 0.0002),
      usd: (0.3 + q() * q() * 3) * 1e6,
    }));
  const walls: Wall[] = Array.from({ length: 12 }, () => {
    const side = q() > 0.5 ? 'ask' : 'bid';
    const z = 0.2 + q() * 0.8;
    return {
      side,
      price: last * (1 + (side === 'ask' ? 1 : -1) * (0.0005 + q() * 0.02)),
      usd: z * 25e6,
      startT: now - Math.floor(q() * 120) * ms,
      venue: VENUES[Math.floor(q() * 3)]!,
      touched: q() > 0.7,
      z,
    };
  });
  const etf = a.etf
    ? Array.from({ length: 12 }, () => (q() - 0.72) * a.etf! * 2 * (tf === '1W' ? 5 : 1))
    : null;
  return {
    asset,
    tf,
    now,
    candles,
    candlesByTf,
    daily,
    last,
    open24: candles[Math.max(0, candles.length - 1 - Math.round(1440 / TF_MINUTES[tf]))]!.c,
    funding: VENUES.map((v) => ({ t: now, rate: base + (q() - 0.5) * 0.00012, venue: v })),
    fundingHist,
    oi,
    ls,
    basis,
    basisSpread,
    liqBuckets,
    liqFeed,
    book: { asks: lvl(1), bids: lvl(-1) },
    walls,
    etf,
    oiTotal: a.oi,
    sources: [
      ...VENUES.map((v) => ({
        venue: v,
        state: 'live' as const,
        latencyMs: 40 + Math.round(q() * 60),
        updatedAt: now,
      })),
      { venue: 'Farside' as const, state: 'degraded' as const, updatedAt: now - 86400000 },
    ],
  };
}

/** Hub simulé : `load` renvoie un snapshot déterministe, `subscribe` rejoue un tick par seconde. */
export function createSimHub(): Hub {
  let cur: Snapshot | null = null;
  const subs = new Set<(s: Snapshot) => void>();
  const rnd = rng(Date.now());
  const timer = setInterval(() => {
    if (!cur || subs.size === 0) return;
    const c = cur.candles.slice();
    const k = { ...c[c.length - 1]! };
    k.c *= 1 + (rnd() - 0.5) * SIM_PARAMS[cur.asset].vol * 0.6;
    k.h = Math.max(k.h, k.c);
    k.l = Math.min(k.l, k.c);
    c[c.length - 1] = k;
    cur = { ...cur, candles: c, last: k.c, now: Date.now() };
    for (const cb of subs) cb(cur);
  }, 1000);
  return {
    async load(asset, tf) {
      if (!ASSET_LIST.includes(asset)) throw new Error('actif inconnu');
      cur = simSnapshot(asset, tf);
      return cur;
    },
    subscribe(cb) {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    dispose() {
      clearInterval(timer);
      subs.clear();
    },
  };
}
