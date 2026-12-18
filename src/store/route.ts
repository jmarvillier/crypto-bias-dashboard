/** Routage par hash : `#BTC-1h` (ASCII uniquement). */
import { ASSET_LIST } from '@/config/assets';
import type { Asset, TF } from '@/core/types';

export const TF_LIST: TF[] = ['15m', '1h', '4h', '1D', '1W'];

export function parseHash(hash: string): { asset: Asset; tf: TF } | null {
  const m = /^#?([A-Za-z]{2,10})-(\d{1,2}[A-Za-z])$/.exec(hash.trim());
  if (!m) return null;
  const asset = m[1]!.toUpperCase() as Asset;
  const raw = m[2]!;
  const tf = TF_LIST.find((t) => t.toLowerCase() === raw.toLowerCase());
  if (!ASSET_LIST.includes(asset) || !tf) return null;
  return { asset, tf };
}

export function formatHash(asset: Asset, tf: TF): string {
  return `#${asset}-${tf}`;
}
