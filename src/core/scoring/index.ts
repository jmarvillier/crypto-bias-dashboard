import type { CardId, ScoreResult, TF, BiasResult } from '@/core/types';
import type { Config, Snapshot } from '@/store/types';
import { computeAlerts } from './alerts';
import { computeBias } from './bias';
import { type ScoreDeps, defaultDeps } from './deps';
import { allRules, buildCtx } from './rules';
import { buildReading } from './reading';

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

export type { ScoreDeps } from './deps';
export { createAlertTracker, type AlertTracker } from './alerts';

/** Fonction pure. `deps` permet d'injecter les calculs (tests). */
export function scoreAll(
  snapshot: Snapshot,
  tf: TF,
  cfg: Config,
  deps: Partial<ScoreDeps> = {},
): ScoreOutput {
  const ctx = buildCtx(snapshot, tf, cfg, { ...defaultDeps, ...deps });
  const scores = allRules(ctx);
  const alertTexts = computeAlerts(ctx);
  const alerts = {} as Record<CardId, boolean>;
  for (const id of CARD_IDS) alerts[id] = alertTexts[id] !== undefined;
  return { scores, alerts, alertTexts, bias: computeBias(scores, tf), reading: buildReading(ctx, scores) };
}
