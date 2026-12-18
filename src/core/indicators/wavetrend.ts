import { ema, sma } from './ema';

/**
 * WaveTrend LazyBear (n1=10, n2=21) sur une série `values` (hlc3 ou ratio L/S) :
 * esa = ema(ap,n1) ; d = ema(|ap−esa|,n1) ; ci = (ap−esa)/(0,015·d) ; wt1 = ema(ci,n2) ; wt2 = sma(wt1,4).
 * Si d = 0 (série plate), ci = 0. NaN pendant l'amorçage.
 */
export function waveTrend(values: number[], n1 = 10, n2 = 21): { wt1: number[]; wt2: number[] } {
  const esa = ema(values, n1);
  const d = ema(
    values.map((v, i) => Math.abs(v - esa[i]!)),
    n1,
  );
  const ci = values.map((v, i) => {
    const dv = d[i]!;
    if (Number.isNaN(dv)) return NaN;
    return dv === 0 ? 0 : (v - esa[i]!) / (0.015 * dv);
  });
  const wt1 = ema(ci, n2);
  return { wt1, wt2: sma(wt1, 4) };
}
