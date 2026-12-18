import { ema, atr, macd, waveTrend } from '@/core/indicators';
import { buildTunnels } from '@/core/vegas';

/** Calculs injectables (tests) ; par défaut ceux de `core/indicators` et `core/vegas`. */
export interface ScoreDeps {
  ema: typeof ema;
  atr: typeof atr;
  macd: typeof macd;
  waveTrend: typeof waveTrend;
  buildTunnels: typeof buildTunnels;
}

export const defaultDeps: ScoreDeps = { ema, atr, macd, waveTrend, buildTunnels };
