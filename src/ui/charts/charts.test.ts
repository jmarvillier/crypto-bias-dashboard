import { describe, expect, it } from 'vitest';
import type { Candle, Tunnel } from '@/core/types';
import { defaultConfig } from '@/config/defaults';
import type { PivotSegment } from '@/core/pivots';
import { makeGeo, priceRange } from './candles';
import { drawNotReady, drawOffScreen, drawTunnels, tunnelArrow, tunnelExtent } from './tunnels';
import { drawPivots, pivotExtent, timeToIndex, visibleSegments } from './pivots';

/** Faux contexte 2D enregistrant les appels. */
function fakeCtx() {
  const calls: { fn: string; args: unknown[] }[] = [];
  const proxy = new Proxy({} as Record<string, unknown>, {
    get(_t, k: string) {
      return (...args: unknown[]) => {
        calls.push({ fn: k, args });
      };
    },
    set() {
      return true;
    },
  });
  return { x: proxy as unknown as CanvasRenderingContext2D, calls };
}
const candles = (n: number): Candle[] =>
  Array.from({ length: n }, (_, i) => ({
    t: i * 3600000,
    o: 100,
    h: 110,
    l: 90,
    c: 100 + (i % 3),
    v: 5,
    closed: true,
  }));
const tun = (n: number, mid: number, ready = true): Tunnel => ({
  tf: '1h',
  lo: Array(n).fill(mid - 1),
  mid: Array(n).fill(mid),
  hi: Array(n).fill(mid + 1),
  ready,
});

describe('tunnels', () => {
  it('flèches ▲ ▼ ◆, vide si non prêt', () => {
    expect(tunnelArrow(tun(5, 100), 120, 5)).toBe('▲');
    expect(tunnelArrow(tun(5, 100), 80, 5)).toBe('▼');
    expect(tunnelArrow(tun(5, 100), 100, 5)).toBe('◆');
    expect(tunnelArrow(tun(5, 100, false), 100, 5)).toBe('');
    expect(tunnelArrow(null, 100, 5)).toBe('');
  });
  it('ne trace jamais un tunnel ready:false et le signale', () => {
    const cfg = defaultConfig();
    const { x, calls } = fakeCtx();
    const g = makeGeo(400, 300, 5, 150, 80, 120);
    const r = drawTunnels(x, g, [tun(5, 100, false), null, null, null, null, null], cfg);
    expect(r.notReady).toEqual(['3m tunnel : historique insuffisant']);
    expect(calls.some((c) => c.fn === 'fill' || c.fn === 'stroke')).toBe(false);
    drawNotReady(x, g, r.notReady);
    expect(calls.some((c) => c.fn === 'fillText')).toBe(true);
  });
  it('trace fond + 3 courbes et liste les tunnels hors écran', () => {
    const cfg = defaultConfig();
    const { x, calls } = fakeCtx();
    const g = makeGeo(400, 300, 5, 150, 80, 120);
    const r = drawTunnels(x, g, [tun(5, 100), tun(5, 500), tun(5, 10), null, null, null], cfg);
    expect(calls.filter((c) => c.fn === 'fill').length).toBe(3);
    expect(calls.filter((c) => c.fn === 'stroke').length).toBe(9);
    expect(r.off.up.map((o) => o.price)).toEqual([500]);
    expect(r.off.dn.map((o) => o.price)).toEqual([10]);
    const f = fakeCtx();
    drawOffScreen(f.x, g, r.off);
    expect(f.calls.filter((c) => c.fn === 'fillText').length).toBe(2);
    expect(tunnelExtent([tun(5, 100), tun(5, 3, false)], 5)).toEqual([99, 101]);
  });
});

describe('pivots', () => {
  const seg = (price: number, periodsAgo = 0): PivotSegment => ({
    period: 'D',
    level: 'P',
    price,
    startT: 2 * 3600000,
    endT: 99 * 3600000,
    periodsAgo,
  });
  it('filtre selon la config et liste les niveaux hors zone', () => {
    const cfg = defaultConfig();
    expect(visibleSegments([seg(100)], { ...cfg, pivOn: false })).toEqual([]);
    expect(visibleSegments([seg(100), seg(100, 1)], cfg)).toHaveLength(1);
    const C = candles(10);
    const g = makeGeo(400, 300, 10, 150, 80, 120);
    const { x, calls } = fakeCtx();
    const off = drawPivots(x, g, [seg(100), seg(500), seg(1), seg(900, 1)], cfg, C, 3600000);
    expect(off.up.map((o) => o.price)).toEqual([500]);
    expect(off.dn.map((o) => o.price)).toEqual([1]);
    expect(calls.filter((c) => c.fn === 'stroke')).toHaveLength(1);
    expect(calls.filter((c) => c.fn === 'fillText')).toHaveLength(1); // nom seul par défaut
    expect(pivotExtent([seg(100), seg(900, 1)])).toEqual([100]);
    expect(timeToIndex(9 * 3600000, C, 3600000)).toBe(9);
  });
});

describe('candles', () => {
  it('priceRange applique la marge et l’autoscale', () => {
    const C = candles(5);
    const [lo, hi] = priceRange(C, 0, 5);
    expect(lo).toBeCloseTo(90 - 20 * 0.07);
    expect(hi).toBeCloseTo(110 + 20 * 0.07);
    expect(priceRange(C, 0, 5, [200])[1]).toBeGreaterThan(200);
  });
});

describe('fenêtre déplaçable / zoomable', () => {
  it('makeGeo : marge à droite et fenêtre reculée', () => {
    const g = makeGeo(458, 300, 300, 100, 0, 1, 312);
    expect(g.s).toBe(212);
    expect(g.end).toBe(300);
    expect(g.X(299)).toBeLessThan(g.pw); // marge vide : la dernière bougie ne touche pas l'axe
    const back = makeGeo(458, 300, 300, 100, 0, 1, 150);
    expect(back.s).toBe(50);
    expect(back.end).toBe(150);
  });
  it('tunnelExtent : limité à la fenêtre visible', () => {
    const z = tun(5, 100);
    expect(tunnelExtent([z], 5, 3, 5)).toEqual([99, 101, 99, 101]);
  });
});
