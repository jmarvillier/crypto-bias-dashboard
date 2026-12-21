import type { Candle } from '@/core/types';

/**
 * HVP (Historical Volatility Percentile) : volatilité historique (écart-type des rendements log
 * sur `hvLen` bougies) classée en percentile sur les `pLen` dernières valeurs.
 * Valeur 0‑100 = % des bougies de la fenêtre moins volatiles que la courante.
 * NaN tant que la fenêtre contient moins de `minSamples` valeurs.
 */
export function hvp(c: readonly Candle[], hvLen = 21, pLen = 365, minSamples = 60): number[] {
  const n = c.length;
  const hv: number[] = new Array<number>(n).fill(NaN);
  const r: number[] = new Array<number>(n).fill(NaN);
  for (let i = 1; i < n; i++) {
    const a = c[i - 1]!.c;
    const b = c[i]!.c;
    if (a > 0 && b > 0) r[i] = Math.log(b / a);
  }
  for (let i = hvLen; i < n; i++) {
    let s = 0;
    let ok = true;
    for (let j = i - hvLen + 1; j <= i; j++) {
      if (!Number.isFinite(r[j]!)) ok = false;
      s += r[j]!;
    }
    if (!ok) continue;
    const m = s / hvLen;
    let q = 0;
    for (let j = i - hvLen + 1; j <= i; j++) q += (r[j]! - m) ** 2;
    hv[i] = Math.sqrt(q / (hvLen - 1));
  }
  const out: number[] = new Array<number>(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(hv[i]!)) continue;
    let lower = 0;
    let cnt = 0;
    for (let j = Math.max(0, i - pLen + 1); j <= i; j++) {
      const v = hv[j]!;
      if (!Number.isFinite(v)) continue;
      cnt++;
      if (v < hv[i]!) lower++;
    }
    if (cnt >= minSamples) out[i] = (lower / cnt) * 100;
  }
  return out;
}
