import { describe, expect, it } from 'vitest';
import { formatHash, parseHash } from './route';

describe('route', () => {
  it('parse et formate', () => {
    expect(parseHash('#BTC-1h')).toEqual({ asset: 'BTC', tf: '1h' });
    expect(parseHash('hype-1d')).toEqual({ asset: 'HYPE', tf: '1D' });
    expect(parseHash('#ETH-15m')).toEqual({ asset: 'ETH', tf: '15m' });
    expect(formatHash('SOL', '1W')).toBe('#SOL-1W');
  });
  it('rejette les valeurs invalides', () => {
    for (const h of ['', '#', '#BTC', '#DOGE-1h', '#BTC-3m', '#BTC-1h-x', '#BTC-1é', '#BTC_1h']) {
      expect(parseHash(h)).toBeNull();
    }
  });
  it('aller-retour', () => {
    expect(parseHash(formatHash('BTC', '4h'))).toEqual({ asset: 'BTC', tf: '4h' });
  });
});
