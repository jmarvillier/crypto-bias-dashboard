import { describe, expect, it } from 'vitest';
import { drawLineChart, drawOscillator, formatMoney, formatPct, spanLabel } from './lines';

function fakeCtx(): { ctx: CanvasRenderingContext2D; calls: string[] } {
  const calls: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => void calls.push(`${k}(${a.join(',')})`)),
    set: (t, k: string, v) => ((t[k] = v), true),
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

describe('lines', () => {
  it('trace une courbe avec aire', () => {
    const { ctx, calls } = fakeCtx();
    drawLineChart(ctx, 300, 120, [{ d: [1, 2, 3, 2], color: '#fff', fill: 'rgba(0,0,0,.1)' }], {
      zero: true,
    });
    expect(calls.filter((c) => c.startsWith('lineTo')).length).toBeGreaterThan(3);
    expect(calls).toContain('fill()');
  });
  it('ne plante pas sur des données vides ou plates', () => {
    const { ctx } = fakeCtx();
    expect(() => drawLineChart(ctx, 300, 120, [{ d: [], color: '#fff' }])).not.toThrow();
    expect(() => drawLineChart(ctx, 300, 120, [{ d: [5, 5, 5], color: '#fff' }])).not.toThrow();
  });
  it('oscillateur : marque les croisements', () => {
    const { ctx, calls } = fakeCtx();
    drawOscillator(ctx, 300, 120, [1, 2, -1, -2], [0, 0, 0, 0]);
    expect(calls.filter((c) => c.startsWith('arc')).length).toBe(1);
  });
  it('formats', () => {
    expect(formatMoney(2.5e9)).toBe('$2.50 Md');
    expect(formatPct(-1.234)).toBe('-1.23 %');
    expect(spanLabel(0.5)).toBe('30 min');
    expect(spanLabel(24)).toBe('24 h');
  });
});
