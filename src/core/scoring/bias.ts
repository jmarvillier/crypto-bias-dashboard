import type { BiasResult, CardId, ScoreResult, TF, VerdictLabel } from '@/core/types';
import { thresholds } from '@/config/thresholds';

export const FAMILIES: Record<'trend' | 'pos' | 'flow', CardId[]> = {
  trend: ['price'],
  pos: ['funding', 'oi', 'ls', 'basis'],
  flow: ['liq', 'etf', 'book'],
};

export function verdictOf(net: number, tf: TF): VerdictLabel {
  const th = thresholds[tf];
  return net >= th.verdictStrongBull
    ? 'Haussier fort'
    : net >= th.verdictBull
      ? 'Haussier'
      : net > th.verdictBear
        ? 'Neutre'
        : net > th.verdictStrongBear
          ? 'Baissier'
          : 'Baissier fort';
}

export function computeBias(scores: Record<CardId, ScoreResult>, tf: TF): BiasResult {
  const th = thresholds[tf];
  const families = {} as BiasResult['families'];
  let B = 0,
    Be = 0,
    nf = 0;
  for (const id of Object.keys(FAMILIES) as (keyof typeof FAMILIES)[]) {
    let ws = 0,
      b = 0,
      r = 0;
    for (const k of FAMILIES[id]) {
      const s = scores[k].s;
      if (s === null) continue;
      const w = k === 'book' ? th.bookWeight : 1;
      ws += w;
      b += w * Math.max(s, 0);
      r += w * Math.max(-s, 0);
    }
    if (ws === 0) {
      families[id] = { net: 0, bull: 0, bear: 0 };
      continue;
    }
    const bull = (b / ws / 5) * 100,
      bear = (r / ws / 5) * 100;
    families[id] = { net: bull - bear, bull, bear };
    B += bull;
    Be += bear;
    nf++;
  }
  const bull = nf ? B / nf : 0,
    bear = nf ? Be / nf : 0,
    net = bull - bear;
  return { tf, bull, bear, neutral: 100 - bull - bear, net, verdict: verdictOf(net, tf), families };
}
