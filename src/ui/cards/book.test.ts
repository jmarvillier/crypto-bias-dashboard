// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { simSnapshot } from '@/data/sim';
import { createBookCard } from './book';
import type { CardContext } from './card';

function ctxFor(snapshot = simSnapshot('BTC', '1h')): CardContext {
  return { snapshot, cfg: {} as never, asset: 'BTC', tf: '1h', result: null, alert: false, patchConfig() {} };
}

describe('createBookCard', () => {
  it('rend 8+8 niveaux DOM et un spread', () => {
    const card = createBookCard();
    const body = document.createElement('div');
    card.mount(body);
    card.update(ctxFor());
    card.resize();
    expect(body.textContent).toContain('spread');
    expect(body.querySelectorAll('div[style*="grid-template-columns"]').length).toBe(16);
  });
  it('affiche un état vide sans carnet', () => {
    const card = createBookCard();
    const body = document.createElement('div');
    card.mount(body);
    const s = simSnapshot('BTC', '1h');
    s.book = { asks: [], bids: [] };
    card.update(ctxFor(s));
    expect(body.textContent).toContain('Carnet indisponible');
  });
});
