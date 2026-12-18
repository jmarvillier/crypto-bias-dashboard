import { describe, expect, it } from 'vitest';
import { simSnapshot } from '@/data/sim';
import { defaultConfig } from '@/config/defaults';
import { scoreAll } from '@/core/scoring';

describe('scoreAll avec historique court (actif récent)', () => {
  it("ne produit jamais de NaN, même si les EMA n'ont pas d'amorçage", () => {
    const s = simSnapshot('HYPE', '1D');
    s.candles = s.candles.slice(-100); // < 233 bougies : EMA233 non amorcée
    const out = scoreAll(s, '1D', defaultConfig());
    for (const r of Object.values(out.scores)) expect(r.s === null || Number.isFinite(r.s)).toBe(true);
    expect(Number.isFinite(out.bias.net)).toBe(true);
    expect(Number.isFinite(out.bias.bull) && Number.isFinite(out.bias.bear)).toBe(true);
  });
});
