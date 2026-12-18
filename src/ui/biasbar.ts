/** Zone de biais : bloc des notes (verdict du timeframe, 3 sous-scores, 8 notes) (la barre bear/neutre/bull a été retirée : redondante avec les notes). */
import type { BiasResult, CardId, ScoreResult, TF } from '@/core/types';
import { CARD_NAMES, FAMILY_NAMES, fmtSigned, renderStars, scoreAria, TONE_GLYPH, toneOfNet } from './format';

export const CARD_ORDER: CardId[] = ['price', 'book', 'funding', 'oi', 'ls', 'liq', 'basis', 'etf'];

export interface BiasView {
  tf: TF;
  bias: BiasResult | null;
  scores: Partial<Record<CardId, ScoreResult>>;
}

export interface BiasBar {
  el: HTMLElement;
  update(v: BiasView): void;
}

export function createBiasBar(): BiasBar {
  const el = document.createElement('div');
  el.id = 'biasMain';
  el.setAttribute('aria-label', 'Biais global');
  el.setAttribute('role', 'region');

  return {
    el,
    update({ tf, bias, scores }) {
      const notes = document.createElement('div');
      notes.className = 'notes';

      const vd = document.createElement('div');
      vd.className = 'vd';
      const bt = document.createElement('div');
      bt.className = 'bt';
      bt.textContent = `Biais ${tf}`;
      const bv = document.createElement('div');
      bv.className = 'bv';
      if (bias) {
        const tone = toneOfNet(bias.net);
        bv.className = 'bv tone-' + tone;
        bv.append(`${TONE_GLYPH[tone]} ${bias.verdict}`);
        const sm = document.createElement('small');
        sm.textContent = `${fmtSigned(bias.net)} / 100`;
        bv.append(sm);
      } else {
        bv.className = 'bv neu';
        bv.textContent = '…';
      }
      vd.append(bt, bv);

      const fams = document.createElement('div');
      fams.className = 'fams';
      for (const k of ['trend', 'pos', 'flow'] as const) {
        const d = document.createElement('div');
        d.append(FAMILY_NAMES[k]);
        const b = document.createElement('b');
        if (bias) {
          const tone = toneOfNet(bias.families[k].net);
          b.className = 'tone-' + tone;
          b.textContent = `${TONE_GLYPH[tone]} ${fmtSigned(bias.families[k].net)}`;
        } else b.textContent = '—';
        d.append(b);
        fams.append(d);
      }

      const grid = document.createElement('div');
      grid.className = 'ncards';
      for (const id of CARD_ORDER) {
        const s = scores[id]?.s ?? null;
        const cell = document.createElement('div');
        cell.title = scoreAria(CARD_NAMES[id], s);
        cell.append(CARD_NAMES[id]);
        const ns = document.createElement('span');
        ns.className = 'ns';
        ns.setAttribute('aria-label', scoreAria(CARD_NAMES[id], s));
        renderStars(ns, s);
        cell.append(ns);
        grid.append(cell);
      }
      notes.append(vd, fams, grid);

      el.replaceChildren(notes);
    },
  };
}
