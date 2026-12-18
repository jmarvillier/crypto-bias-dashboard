// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { simSnapshot } from '@/data/sim';
import { defaultConfig } from '@/config/defaults';
import type { Asset, TF } from '@/core/types';
import type { CardContext } from './card';
import { createLiqCard, spanLabel, windowTitle } from './liq';
import { createBasisCard } from './basis';
import { createEtfCard } from './etf';
import { money } from '@/ui/charts/bars';

const ctx2d = new Proxy({}, { get: (_t, p) => (p === 'canvas' ? {} : () => undefined), set: () => true });

beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx2d) as never;
});

function mk(asset: Asset, tf: TF): CardContext {
  return {
    snapshot: simSnapshot(asset, tf, 1_700_000_000_000),
    cfg: defaultConfig(),
    asset,
    tf,
    result: null,
    alert: false,
    patchConfig() {},
  };
}

describe('helpers', () => {
  it('money / spanLabel / windowTitle', () => {
    expect(money(2.5e9)).toBe('2.50 Md$');
    expect(money(3.2e6)).toBe('3.2 M$');
    expect(money(-45_000)).toBe('-45 k$');
    expect(spanLabel(24)).toBe('24 h');
    expect(windowTitle('1h')).toBe('Liquidations 24 h');
    expect(windowTitle('4h')).toBe('Liquidations 4 j');
  });
});

describe('cartes', () => {
  it('Liquidations : flux de 6 lignes, titre dynamique', () => {
    const c = createLiqCard();
    const body = document.createElement('div');
    c.mount(body);
    c.update(mk('BTC', '1h'));
    expect(body.querySelectorAll('.feed > div')).toHaveLength(6);
    expect(c.title).toBe('Liquidations 24 h');
    c.update(mk('BTC', '1D'));
    expect(c.title).toBe('Liquidations 24 j');
    c.resize();
    expect(c.info).toMatch(/liquidations/i);
  });
  it('Liquidations : mention « depuis » si historique court, n/a si vide', () => {
    const c = createLiqCard();
    const body = document.createElement('div');
    c.mount(body);
    const x = mk('BTC', '1h');
    x.snapshot.liqBuckets = x.snapshot.liqBuckets.slice(-10);
    c.update(x);
    expect(body.textContent).toMatch(/depuis \d\d:\d\d/);
    x.snapshot.liqBuckets = [];
    x.snapshot.liqFeed = [];
    c.update(x);
    expect(body.textContent).toContain('n/a');
  });
  it('Basis : valeurs ou n/a', () => {
    const c = createBasisCard();
    const body = document.createElement('div');
    c.mount(body);
    c.update(mk('ETH', '4h'));
    expect(body.textContent).toContain('basis perp/spot');
    const x = mk('ETH', '4h');
    x.snapshot.basis = [];
    x.snapshot.basisSpread = [];
    c.update(x);
    expect(body.textContent).toContain('n/a');
  });
  it('ETF : BTC avec badge J-1, SOL en n/a', () => {
    const c = createEtfCard();
    const body = document.createElement('div');
    c.mount(body);
    c.update(mk('BTC', '1h'));
    expect(body.textContent).toContain('J-1');
    expect(body.querySelector('.na')).toBeNull();
    c.update(mk('SOL', '1h'));
    expect(body.querySelector('.na')?.textContent).toContain('SOL');
    c.update(mk('BTC', '1W'));
    expect(body.textContent).toContain('hebdomadaire');
    expect(body.querySelector('.na')).toBeNull();
  });
});
