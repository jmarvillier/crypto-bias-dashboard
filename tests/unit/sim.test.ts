import { describe, expect, it } from 'vitest';
import { simSnapshot } from '@/data/sim';
import { defaultConfig } from '@/config/defaults';
import { scoreAll } from '@/core/scoring';

describe('scaffold', () => {
  it('génère un snapshot cohérent', () => {
    const s = simSnapshot('BTC', '1h', 1_700_000_000_000);
    expect(s.candles).toHaveLength(900);
    expect(s.candles.at(-1)!.closed).toBe(false);
    expect(s.etf).not.toBeNull();
    expect(simSnapshot('SOL', '4h').etf).toBeNull();
  });
  it('scoreAll stub renvoie 8 notes', () => {
    const out = scoreAll(simSnapshot('ETH', '1D'), '1D', defaultConfig());
    expect(Object.keys(out.scores)).toHaveLength(8);
  });
});
