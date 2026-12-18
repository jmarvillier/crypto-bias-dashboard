// STUB (unité 4) : cache IndexedDB des bougies par (actif, TF).
import type { Candle } from '@/core/types';
export interface CandleCache {
  get(key: string): Promise<Candle[] | undefined>;
  put(key: string, candles: Candle[]): Promise<void>;
}
export function openCandleCache(): CandleCache {
  return { get: async () => undefined, put: async () => {} };
}
