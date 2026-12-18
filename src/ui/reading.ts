/** « Lecture rapide » : une puce par indicateur, colorée selon le sens, glyphe ▲▼● en plus de la couleur. */
import type { CardId } from '@/core/types';
import { TONE_GLYPH, type Tone } from './format';
import { CARD_ORDER } from './biasbar';

export type ReadingData = Record<CardId, { text: string; sign: -1 | 0 | 1 }>;

export interface Reading {
  el: HTMLElement;
  update(r: ReadingData | null): void;
}

export function createReading(): Reading {
  const el = document.createElement('div');
  el.id = 'reading';
  el.setAttribute('role', 'list');
  el.setAttribute('aria-label', 'Lecture rapide');
  return {
    el,
    update(r) {
      if (!r) return el.replaceChildren();
      el.replaceChildren(
        ...CARD_ORDER.filter((id) => r[id]).map((id) => {
          const { text, sign } = r[id];
          const tone: Tone = sign > 0 ? 'up' : sign < 0 ? 'dn' : 'neu';
          const chip = document.createElement('span');
          chip.className = 'chip tone-' + tone;
          chip.setAttribute('role', 'listitem');
          const g = document.createElement('b');
          g.className = 'glyph';
          g.textContent = TONE_GLYPH[tone];
          chip.append(g, text);
          return chip;
        }),
      );
    },
  };
}
