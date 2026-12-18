/**
 * Lissage de l'affichage du biais (pur, sans DOM ni réseau).
 * Les notes issues de flux rapides (carnet, liquidations, prix/basis en direct) oscillaient à chaque seconde et
 * faisaient basculer le verdict. On applique donc :
 *  1. une moyenne mobile exponentielle (constante de temps par carte) sur ces notes seulement ;
 *  2. une hystérésis sur le verdict : on ne change de verdict que si le score dépasse nettement la frontière.
 * Les notes lentes (funding, OI, L/S, ETF) restent brutes.
 */
import { thresholds } from '@/config/thresholds';
import type { CardId, ScoreResult, TF, VerdictLabel } from '@/core/types';
import { computeBias, verdictOf } from './bias';
import type { ScoreOutput } from './index';

/** Constantes de temps (ms) des notes lissées. */
export const SMOOTH_TAU_MS: Partial<Record<CardId, number>> = {
  book: 60_000,
  liq: 30_000,
  price: 20_000,
  basis: 20_000,
};
/** Marge d'hystérésis du verdict, en points de score (/100). */
export const VERDICT_HYSTERESIS = 4;

function band(label: VerdictLabel, tf: TF): [number, number] {
  const t = thresholds[tf];
  switch (label) {
    case 'Haussier fort':
      return [t.verdictStrongBull, Infinity];
    case 'Haussier':
      return [t.verdictBull, t.verdictStrongBull];
    case 'Neutre':
      return [t.verdictBear, t.verdictBull];
    case 'Baissier':
      return [t.verdictStrongBear, t.verdictBear];
    default:
      return [-Infinity, t.verdictStrongBear];
  }
}

export interface Smoother {
  /** Repart de zéro (changement d'actif ou de timeframe). */
  reset(): void;
  apply(out: ScoreOutput, tf: TF, now: number): ScoreOutput;
}

export function createSmoother(): Smoother {
  let ema: Partial<Record<CardId, number>> = {};
  let lastT: number | null = null;
  let verdict: VerdictLabel | null = null;

  return {
    reset() {
      ema = {};
      lastT = null;
      verdict = null;
    },
    apply(out, tf, now) {
      const dt = lastT === null ? 0 : Math.max(0, now - lastT);
      lastT = now;
      const scores = { ...out.scores };
      for (const id of Object.keys(SMOOTH_TAU_MS) as CardId[]) {
        const r: ScoreResult | undefined = out.scores[id];
        if (!r || r.s === null) {
          delete ema[id];
          continue;
        }
        const prev = ema[id];
        const tau = SMOOTH_TAU_MS[id]!;
        const next = prev === undefined ? r.s : prev + (1 - Math.exp(-dt / tau)) * (r.s - prev);
        ema[id] = next;
        scores[id] = { ...r, s: next };
      }
      const bias = computeBias(scores, tf);
      const candidate = verdictOf(bias.net, tf);
      if (verdict !== null && candidate !== verdict) {
        const [lo, hi] = band(verdict, tf);
        if (bias.net > lo - VERDICT_HYSTERESIS && bias.net < hi + VERDICT_HYSTERESIS) bias.verdict = verdict;
      }
      verdict = bias.verdict;
      return { ...out, scores, bias };
    },
  };
}
