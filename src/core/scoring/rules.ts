import { bookWindow, windowSums } from '@/core/book';
import type { CardId, ScoreResult, TF } from '@/core/types';
import type { Config, Snapshot } from '@/store/types';
import type { Tunnel } from '@/core/types';
import { assetVol, etfNormal, thresholds } from '@/config/thresholds';
import type { ScoreDeps } from './deps';

export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const sgn = (v: number): -1 | 0 | 1 => (v > 0 ? 1 : v < 0 ? -1 : 0);
const last = <T>(a: T[], k = 1): T | undefined => a[a.length - k];
const sign = (v: number, d = 1): string => (v > 0 ? '+' : '') + v.toFixed(d);

export function money(v: number): string {
  const a = Math.abs(v);
  const s =
    a >= 1e9
      ? (a / 1e9).toFixed(2) + ' Md$'
      : a >= 1e6
        ? (a / 1e6).toFixed(1) + ' M$'
        : (a / 1e3).toFixed(0) + ' k$';
  return (v < 0 ? '-' : '') + s;
}

const na = (why: string): ScoreResult => ({ s: null, why, inputs: {} });

/** Contexte partagé par les règles : valeurs dérivées calculées une fois. */
export interface Ctx {
  snapshot: Snapshot;
  tf: TF;
  cfg: Config;
  deps: ScoreDeps;
  /** Tunnel 144/169/233 du TF courant (bornes par bougie). */
  nlo: number[];
  nhi: number[];
  tunnels: (Tunnel | null)[];
  /** Funding moyen en % (null = pas de donnée). */
  fundAvg: number | null;
  wt: number | null;
  /** Δ prix et Δ OI sur `oiBars` bougies (fractions) ; null si séries trop courtes. */
  prCh: number | null;
  oiCh: number | null;
  liq: { l: number; s: number };
  /** Dernier basis en %. */
  basis: number | null;
}

export function buildCtx(snapshot: Snapshot, tf: TF, cfg: Config, deps: ScoreDeps): Ctx {
  const th = thresholds[tf];
  const C = snapshot.candles;
  const cl = C.map((k) => k.c);
  const e144 = deps.ema(cl, 144),
    e169 = deps.ema(cl, 169),
    e233 = deps.ema(cl, 233);
  const nlo = e144.map((v, i) => Math.min(v, e169[i] ?? v, e233[i] ?? v));
  const nhi = e144.map((v, i) => Math.max(v, e169[i] ?? v, e233[i] ?? v));
  const fr = snapshot.funding.map((f) => f.rate);
  const fundAvg = fr.length ? (fr.reduce((a, b) => a + b, 0) / fr.length) * 100 : null;
  const ls = snapshot.ls.map((p) => p.ratio);
  const wt = ls.length ? (last(deps.waveTrend(ls).wt1) ?? null) : null;
  const k = th.oiBars;
  let prCh: number | null = null;
  let oiCh: number | null = null;
  if (C.length > k) {
    const a = C[C.length - 1 - k]!.c;
    prCh = a ? C[C.length - 1]!.c / a - 1 : null;
  }
  if (snapshot.oi.length > k) {
    const a = snapshot.oi[snapshot.oi.length - 1 - k]!.oiUsd;
    oiCh = a ? snapshot.oi[snapshot.oi.length - 1]!.oiUsd / a - 1 : null;
  }
  const lb = snapshot.liqBuckets.slice(-th.liqBars);
  const liq = { l: lb.reduce((s, b) => s + b.long, 0), s: lb.reduce((s, b) => s + b.short, 0) };
  const b = last(snapshot.basis);
  return {
    snapshot,
    tf,
    cfg,
    deps,
    nlo,
    nhi,
    tunnels: deps.buildTunnels(snapshot, cfg),
    fundAvg,
    wt,
    prCh,
    oiCh,
    liq,
    basis: b === undefined ? null : b * 100,
  };
}

/** Alignement MTF : tunnels prêts sous le prix (up) vs au-dessus (dn). */
export function mtfAlign(ctx: Ctx): { up: number; dn: number; sign: -1 | 0 | 1 } {
  const C = ctx.snapshot.candles;
  const n = C.length;
  const c = C[n - 1]?.c ?? 0;
  let up = 0,
    dn = 0;
  for (const z of ctx.tunnels) {
    if (!z || !z.ready) continue;
    const hi = z.hi[n - 1],
      lo = z.lo[n - 1];
    if (hi === undefined || lo === undefined) continue;
    if (c > hi) up++;
    else if (c < lo) dn++;
  }
  return { up, dn, sign: up > dn ? 1 : dn > up ? -1 : 0 };
}

export function rulePrice(ctx: Ctx): ScoreResult {
  const th = thresholds[ctx.tf];
  const C = ctx.snapshot.candles;
  const n = C.length;
  if (n === 0) return na('Pas de bougies.');
  const c = C[n - 1]!.c;
  const hi = ctx.nhi[n - 1]!,
    lo = ctx.nlo[n - 1]!,
    mid = (hi + lo) / 2;
  const atr = ctx.deps.atr(C, th.atrPeriod)[n - 1] ?? 0;
  const z = atr > 0 ? (c - mid) / atr : 0;
  const t = clamp(z / th.priceZFull, -1, 1) * th.priceTunnelMax;
  const al = mtfAlign(ctx);
  const hist = last(ctx.deps.macd(C.map((k) => k.c)).hist) ?? 0;
  const mc = hist >= 0 ? 1 : -1;
  const s = clamp(t + al.sign + mc, -5, 5);
  const why =
    `tunnel 144/169/233 : ${sign(t)} (${z.toFixed(1)} ATR du centre)\n` +
    `tunnels MTF actifs : ${al.sign > 0 ? '+1 (plus de tunnels sous le prix)' : al.sign < 0 ? '-1 (plus de tunnels au-dessus du prix)' : '0 (équilibré)'}\n` +
    `MACD : ${mc > 0 ? '+1 (histogramme > 0)' : '-1 (histogramme < 0)'}`;
  return { s, why, inputs: { z, tunnel: t, mtf: al.sign, macd: mc, up: al.up, dn: al.dn } };
}

export function ruleBook(ctx: Ctx): ScoreResult {
  const th = thresholds[ctx.tf];
  const deep = ctx.snapshot.depth ? windowSums(ctx.snapshot.depth, ctx.tf) : null;
  const { asks, bids } = ctx.snapshot.book;
  const A = deep ? deep.A : asks.slice(0, th.bookLevels).reduce((s, l) => s + l.usd, 0);
  const B = deep ? deep.B : bids.slice(0, th.bookLevels).reduce((s, l) => s + l.usd, 0);
  if (A + B <= 0) return na('Carnet indisponible.');
  const scope = deep
    ? `fenêtre ±${(bookWindow(ctx.snapshot.depth!, ctx.tf) * 100).toFixed(2).replace('.', ',')} % autour du prix`
    : `${th.bookLevels} niveaux`;
  const im = (B - A) / (B + A);
  const s = clamp(im * th.bookGain, -5, 5);
  return {
    s,
    why: `déséquilibre du carnet (${scope}) : acheteurs ${((B / (A + B)) * 100).toFixed(0)}% / vendeurs ${((A / (A + B)) * 100).toFixed(0)}%\nfiabilité faible (spoofing) : poids ×${th.bookWeight.toString().replace('.', ',')}`,
    inputs: { bids: B, asks: A, imbalance: im },
  };
}

export function ruleFunding(ctx: Ctx): ScoreResult {
  const th = thresholds[ctx.tf];
  const f = ctx.fundAvg;
  if (f === null) return na('Funding indisponible.');
  let s = 0;
  if (f > th.fundHigh) s = -clamp(((f - th.fundHigh) / th.fundHighSpan) * 5, 0, 5);
  else if (f < th.fundLow) s = clamp(((th.fundLow - f) / th.fundLowSpan) * 5, 0, 5);
  return {
    s,
    why: `funding moyen ${f.toFixed(4)}%\nrègle contrarienne : > +0,01 % = longs surchargés (baissier) ; < −0,005 % = shorts surchargés (haussier)`,
    inputs: { funding: f },
  };
}

export function ruleOi(ctx: Ctx): ScoreResult {
  const th = thresholds[ctx.tf];
  const { prCh, oiCh } = ctx;
  if (prCh === null || oiCh === null) return na('Historique OI / prix insuffisant.');
  const sg = assetVol[ctx.snapshot.asset] * th.volMult * Math.sqrt(th.oiBars);
  const pz = prCh / sg,
    oz = oiCh / (th.oiNorm * th.oiScale);
  let s = 0;
  let cas = 'stable';
  if (Math.abs(pz) > th.oiDead || Math.abs(oz) > th.oiDead) {
    const mag = clamp((Math.abs(pz) / 2 + Math.abs(oz) / 2) / 2, 0, 1) * 5;
    if (prCh >= 0 && oiCh >= 0) {
      s = mag;
      cas = 'prix↑ OI↑ : nouveaux longs';
    } else if (prCh < 0 && oiCh >= 0) {
      s = -mag;
      cas = 'prix↓ OI↑ : nouveaux shorts';
    } else if (prCh >= 0) {
      s = mag * th.oiSqueeze;
      cas = 'prix↑ OI↓ : short squeeze (fragile)';
    } else {
      s = mag * th.oiCapitulation;
      cas = 'prix↓ OI↓ : capitulation';
    }
  }
  return {
    s,
    why: `${cas}\nΔ prix ${(prCh * 100).toFixed(2)}% · Δ OI ${(oiCh * 100).toFixed(2)}%`,
    inputs: { prCh, oiCh, pz, oz },
  };
}

export function ruleLs(ctx: Ctx): ScoreResult {
  const th = thresholds[ctx.tf];
  const w = ctx.wt;
  if (w === null) return na('Ratio L/S indisponible.');
  const s = -Math.sign(w) * clamp(((Math.abs(w) - th.wtZone) / th.wtSpan) * 5, 0, 5);
  return {
    s: s === 0 ? 0 : s,
    why: `WaveTrend ${w.toFixed(0)}\nrègle contrarienne : > +40 = longs trop nombreux ; < −40 = shorts trop nombreux (±80 = 5★)`,
    inputs: { wt: w },
  };
}

export function ruleLiq(ctx: Ctx): ScoreResult {
  const th = thresholds[ctx.tf];
  if (ctx.snapshot.liqBuckets.length === 0) return na('Liquidations indisponibles.');
  const { l: L, s: Sh } = ctx.liq;
  const d = (L - Sh) / (L + Sh || 1);
  const s = Math.abs(d) < th.liqDead ? 0 : -clamp(d * th.liqGain, -5, 5);
  return {
    s,
    why: `longs liquidés ${money(L)} · shorts liquidés ${money(Sh)}\nrègle : le côté liquidé en force domine = pression dans ce sens (longs liquidés = baissier)`,
    inputs: { long: L, short: Sh, imbalance: d },
  };
}

export function ruleBasis(ctx: Ctx): ScoreResult {
  const th = thresholds[ctx.tf];
  const b = ctx.basis;
  if (b === null) return na('Basis indisponible.');
  let s: number;
  if (b < 0) s = clamp((b / th.basisNegSpan) * 5, -5, 0);
  else if (b <= th.basisHealthyEnd) s = clamp(b / th.basisHealthyRamp, 0, 1) * th.basisHealthyMax;
  else s = th.basisHealthyMax - clamp((b - th.basisHealthyEnd) / th.basisHeatSpan, 0, 1) * 5;
  return {
    s,
    why: `basis ${b.toFixed(3)}%\nrègle : négatif = baissier ; 0 à 0,08 % = demande saine (haussier) ; au-delà = surchauffe (redevient baissier)`,
    inputs: { basis: b },
  };
}

export function etfWeek(tf: TF): number {
  return tf === '1W' ? 5 : 1;
}

export function ruleEtf(ctx: Ctx): ScoreResult {
  const th = thresholds[ctx.tf];
  const e = ctx.snapshot.etf;
  if (e === null || e.length === 0) return na('Pas de flux ETF pour cet actif.');
  const sumM = e.slice(-th.etfPeriods).reduce((x, y) => x + y, 0) / 1e6;
  const norm = (etfNormal[ctx.snapshot.asset] / 1e6) * etfWeek(ctx.tf);
  return {
    s: clamp((sumM / (norm * th.etfNormalMult)) * 5, -5, 5),
    why: `flux net des ${th.etfPeriods} dernières périodes : ${sumM.toFixed(0)} M$\nrègle : entrées = haussier ; sorties = baissier`,
    inputs: { sumM, norm },
  };
}

export function allRules(ctx: Ctx): Record<CardId, ScoreResult> {
  return {
    price: rulePrice(ctx),
    book: ruleBook(ctx),
    funding: ruleFunding(ctx),
    oi: ruleOi(ctx),
    ls: ruleLs(ctx),
    liq: ruleLiq(ctx),
    basis: ruleBasis(ctx),
    etf: ruleEtf(ctx),
  };
}

export { sgn };
