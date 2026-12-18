// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import type { Candle } from '@/core/types';
import { cacheKey, openCandleCache } from './idb';

const c = (t: number): Candle => ({ t, o: 1, h: 2, l: 0.5, c: 1.5, v: 10, closed: true });

describe('openCandleCache', () => {
  it('put puis get', async () => {
    const cache = openCandleCache({ factory: new IDBFactory(), dbName: 't1' });
    const k = cacheKey('BTC', '1h');
    expect(await cache.get(k)).toBeUndefined();
    await cache.put(k, [c(1), c(2)]);
    expect(await cache.get(k)).toEqual([c(1), c(2)]);
    expect(await cache.get(cacheKey('ETH', '1h'))).toBeUndefined();
    await cache.put(k, [c(3)]);
    expect(await cache.get(k)).toEqual([c(3)]);
    await cache.delete?.(k);
    expect(await cache.get(k)).toBeUndefined();
  });

  it('dégrade silencieusement sans IndexedDB', async () => {
    const cache = openCandleCache({ factory: undefined });
    await expect(cache.put('k', [c(1)])).resolves.toBeUndefined();
    await expect(cache.get('k')).resolves.toBeUndefined();
  });

  it('dégrade silencieusement si open lève', async () => {
    const bad = {
      open: () => {
        throw new Error('x');
      },
    } as unknown as IDBFactory;
    const cache = openCandleCache({ factory: bad });
    await expect(cache.get('k')).resolves.toBeUndefined();
  });
});
