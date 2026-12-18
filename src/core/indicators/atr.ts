import type { Candle } from '@/core/types';
import { sma } from './ema';

/**
 * ATR simple : moyenne arithmétique de (H−L) sur `n` bougies, comme le prototype
 * (pas de lissage de Wilder, pas de gap vs clôture précédente). NaN avant `n` bougies.
 * Option `wilder` : vrai TR (avec clôture précédente) lissé par RMA de Wilder.
 */
export function atr(c: Candle[], n = 14, wilder = false): number[] {
  if (!wilder) {
    return sma(
      c.map((k) => k.h - k.l),
      n,
    );
  }
  const out: number[] = new Array<number>(c.length).fill(NaN);
  const tr = c.map((k, i) =>
    i === 0
      ? k.h - k.l
      : Math.max(k.h - k.l, Math.abs(k.h - c[i - 1]!.c), Math.abs(k.l - c[i - 1]!.c)),
  );
  if (c.length < n || !(n >= 1)) return out;
  let p = tr.slice(0, n).reduce((x, y) => x + y, 0) / n;
  out[n - 1] = p;
  for (let i = n; i < c.length; i++) {
    p = (p * (n - 1) + tr[i]!) / n;
    out[i] = p;
  }
  return out;
}
