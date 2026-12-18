import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createBybitAdapter, type BybitDeps } from './bybit';

const fx = (n: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../tests/fixtures/bybit/${n}.json`, import.meta.url)), 'utf8'));

function setup(routes: Record<string, string>) {
  const urls: string[] = [];
  const handlers = new Map<string, (d: unknown) => void>();
  const getJson = vi.fn(async (url: string) => {
    urls.push(url);
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) throw new Error('route inconnue ' + url);
    return fx(routes[key]!);
  });
  const subscribe = vi.fn((ch: unknown, cb: (d: unknown) => void) => {
    handlers.set(String(ch), cb);
    return () => handlers.delete(String(ch));
  });
  const deps: BybitDeps = {
    getJson: getJson as unknown as BybitDeps['getJson'],
    createWsManager: () => ({ subscribe, state: () => 'live', close: () => undefined }),
    now: () => 3_700_000,
  };
  return { a: createBybitAdapter(deps), urls, handlers, subscribe };
}

describe('bybit adapter', () => {
  it('symbol + capabilities, sans lever à la construction', () => {
    const a = createBybitAdapter();
    expect(a.id).toBe('Bybit');
    expect(a.symbol('BTC')).toBe('BTCUSDT');
    expect(a.capabilities.has('liquidations')).toBe(true);
  });

  it('candles : ordre croissant, turnover USD, closed, ligne invalide ignorée', async () => {
    const { a, urls } = setup({ '/v5/market/kline': 'kline' });
    const c = await a.candles('BTC', '1h', { before: 7_200_000, limit: 10 });
    expect(c.map((x) => x.t)).toEqual([0, 3_600_000]);
    expect(c[0]).toMatchObject({ o: 100, h: 105, l: 95, c: 101, v: 1000, closed: true });
    expect(c[1]!.closed).toBe(false); // 3_600_000 + 1h > now
    expect(urls[0]).toContain('interval=60');
    expect(urls[0]).toContain('end=7199999');
  });

  it('candles : barre 3D non supportée', async () => {
    const { a } = setup({});
    await expect(a.candles('BTC', '3D')).rejects.toThrow(/non supportée/);
  });

  it('retCode != 0 -> erreur', async () => {
    const { a } = setup({ '/v5/market/kline': 'error' });
    await expect(a.candles('BTC', '1h')).rejects.toThrow(/10001/);
  });

  it('funding : historique croissant + point courant, ligne invalide ignorée', async () => {
    const { a } = setup({ 'funding/history': 'funding_history', '/v5/market/tickers': 'tickers' });
    const f = await a.funding('BTC');
    expect(f.map((p) => p.rate)).toEqual([0.00003476, 0.00004786, 0.0001]);
    expect(f[0]!.t).toBeLessThan(f[1]!.t);
    expect(f[2]!.t).toBe(1700000000000);
  });

  it('funding : tickers en échec -> historique seul', async () => {
    const { a } = setup({ 'funding/history': 'funding_history' });
    expect(await a.funding('BTC')).toHaveLength(2);
  });

  it('openInterest : USD = OI * clôture de même horodatage, point sans prix ignoré', async () => {
    const { a, urls } = setup({ 'open-interest': 'open_interest', '/v5/market/kline': 'kline' } as never);
    void urls;
    const oi = await a.openInterest('BTC', '1h');
    expect(oi).toEqual([
      { t: 0, oiUsd: 1010, venue: 'Bybit' },
      { t: 3_600_000, oiUsd: 2100, venue: 'Bybit' },
    ]);
  });

  it('longShortRatio : buy/sell, sell=0 ignoré', async () => {
    const { a } = setup({ 'account-ratio': 'account_ratio' });
    const r = await a.longShortRatio!('BTC', '1h');
    expect(r.map((p) => p.ratio)).toEqual([1, 3]);
  });

  it('basis : (mark-index)/index', async () => {
    const { a } = setup({ '/v5/market/tickers': 'tickers' });
    const b = await a.basis!('BTC');
    expect(b).toHaveLength(1);
    expect(b[0]!.basis).toBeCloseTo(0.002, 10);
  });

  it('ticker$ : fusionne snapshot + delta', () => {
    const { a, handlers } = setup({});
    const got: unknown[] = [];
    const off = a.ticker$('BTC').subscribe((v) => got.push(v));
    const h = handlers.get('tickers.BTCUSDT')!;
    for (const m of fx('ws_ticker') as unknown[]) h(m);
    expect(got).toEqual([
      { last: 100, open24h: 95, t: 1000, venue: 'Bybit' },
      { last: 101, open24h: 95, t: 1100, venue: 'Bybit' },
    ]);
    off();
    expect(handlers.size).toBe(0);
  });

  it('book$ : snapshot puis delta, USD notionnel, tri', () => {
    const { a, handlers } = setup({});
    const got: { bids: unknown[]; asks: unknown[] }[] = [];
    a.book$('BTC').subscribe((v) => got.push(v));
    for (const m of fx('ws_book') as unknown[]) handlers.get('orderbook.50.BTCUSDT')!(m);
    expect(got[0]!.bids).toEqual([
      { price: 99, usd: 198 },
      { price: 98, usd: 98 },
    ]);
    expect(got[1]!.bids).toEqual([
      { price: 99.5, usd: 398 },
      { price: 98, usd: 98 },
    ]);
    expect(got[1]!.asks[0]).toEqual({ price: 101, usd: 505 });
  });

  it('book$ : delta avant snapshot ignoré ; actif non listé -> flux vide', () => {
    const { a, handlers } = setup({});
    const got: unknown[] = [];
    a.book$('BTC').subscribe((v) => got.push(v));
    handlers.get('orderbook.50.BTCUSDT')!((fx('ws_book') as unknown[])[1]);
    expect(got).toEqual([]);
  });

  it('trades$ : USD, côté, trame invalide ignorée ; chaîne JSON acceptée', () => {
    const { a, handlers } = setup({});
    const got: unknown[] = [];
    a.trades$('BTC').subscribe((v) => got.push(v));
    handlers.get('publicTrade.BTCUSDT')!(JSON.stringify(fx('ws_trade')));
    expect(got).toEqual([
      { t: 1000, price: 100, usd: 50, side: 'buy', venue: 'Bybit' },
      { t: 1001, price: 100, usd: 200, side: 'sell', venue: 'Bybit' },
    ]);
  });

  it('liquidations$ : Buy = long liquidé', () => {
    const { a, handlers } = setup({});
    const got: unknown[] = [];
    a.liquidations$('BTC').subscribe((v) => got.push(v));
    handlers.get('allLiquidation.BTCUSDT')!(fx('ws_liq'));
    expect(got).toEqual([
      { t: 1000, side: 'long', usd: 270, price: 90, venue: 'Bybit' },
      { t: 1001, side: 'short', usd: 110, price: 110, venue: 'Bybit' },
    ]);
  });

  it('ignore les messages non conformes', () => {
    const { a, handlers } = setup({});
    const got: unknown[] = [];
    a.trades$('BTC').subscribe((v) => got.push(v));
    const h = handlers.get('publicTrade.BTCUSDT')!;
    h(null);
    h('pong');
    h({ op: 'pong' });
    expect(got).toEqual([]);
  });
});

// Test live optionnel (réseau) : retirer `.skip` pour lancer à la main.
describe.skip('bybit live', () => {
  it('candles BTC 1h', async () => {
    const { getJson } = await vi.importActual<typeof import('@/data/rest/http')>('@/data/rest/http');
    const a = createBybitAdapter({ getJson });
    expect((await a.candles('BTC', '1h', { limit: 5 })).length).toBeGreaterThan(0);
  });
});
