// Pivots D/W/M/Y (SPEC_TECHNIQUE §5.3) : niveaux de la période PRÉCÉDENTE complète, jusqu'à `cfg.max` périodes passées.
import { periodStart } from '@/core/time';
import type { PivotLevel, PivotPeriod } from '@/core/types';
import type { Config, Snapshot } from '@/store/types';

const PERIODS: PivotPeriod[] = ['D', 'W', 'M', 'Y'];
const LEVELS: PivotLevel[] = ['P', 'R1', 'S1', 'R2', 'S2', 'R3', 'S3', 'R4', 'S4', 'R5', 'S5'];
const DAY = 86400000;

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

/**
 * Segments de pivots : un par (période, niveau actif, période passée).
 * Les pivots de la période `s` valent de la fin de `s` jusqu'à la fin de la période suivante
 * (k=0 : de l'ouverture de la période courante jusqu'à `now`). Donnée manquante => rien, jamais inventé.
 */
export function pivotSegments(snapshot: Snapshot, cfg: Config): PivotSegment[] {
  const out: PivotSegment[] = [];
  if (!cfg.pivOn) return out;
  const max = Number.isFinite(cfg.max) ? Math.max(1, Math.min(5, Math.round(cfg.max))) : 1;
  const levels = LEVELS.filter((k) => cfg.lv[k]);
  const daily = snapshot.daily;
  if (!levels.length || !daily.length) return out;
  const firstT = daily[0]!.t;
  for (const p of PERIODS) {
    if (!cfg.piv[p].on) continue;
    const curStart = periodStart(snapshot.now, p);
    const groups = new Map<number, { H: number; L: number; C: number; t: number }>();
    for (const c of daily) {
      const s = periodStart(c.t, p);
      if (s >= curStart) continue; // période courante (en cours) exclue
      const g = groups.get(s);
      if (!g) groups.set(s, { H: c.h, L: c.l, C: c.c, t: c.t });
      else if (c.t >= g.t) {
        g.H = Math.max(g.H, c.h);
        g.L = Math.min(g.L, c.l);
        g.C = c.c;
        g.t = c.t;
      } else {
        g.H = Math.max(g.H, c.h);
        g.L = Math.min(g.L, c.l);
      }
    }
    // Périodes précédentes CONSÉCUTIVES et complètes (première et dernière journée présentes) ; on s'arrête au premier trou.
    let end = curStart;
    let segEnd = snapshot.now;
    for (let k = 0; k < max; k++) {
      const s = periodStart(end - 1, p);
      const g = groups.get(s);
      if (!g || s < firstT || g.t !== end - DAY) break;
      const lv = pivotLevels(g.H, g.L, g.C);
      const endT = segEnd;
      for (const level of levels)
        out.push({ period: p, level, price: lv[level], startT: end, endT, periodsAgo: k });
      segEnd = end;
      end = s;
    }
  }
  return out;
}
