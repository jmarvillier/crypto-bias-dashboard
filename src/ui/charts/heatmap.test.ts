import { describe, expect, it } from 'vitest';
import type { Wall } from '@/core/types';
import { simSnapshot } from '@/data/sim';
import { fmtDuration, hitTest, priceRange, wallInfo } from './heatmap';

describe('heatmap', () => {
  it('priceRange couvre les 80 dernières bougies avec marge', () => {
    const s = simSnapshot('BTC', '1h');
    const r = priceRange(s.candles)!;
    const w = s.candles.slice(-80);
    expect(r.lo).toBeLessThan(Math.min(...w.map((c) => c.l)));
    expect(r.hi).toBeGreaterThan(Math.max(...w.map((c) => c.h)));
    expect(priceRange([])).toBeNull();
  });
  it('fmtDuration', () => {
    expect(fmtDuration(30 * 60000)).toBe('30 min');
    expect(fmtDuration(5 * 3600000)).toBe('5 h');
    expect(fmtDuration(72 * 3600000)).toBe('3 j');
  });
  it('wallInfo : côté, taille M$, distance', () => {
    const w: Wall = { side: 'ask', price: 101, usd: 12.5e6, startT: 0, venue: 'OKX', touched: false, z: 0.5 };
    const i = wallInfo(w, 100, 3600000);
    expect(i.isAsk).toBe(true);
    expect(i.sizeM).toBeCloseTo(12.5);
    expect(i.dist).toBeCloseTo(1);
    expect(i.age).toBe('1 h');
  });
  it('hitTest choisit le mur le plus proche', () => {
    const w = (p: number): Wall => ({
      side: 'bid',
      price: p,
      usd: 1,
      startT: 0,
      venue: 'OKX',
      touched: false,
      z: 0.5,
    });
    const hits = [
      { wall: w(1), x0: 0, x1: 100, y: 50, th: 2 },
      { wall: w(2), x0: 0, x1: 100, y: 54, th: 2 },
    ];
    expect(hitTest(hits, 10, 55)?.wall.price).toBe(2);
    expect(hitTest(hits, 10, 200)).toBeNull();
    expect(hitTest(hits, 300, 50)).toBeNull();
  });
});
