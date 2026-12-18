import type { PivotPeriod } from '@/core/types';

/** Début (ms UTC) de la période contenant `t` : D = 00:00 UTC, W = lundi 00:00 UTC, M = 1er du mois, Y = 1er janvier. */
export function periodStart(t: number, p: PivotPeriod): number {
  const d = new Date(t);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const day = d.getUTCDate();
  if (p === 'Y') return Date.UTC(y, 0, 1);
  if (p === 'M') return Date.UTC(y, m, 1);
  if (p === 'D') return Date.UTC(y, m, day);
  const dow = (d.getUTCDay() + 6) % 7; // lundi = 0
  return Date.UTC(y, m, day - dow);
}

/** Début (ms UTC) de la période suivante (= fin exclusive de celle contenant `t`). */
export function periodEnd(t: number, p: PivotPeriod): number {
  const s = new Date(periodStart(t, p));
  const y = s.getUTCFullYear();
  const m = s.getUTCMonth();
  const day = s.getUTCDate();
  if (p === 'Y') return Date.UTC(y + 1, 0, 1);
  if (p === 'M') return Date.UTC(y, m + 1, 1);
  if (p === 'D') return Date.UTC(y, m, day + 1);
  return Date.UTC(y, m, day + 7);
}

/** Début de la période précédant celle qui contient `t`. */
export function previousPeriod(t: number, p: PivotPeriod): number {
  return periodStart(periodStart(t, p) - 1, p);
}
