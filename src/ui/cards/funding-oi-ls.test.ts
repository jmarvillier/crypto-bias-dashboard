// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { simSnapshot } from '@/data/sim';
import type { CardContext } from './card';
import { createFundingCard } from './funding';
import { createLsCard } from './ls';
import { createOiCard, readOiPrice } from './oi';

function ctxOf(over: Partial<CardContext['snapshot']> = {}): CardContext {
  const snapshot = { ...simSnapshot('BTC', '1h'), ...over };
  return {
    snapshot,
    cfg: {} as CardContext['cfg'],
    asset: 'BTC',
    tf: '1h',
    result: null,
    alert: false,
    patchConfig() {},
  };
}

beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never;
});

describe('cartes Funding / OI / L/S', () => {
  it('Funding : une ligne par bourse + moyenne + sources', () => {
    const c = createFundingCard(),
      body = document.createElement('div');
    c.mount(body);
    c.update(ctxOf());
    expect(body.querySelectorAll('.frow').length).toBe(ctxOf().snapshot.funding.length);
    expect(body.textContent).toContain('moyenne');
    expect(body.textContent).toContain('Bourses fournisseuses');
    expect(() => c.resize()).not.toThrow();
  });
  it('Funding : n/a sans donnée', () => {
    const c = createFundingCard(),
      body = document.createElement('div');
    c.mount(body);
    c.update(ctxOf({ funding: [], fundingHist: [] }));
    expect(body.querySelectorAll('.frow').length).toBe(0);
    expect((body.querySelector('.na') as HTMLElement).style.display).toBe('');
  });
  it('OI : lecture et variations', () => {
    const c = createOiCard(),
      body = document.createElement('div');
    c.mount(body);
    c.update(ctxOf());
    expect(body.textContent).toContain('Δ OI');
    expect(body.textContent).toContain('Lecture');
    c.update(ctxOf({ oi: [] }));
    expect((body.querySelector('.na') as HTMLElement).style.display).toBe('');
  });
  it('OI : les quatre cas', () => {
    expect(readOiPrice(0.02, 0.02, 0.01, 0.01)).toMatch(/Nouveaux longs/);
    expect(readOiPrice(-0.02, 0.02, 0.01, 0.01)).toMatch(/Nouveaux shorts/);
    expect(readOiPrice(0.02, -0.02, 0.01, 0.01)).toMatch(/squeeze/);
    expect(readOiPrice(-0.02, -0.02, 0.01, 0.01)).toMatch(/Capitulation/);
    expect(readOiPrice(0.001, 0.001, 0.01, 0.01)).toBe('Neutre');
  });
  it('L/S : stats et n/a', () => {
    const c = createLsCard(),
      body = document.createElement('div');
    c.mount(body);
    c.update(ctxOf());
    expect(body.textContent).toContain('ratio L/S');
    c.update(ctxOf({ ls: [] }));
    expect((body.querySelector('.na') as HTMLElement).style.display).toBe('');
    expect(body.querySelector('.stats')!.textContent).toBe('');
  });
});
