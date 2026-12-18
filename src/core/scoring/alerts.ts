import type { CardId, Asset, AlertEvent, TF } from '@/core/types';
import { etfNormal, thresholds } from '@/config/thresholds';
import { type Ctx, etfWeek, money } from './rules';
import type { ScoreOutput } from './index';

const pct = (v: number, d = 1): string => (v > 0 ? '+' : '') + v.toFixed(d) + '%';

/** Texte d'alerte par carte (sans préfixe de TF), absent = pas d'alerte. */
export function computeAlerts(ctx: Ctx): Partial<Record<CardId, string>> {
  const th = thresholds[ctx.tf];
  const { snapshot: S } = ctx;
  const C = S.candles;
  const n = C.length;
  const A: Partial<Record<CardId, string>> = {};

  let cross = false;
  for (let i = Math.max(1, n - th.breakoutBars); i < n; i++) {
    const hi = ctx.nhi[i]!,
      lo = ctx.nlo[i]!,
      ph = ctx.nhi[i - 1]!,
      pl = ctx.nlo[i - 1]!,
      c = C[i]!.c,
      pc = C[i - 1]!.c;
    if ((pc <= ph && c > hi) || (pc >= pl && c < lo)) cross = true;
  }
  if (cross) A.price = 'Cassure du tunnel 144/169/233';

  if (ctx.fundAvg !== null && Math.abs(ctx.fundAvg) > th.fundAlert)
    A.funding = `Funding extrême (${ctx.fundAvg.toFixed(3)}%)`;
  if (ctx.oiCh !== null && Math.abs(ctx.oiCh) > th.oiAlert * th.oiScale)
    A.oi = `OI ${pct(ctx.oiCh * 100)} sur ${th.oiBars} bougies`;
  if (ctx.wt !== null && Math.abs(ctx.wt) > th.wtAlert) A.ls = `WaveTrend extrême (${ctx.wt.toFixed(0)})`;

  // Flux : plus récente en dernier ; on teste toute liquidation récente, pas seulement la dernière.
  const f = [...S.liqFeed]
    .reverse()
    .find((x) => S.now - x.t < th.liqAlertMs && x.usd > S.oiTotal * th.liqAlertOi);
  if (f) A.liq = `Grosse liquidation ${money(f.usd)} (${f.side === 'long' ? 'long' : 'short'})`;

  if (ctx.basis !== null && Math.abs(ctx.basis) > th.basisAlert) A.basis = `Basis ${ctx.basis.toFixed(3)}%`;

  if (S.etf && S.etf.length) {
    const day = S.etf[S.etf.length - 1]! / 1e6;
    if (Math.abs(day) > (etfNormal[S.asset] / 1e6) * etfWeek(ctx.tf) * th.etfAlertMult)
      A.etf = `Flux ETF ${day.toFixed(0)} M$`;
  }

  const last = C[n - 1]?.c;
  if (
    last &&
    S.walls.some((w) => w.endT === undefined && w.z > th.wallZ && Math.abs(w.price / last - 1) < th.wallDist)
  )
    A.book = `Gros mur à moins de ${(th.wallDist * 100).toFixed(2).replace('.', ',')} % du prix`;
  return A;
}

/** Détection de fronts faux→vrai par (actif, tf, carte) ; journal borné. */
export interface AlertTracker {
  update(asset: Asset, tf: TF, out: ScoreOutput, now: number): AlertEvent[];
  /** Réinitialise l'état de front sans déclencher d'alerte (changement d'actif/tf). */
  reset(asset: Asset, tf: TF, out: ScoreOutput): void;
  log(): AlertEvent[];
}

const CARDS: CardId[] = ['price', 'book', 'funding', 'oi', 'ls', 'liq', 'basis', 'etf'];

export function createAlertTracker(): AlertTracker {
  const state = new Map<string, boolean>();
  let journal: AlertEvent[] = [];
  const key = (a: Asset, tf: TF, c: CardId): string => `${a}|${tf}|${c}`;
  return {
    update(asset, tf, out, now) {
      const fresh: AlertEvent[] = [];
      for (const card of CARDS) {
        const k = key(asset, tf, card);
        const on = !!out.alerts[card];
        const prev = state.get(k);
        // Première observation : état initial silencieux (comme le prototype).
        if (on && prev === false) {
          fresh.push({ t: now, asset, tf, card, text: `${tf} · ${out.alertTexts[card] ?? ''}` });
        }
        state.set(k, on);
      }
      if (fresh.length)
        journal = [...fresh.slice().reverse(), ...journal].slice(0, thresholds[tf].alertLogMax);
      return fresh;
    },
    reset(asset, tf, out) {
      for (const card of CARDS) state.set(key(asset, tf, card), !!out.alerts[card]);
    },
    log: () => journal.slice(),
  };
}
