// STUB (unité 3) : renvoie des notes neutres. Garder les signatures.
import type { AlertEvent, Asset, BiasResult, CardId, ScoreResult, TF } from '@/core/types';
import type { Config, Snapshot } from '@/store/types';
export const CARD_IDS: CardId[] = ['price', 'book', 'funding', 'oi', 'ls', 'liq', 'basis', 'etf'];
export interface ScoreOutput {
  scores: Record<CardId, ScoreResult>;
  alerts: Record<CardId, boolean>;
  /** Texte d'alerte par carte (ex. « Funding extrême »), sans le préfixe de timeframe. */
  alertTexts: Partial<Record<CardId, string>>;
  bias: BiasResult;
  /** Phrases de la « lecture rapide » par carte. */
  reading: Record<CardId, { text: string; sign: -1 | 0 | 1 }>;
}
/** Fonction pure. `deps` permet d'injecter les calculs (tests). */
export function scoreAll(_snapshot: Snapshot, tf: TF, _cfg: Config): ScoreOutput {
  const neutral = (): ScoreResult => ({ s: 0, why: 'stub', inputs: {} });
  const scores = {} as Record<CardId, ScoreResult>;
  const alerts = {} as Record<CardId, boolean>;
  const reading = {} as ScoreOutput['reading'];
  for (const id of CARD_IDS) {
    scores[id] = neutral();
    alerts[id] = false;
    reading[id] = { text: id, sign: 0 };
  }
  const fam = { net: 0, bull: 0, bear: 0 };
  return {
    scores,
    alerts,
    alertTexts: {},
    reading,
    bias: {
      tf,
      bull: 0,
      bear: 0,
      neutral: 100,
      net: 0,
      verdict: 'Neutre',
      families: { trend: fam, pos: fam, flow: fam },
    },
  };
}
/** Détection de fronts faux→vrai par (actif, tf, carte) ; journal borné à 20. */
export interface AlertTracker {
  update(asset: Asset, tf: TF, out: ScoreOutput, now: number): AlertEvent[];
  /** Réinitialise l'état de front sans déclencher d'alerte (changement d'actif/tf). */
  reset(asset: Asset, tf: TF, out: ScoreOutput): void;
  log(): AlertEvent[];
}
export function createAlertTracker(): AlertTracker {
  return { update: () => [], reset: () => {}, log: () => [] };
}
