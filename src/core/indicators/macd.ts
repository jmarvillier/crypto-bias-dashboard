import { ema } from './ema';

/**
 * MACD (12-26-9) : macd = EMA(fast) − EMA(slow), signal = EMA(macd, sig), hist = macd − signal.
 * NaN tant que les EMA ne sont pas amorcées.
 */
export function macd(
  closes: number[],
  fast = 12,
  slow = 26,
  sig = 9,
): { macd: number[]; signal: number[]; hist: number[] } {
  const f = ema(closes, fast);
  const s = ema(closes, slow);
  const m = f.map((v, i) => v - s[i]!);
  const signal = ema(m, sig);
  return { macd: m, signal, hist: m.map((v, i) => v - signal[i]!) };
}
