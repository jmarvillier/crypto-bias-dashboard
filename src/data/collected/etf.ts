// STUB (unité 8) : lecture du JSON statique ETF (branche `data` / site). `null` = n/a ou périmé.
import type { Asset } from '@/core/types';
export async function loadEtfFlows(
  _asset: Asset,
  _signal?: AbortSignal,
): Promise<{ flows: number[]; updatedAt: number } | null> {
  return null;
}
