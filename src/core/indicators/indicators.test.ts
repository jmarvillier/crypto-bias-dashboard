import { describe, expect, it } from 'vitest';
import type { Candle } from '@/core/types';
import { atr, divergences, ema, hvp, macd, obv, sma, waveTrend } from './index';

const k = (c: number, v = 10, h = c + 1, l = c - 1): Candle => ({ t: 0, o: c, h, l, c, v, closed: true });

describe('sma', () => {
  it('NaN avant n puis moyenne glissante', () => {
    const r = sma([1, 2, 3, 4], 2);
    expect(r[0]).toBeNaN();
    expect(r.slice(1)).toEqual([1.5, 2.5, 3.5]);
  });
  it('série courte, n invalide, NaN dans la fenêtre', () => {
    expect(sma([1], 3)[0]).toBeNaN();
    expect(sma([1, 2], 0).every(Number.isNaN)).toBe(true);
    const r = sma([NaN, 1, 2, 3], 2);
    expect(r[1]).toBeNaN();
    expect(r[2]).toBe(1.5);
    expect(r[3]).toBe(2.5);
  });
});

describe('ema', () => {
  it('amorçage SMA puis alpha=2/(n+1)', () => {
    const r = ema([1, 2, 3, 4, 5], 3);
    expect(r[0]).toBeNaN();
    expect(r[1]).toBeNaN();
    expect(r[2]).toBe(2);
    expect(r[3]).toBe(3);
    expect(r[4]).toBe(4);
  });
  it('redémarre l’amorçage après un NaN, n non entier', () => {
    const r = ema([1, 2, NaN, 4, 5, 6], 3);
    expect(r[4]).toBeNaN();
    expect(r[5]).toBe(5);
    expect(ema([1, 2, 3], 2.5).every(Number.isNaN)).toBe(true);
    expect(sma([1, Infinity, 2, 3], 2)[3]).toBe(2.5);
  });
  it('série plus courte que n, n invalide', () => {
    expect(ema([1, 2], 3).every(Number.isNaN)).toBe(true);
    expect(ema([], 3)).toEqual([]);
    expect(ema([1, 2], 0).every(Number.isNaN)).toBe(true);
  });
  it('ignore les NaN de tête et conserve la valeur sur NaN intermédiaire', () => {
    const r = ema([NaN, 1, 2, 3, NaN, 5], 3);
    expect(r[3]).toBe(2);
    expect(r[4]).toBeNaN();
    expect(r[5]).toBe(3.5);
  });
});

describe('atr', () => {
  it('moyenne simple de H-L', () => {
    const c = [k(10), k(10), k(10)];
    expect(atr(c, 2)[0]).toBeNaN();
    expect(atr(c, 2)[2]).toBe(2);
  });
  it('option Wilder', () => {
    const c = [k(10), k(20), k(20)];
    const r = atr(c, 2, true);
    expect(r[0]).toBeNaN();
    expect(r[1]).toBeCloseTo((2 + 11) / 2);
    expect(r[2]).toBeCloseTo((6.5 + 2) / 2);
    expect(atr([k(1)], 14, true)[0]).toBeNaN();
  });
});

describe('macd', () => {
  it('cohérence et NaN d’amorçage', () => {
    const closes = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 3) * 5 + i * 0.2);
    const r = macd(closes);
    expect(r.macd[24]).toBeNaN();
    expect(Number.isFinite(r.macd[25]!)).toBe(true);
    expect(r.signal[32]).toBeNaN();
    expect(Number.isFinite(r.signal[33]!)).toBe(true);
    expect(r.hist[40]).toBeCloseTo(r.macd[40]! - r.signal[40]!);
  });
});

describe('obv', () => {
  it('cumul signé', () => {
    expect(obv([k(1, 5), k(2, 3), k(2, 7), k(1, 2)])).toEqual([0, 3, 3, 1]);
    expect(obv([])).toEqual([]);
  });
});

describe('waveTrend', () => {
  it('série plate : 0 après amorçage', () => {
    const r = waveTrend(Array(60).fill(5));
    expect(r.wt1[59]).toBe(0);
    expect(r.wt2[59]).toBe(0);
    expect(r.wt1[10]).toBeNaN();
  });
  it('tendance haussière : wt1 > 0, longueurs conservées', () => {
    const v = Array.from({ length: 80 }, (_, i) => 100 + i + (i % 2));
    const r = waveTrend(v);
    expect(r.wt1).toHaveLength(80);
    expect(r.wt1[79]!).toBeGreaterThan(0);
    expect(r.wt2[79]).toBeCloseTo((r.wt1[76]! + r.wt1[77]! + r.wt1[78]! + r.wt1[79]!) / 4);
  });
  it('série trop courte', () => {
    expect(waveTrend([1, 2, 3]).wt1.every(Number.isNaN)).toBe(true);
  });
});

describe('hvp', () => {
  it('bas quand la volatilité se comprime après une période agitée', () => {
    const c: Candle[] = [];
    let p = 100;
    for (let i = 0; i < 150; i++) {
      p *= i < 120 ? (i % 2 ? 1.03 : 0.97) : i % 2 ? 1.001 : 0.999;
      c.push(k(p));
    }
    const r = hvp(c, 21, 365, 60);
    expect(r[30]).toBeNaN();
    expect(r[149]!).toBeLessThan(20);
  });
});

describe('divergences', () => {
  const mk = (hs: number[]): Candle[] => hs.map((h) => k(h, 10, h, h - 1));
  it('baissière : plus haut plus haut du prix, sommet indicateur plus bas', () => {
    const h = [1, 2, 3, 10, 3, 2, 1, 2, 3, 12, 3, 2, 1];
    const ind = [0, 0, 0, 8, 0, 0, 0, 0, 0, 5, 0, 0, 0];
    const d = divergences(mk(h), ind, { k: 2, tol: 0, minGap: 3 });
    expect(d.filter((x) => x.kind === 'bear')).toEqual([{ kind: 'bear', p1: 3, p2: 9, i1: 3, i2: 9 }]);
  });
  it('rien si l’indicateur confirme', () => {
    const h = [1, 2, 3, 10, 3, 2, 1, 2, 3, 12, 3, 2, 1];
    const ind = [0, 0, 0, 5, 0, 0, 0, 0, 0, 8, 0, 0, 0];
    expect(divergences(mk(h), ind, { k: 2, tol: 0, minGap: 3 }).filter((x) => x.kind === 'bear')).toEqual([]);
  });
});
