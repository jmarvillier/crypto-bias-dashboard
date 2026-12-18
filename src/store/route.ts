// STUB (unité 8) : routage par hash `#BTC-1h`.
import type { Asset, TF } from '@/core/types';
export function parseHash(_hash: string): { asset: Asset; tf: TF } | null {
  return null;
}
export function formatHash(asset: Asset, tf: TF): string {
  return `#${asset}-${tf}`;
}
