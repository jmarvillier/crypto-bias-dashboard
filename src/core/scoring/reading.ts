import type { CardId, ScoreResult } from '@/core/types';
import { type Ctx, mtfAlign, money } from './rules';

type R = { text: string; sign: -1 | 0 | 1 };
const sg = (s: number | null): -1 | 0 | 1 => (s === null || Math.abs(s) < 0.5 ? 0 : s > 0 ? 1 : -1);

/** Phrases de la « lecture rapide » (SPEC_FONCTIONNELLE §4.4), signe = sens haussier (+1) / baissier (−1). */
export function buildReading(ctx: Ctx, scores: Record<CardId, ScoreResult>): Record<CardId, R> {
  const C = ctx.snapshot.candles;
  const n = C.length;
  const c = C[n - 1]?.c ?? 0;
  const hi = ctx.nhi[n - 1] ?? 0,
    lo = ctx.nlo[n - 1] ?? 0;
  const al = mtfAlign(ctx);
  const trend: R =
    n === 0
      ? { text: 'Tendance : n/a', sign: 0 }
      : c > hi
        ? { text: `Au-dessus du tunnel 144/169/233 (${al.up}▲ ${al.dn}▼ tunnels MTF)`, sign: 1 }
        : c < lo
          ? { text: `Sous le tunnel 144/169/233 (${al.up}▲ ${al.dn}▼ tunnels MTF)`, sign: -1 }
          : { text: `Dans le tunnel 144/169/233 (${al.up}▲ ${al.dn}▼ tunnels MTF)`, sign: 0 };
  const f = ctx.fundAvg;
  const funding: R =
    f === null
      ? { text: 'Funding : n/a', sign: 0 }
      : f > 0.02
        ? { text: `Funding ${f.toFixed(4)} % · longs surchargés`, sign: -1 }
        : f < -0.008
          ? { text: `Funding ${f.toFixed(4)} % · shorts surchargés`, sign: 1 }
          : { text: `Funding ${f.toFixed(4)} % · neutre`, sign: 0 };
  let oi: R = { text: 'OI vs prix : n/a', sign: 0 };
  if (ctx.prCh !== null && ctx.oiCh !== null) {
    const up = ctx.prCh >= 0,
      oiu = ctx.oiCh >= 0;
    oi =
      up && oiu
        ? { text: 'prix↑ OI↑ : nouveaux longs', sign: 1 }
        : up
          ? { text: 'prix↑ OI↓ : short squeeze', sign: 0 }
          : oiu
            ? { text: 'prix↓ OI↑ : nouveaux shorts', sign: -1 }
            : { text: 'prix↓ OI↓ : capitulation', sign: 1 };
  }
  const w = ctx.wt;
  const ls: R =
    w === null
      ? { text: 'WaveTrend L/S : n/a', sign: 0 }
      : w > 60
        ? { text: `WaveTrend ${w.toFixed(0)} · surachat`, sign: -1 }
        : w < -60
          ? { text: `WaveTrend ${w.toFixed(0)} · survente`, sign: 1 }
          : { text: `WaveTrend ${w.toFixed(0)} · zone médiane`, sign: 0 };
  const { l, s } = ctx.liq;
  const liq: R =
    ctx.snapshot.liqBuckets.length === 0
      ? { text: 'Liquidations : n/a', sign: 0 }
      : l > s * 1.3
        ? { text: `Liquidations · longs dominants (${money(l)})`, sign: -1 }
        : s > l * 1.3
          ? { text: `Liquidations · shorts dominants (${money(s)})`, sign: 1 }
          : { text: 'Liquidations · équilibré', sign: 0 };
  const basis: R =
    ctx.basis === null
      ? { text: 'Basis : n/a', sign: 0 }
      : { text: `Basis ${ctx.basis.toFixed(3)} %`, sign: sg(scores.basis.s) };
  const etf: R =
    scores.etf.s === null
      ? { text: 'Flux ETF : n/a', sign: 0 }
      : { text: scores.etf.why.split('\n')[0]!, sign: sg(scores.etf.s) };
  const book: R =
    scores.book.s === null
      ? { text: 'Carnet : n/a', sign: 0 }
      : { text: scores.book.why.split('\n')[0]!, sign: sg(scores.book.s) };
  return { price: trend, book, funding, oi, ls, liq, basis, etf };
}
