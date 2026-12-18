import { describe, expect, it } from 'vitest';
import { BOOK_WINDOW, bookWindow, bucketBook, deepCoverage, heatHalfSpan, niceStep, windowSums, type DeepBook } from './book';

/** Carnet synthétique : prix 100 000, un niveau tous les 1 $ sur ±`span` $, `usd` par niveau. */
function mk(span: number, usd = 1000): DeepBook {
  const asks = Array.from({ length: span }, (_, i) => ({ price: 100_000.5 + i, usd }));
  const bids = Array.from({ length: span }, (_, i) => ({ price: 99_999.5 - i, usd }));
  return { asks, bids, t: 0 };
}

describe('carnet profond', () => {
  it('niceStep arrondit à 1-2-5 × 10^k', () => {
    expect(niceStep(0.7)).toBe(1);
    expect(niceStep(1.3)).toBe(2);
    expect(niceStep(3.2)).toBe(5);
    expect(niceStep(6)).toBe(10);
    expect(niceStep(0)).toBe(1);
  });
  it('couverture = côté le moins profond ; fenêtre plafonnée par la couverture', () => {
    const d = mk(300); // ±300 $ ≈ 0,3 %
    expect(deepCoverage(d)).toBeGreaterThan(0.0029);
    expect(deepCoverage(d)).toBeLessThan(0.0031);
    expect(bookWindow(d, '15m')).toBe(BOOK_WINDOW['15m']); // 0,2 % < 0,3 %
    expect(bookWindow(d, '1W')).toBe(deepCoverage(d)); // 3 % plafonné à 0,3 %
  });
  it('la fenêtre grandit avec le timeframe (à profondeur suffisante)', () => {
    const d = mk(5000);
    const w = (['15m', '1h', '4h', '1D', '1W'] as const).map((tf) => bookWindow(d, tf));
    expect([...w].sort((a, b) => a - b)).toEqual(w);
  });
  it('windowSums ne compte que la fenêtre', () => {
    const d = mk(5000);
    const s = windowSums(d, '15m')!; // ±0,2 % ≈ ±200 $
    expect(s.A).toBeGreaterThan(190 * 1000);
    expect(s.A).toBeLessThan(210 * 1000);
    expect(s.A).toBe(s.B);
  });
  it('bucketBook regroupe par tranches rondes, du plus proche au plus loin', () => {
    const d = mk(5000);
    const b = bucketBook(d, '1h', 24)!;
    expect(b.asks.length).toBeLessThanOrEqual(26);
    expect(b.asks.length).toBeGreaterThan(10);
    for (let i = 1; i < b.asks.length; i++) expect(b.asks[i]!.price).toBeGreaterThan(b.asks[i - 1]!.price);
    for (let i = 1; i < b.bids.length; i++) expect(b.bids[i]!.price).toBeLessThan(b.bids[i - 1]!.price);
    expect(b.asks[0]!.price).toBeGreaterThan(b.mid);
    expect(b.bids[0]!.price).toBeLessThan(b.mid);
  });
  it('carnet vide → null', () => {
    expect(bucketBook({ asks: [], bids: [], t: 0 }, '1h', 8)).toBeNull();
    expect(windowSums({ asks: [], bids: [], t: 0 }, '1h')).toBeNull();
  });
  it('heatHalfSpan : au moins la fenêtre du carnet, borné', () => {
    const calm = Array.from({ length: 30 }, () => ({ h: 100.1, l: 99.9, c: 100 }));
    expect(heatHalfSpan(calm, 0.01)).toBe(0.01);
    const wild = Array.from({ length: 30 }, () => ({ h: 110, l: 90, c: 100 }));
    expect(heatHalfSpan(wild, 0.005)).toBeCloseTo(0.15, 5);
  });
});
