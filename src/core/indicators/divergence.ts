import type { Candle } from '@/core/types';

export interface Divergence {
  kind: 'bull' | 'bear';
  /** Indices des deux sommets (baissière) / creux (haussière) du prix. */
  p1: number;
  p2: number;
  /** Indices des extrêmes correspondants de l'indicateur. */
  i1: number;
  i2: number;
}

/** Pivots confirmés : extrême strict sur `k` bougies de chaque côté (`kind` = 'high' ou 'low'). */
function pivots(c: readonly Candle[], k: number, kind: 'high' | 'low'): number[] {
  const out: number[] = [];
  const v = (i: number) => (kind === 'high' ? c[i]!.h : c[i]!.l);
  for (let i = k; i < c.length - k; i++) {
    let ok = true;
    for (let j = 1; j <= k && ok; j++) {
      if (kind === 'high' ? v(i - j) >= v(i) || v(i + j) > v(i) : v(i - j) <= v(i) || v(i + j) < v(i)) ok = false;
    }
    if (ok) out.push(i);
  }
  return out;
}

/** Index de l'extrême de `ind` dans [i‑tol, i+tol]. */
function nearExtreme(ind: readonly number[], i: number, tol: number, kind: 'high' | 'low'): number {
  let best = -1;
  for (let j = Math.max(0, i - tol); j <= Math.min(ind.length - 1, i + tol); j++) {
    const v = ind[j]!;
    if (!Number.isFinite(v)) continue;
    if (best < 0 || (kind === 'high' ? v > ind[best]! : v < ind[best]!)) best = j;
  }
  return best;
}

/**
 * Divergences prix / indicateur entre deux pivots consécutifs du prix.
 * - baissière : plus haut plus haut du prix, mais sommet de l'indicateur plus bas ;
 * - haussière : plus bas plus bas du prix, mais creux de l'indicateur plus haut.
 * L'extrême de l'indicateur est cherché à ±`tol` bougies du pivot de prix.
 */
export function divergences(
  c: readonly Candle[],
  ind: readonly number[],
  opts: { k?: number; tol?: number; minGap?: number; maxGap?: number } = {},
): Divergence[] {
  const { k = 5, tol = 2, minGap = 5, maxGap = 80 } = opts;
  const res: Divergence[] = [];
  for (const kind of ['high', 'low'] as const) {
    const P = pivots(c, k, kind);
    for (let a = 1; a < P.length; a++) {
      const p1 = P[a - 1]!;
      const p2 = P[a]!;
      if (p2 - p1 < minGap || p2 - p1 > maxGap) continue;
      const i1 = nearExtreme(ind, p1, tol, kind);
      const i2 = nearExtreme(ind, p2, tol, kind);
      if (i1 < 0 || i2 < 0 || i1 === i2) continue;
      const pv1 = kind === 'high' ? c[p1]!.h : c[p1]!.l;
      const pv2 = kind === 'high' ? c[p2]!.h : c[p2]!.l;
      if (kind === 'high' && pv2 > pv1 && ind[i2]! < ind[i1]!) res.push({ kind: 'bear', p1, p2, i1, i2 });
      if (kind === 'low' && pv2 < pv1 && ind[i2]! > ind[i1]!) res.push({ kind: 'bull', p1, p2, i1, i2 });
    }
  }
  return res;
}
