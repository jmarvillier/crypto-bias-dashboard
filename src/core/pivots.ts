// STUB (unité 2) : garder les exports (types + fonctions), les cartes en dépendent.
import type { PivotLevel, PivotPeriod } from '@/core/types';
import type { Config, Snapshot } from '@/store/types';
export interface PivotSegment {
  period: PivotPeriod;
  level: PivotLevel;
  price: number;
  /** Début / fin du segment (ms UTC) : la période COURANTE pour les pivots de la précédente. */
  startT: number;
  endT: number;
  /** 0 = pivots de la dernière période complète ; 1 = celle d'avant… */
  periodsAgo: number;
}
export function pivotLevels(H: number, L: number, C: number): Record<PivotLevel, number> {
  const P = (H + L + C) / 3;
  return {
    P,
    R1: 2 * P - L,
    S1: 2 * P - H,
    R2: P + (H - L),
    S2: P - (H - L),
    R3: H + 2 * (P - L),
    S3: L - 2 * (H - P),
    R4: H + 3 * (P - L),
    S4: L - 3 * (H - P),
    R5: H + 4 * (P - L),
    S5: L - 4 * (H - P),
  };
}
export function pivotSegments(_snapshot: Snapshot, _cfg: Config): PivotSegment[] {
  return [];
}
