// STUB (unité 1) : bornes de périodes UTC.
import type { PivotPeriod } from '@/core/types';
/** Début (ms UTC) de la période contenant `t` : D = 00:00 UTC, W = lundi 00:00 UTC, M = 1er du mois, Y = 1er janvier. */
export function periodStart(t: number, p: PivotPeriod): number {
  const d = new Date(t);
  const y = d.getUTCFullYear(),
    m = d.getUTCMonth(),
    day = d.getUTCDate();
  if (p === 'Y') return Date.UTC(y, 0, 1);
  if (p === 'M') return Date.UTC(y, m, 1);
  if (p === 'D') return Date.UTC(y, m, day);
  const dow = (d.getUTCDay() + 6) % 7; // lundi = 0
  return Date.UTC(y, m, day - dow);
}
