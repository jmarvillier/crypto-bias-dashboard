// STUB (unité 1 « Indicateurs ») : version prototype, à remplacer (EMA SMA-seed, WaveTrend réel…). Garder les signatures.
import type { Candle } from '@/core/types';
export function sma(a: number[], n: number): number[] {
  return a.map((_, i) => {
    const s = a.slice(Math.max(0, i - n + 1), i + 1);
    return s.reduce((x, y) => x + y, 0) / s.length;
  });
}
export function ema(a: number[], n: number): number[] {
  const k = 2 / (n + 1);
  const o: number[] = [];
  let p = a[0] ?? 0;
  for (let i = 0; i < a.length; i++) {
    p = i ? a[i]! * k + p * (1 - k) : a[0]!;
    o.push(p);
  }
  return o;
}
/** ATR simple (moyenne de H−L sur n bougies), comme le prototype. */
export function atr(c: Candle[], n = 14): number[] {
  return sma(
    c.map((k) => k.h - k.l),
    n,
  );
}
export function macd(
  closes: number[],
  fast = 12,
  slow = 26,
  sig = 9,
): { macd: number[]; signal: number[]; hist: number[] } {
  const f = ema(closes, fast),
    s = ema(closes, slow);
  const m = f.map((v, i) => v - s[i]!);
  const signal = ema(m, sig);
  return { macd: m, signal, hist: m.map((v, i) => v - signal[i]!) };
}
export function obv(c: Candle[]): number[] {
  const o: number[] = [];
  let acc = 0;
  c.forEach((k, i) => {
    if (i) acc += k.c > c[i - 1]!.c ? k.v : k.c < c[i - 1]!.c ? -k.v : 0;
    o.push(acc);
  });
  return o;
}
/** WaveTrend LazyBear (n1=10, n2=21) : wt1, wt2. STUB : zéros. */
export function waveTrend(values: number[], _n1 = 10, _n2 = 21): { wt1: number[]; wt2: number[] } {
  return { wt1: values.map(() => 0), wt2: values.map(() => 0) };
}
