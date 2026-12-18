/**
 * SMA glissante (ta.sma). Les `n-1` premières valeurs (et toute fenêtre contenant un NaN) valent NaN.
 */
export function sma(a: number[], n: number): number[] {
  const out: number[] = new Array<number>(a.length).fill(NaN);
  if (!(n >= 1) || !Number.isInteger(n)) return out;
  let sum = 0;
  let bad = 0; // nombre de NaN dans la fenêtre
  for (let i = 0; i < a.length; i++) {
    const v = a[i]!;
    if (!Number.isFinite(v)) bad++;
    else sum += v;
    if (i >= n) {
      const o = a[i - n]!;
      if (!Number.isFinite(o)) bad--;
      else sum -= o;
    }
    if (i >= n - 1 && bad === 0) out[i] = sum / n;
  }
  return out;
}

/**
 * EMA identique à TradingView (`ta.ema`) : amorçage par la SMA des `n` premières valeurs,
 * puis alpha = 2/(n+1). Les valeurs avant l'amorçage valent NaN. Les NaN en tête de série
 * (ex. MACD) sont ignorés : l'amorçage porte sur les `n` premières valeurs finies consécutives
 * (un NaN dans la fenêtre d'amorçage la redémarre). Une entrée NaN après l'amorçage donne NaN
 * en sortie (trou visible) sans casser la récurrence, qui reprend à la valeur suivante.
 */
export function ema(a: number[], n: number): number[] {
  const out: number[] = new Array<number>(a.length).fill(NaN);
  if (!(n >= 1) || !Number.isInteger(n)) return out;
  const k = 2 / (n + 1);
  let p = NaN;
  let run = 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const v = a[i]!;
    if (Number.isNaN(p)) {
      if (Number.isNaN(v)) {
        run = 0;
        sum = 0;
        continue;
      }
      sum += v;
      run++;
      if (run === n) {
        p = sum / n;
        out[i] = p;
      }
    } else if (!Number.isNaN(v)) {
      p = v * k + p * (1 - k);
      out[i] = p;
    }
  }
  return out;
}
