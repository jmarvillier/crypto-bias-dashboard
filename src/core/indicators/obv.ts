import type { Candle } from '@/core/types';

/** OBV : cumul signé du volume (0 sur la première bougie, inchangé si clôture identique). */
export function obv(c: Candle[]): number[] {
  const o: number[] = [];
  let acc = 0;
  c.forEach((k, i) => {
    if (i) acc += k.c > c[i - 1]!.c ? k.v : k.c < c[i - 1]!.c ? -k.v : 0;
    o.push(acc);
  });
  return o;
}
