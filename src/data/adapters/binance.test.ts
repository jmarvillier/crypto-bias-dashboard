import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createBinanceAdapter, parseDepthRest } from './binance';
import { SYMBOLS } from '@/config/assets';
import type { WsManager, WsManagerOptions } from '@/data/ws/manager';

const fx = (n: string): unknown => JSON.parse(readFileSync(`tests/fixtures/binance/${n}.json`, 'utf8'));

function fakes(routes: Record<string, unknown>, now = 1700001000000) {
  const urls: string[] = [];
  const handlers: Array<(d: unknown) => void> = [];
  const closed: string[] = [];
  const deps = {
    getJson: vi.fn(async (url: string) => {
      urls.push(url);
      const key = Object.keys(routes).find((k) => url.includes(k));
      if (!key) throw new Error('no route ' + url);
      return routes[key];
    }) as never,
    createWs: (o: WsManagerOptions): WsManager => ({
      subscribe: (_c, cb) => {
        handlers.push(cb);
        return () => undefined;
      },
      state: () => 'live',
      close: () => void closed.push(o.url),
    }),
    now: () => now,
  };
  return { adapter: createBinanceAdapter(deps), urls, handlers, closed };
}

describe('parseDepthRest', () => {
  it('lit bids/asks REST', () => {
    const b = parseDepthRest({ T: 5, bids: [['100', '2']], asks: [['101', '1']] }, 9)!;
    expect(b.bids[0]).toEqual({ price: 100, usd: 200 });
    expect(b.asks[0]).toEqual({ price: 101, usd: 101 });
    expect(b.t).toBe(5);
  });
  it('rejette un carnet vide ou invalide', () => {
    expect(parseDepthRest({ bids: [], asks: [] }, 9)).toBeNull();
    expect(parseDepthRest('x', 9)).toBeNull();
  });
});

describe('binance adapter', () => {
  it('symbol + capabilities', () => {
    const { adapter } = fakes({});
    expect(adapter.symbol('BTC')).toBe('BTCUSDT');
    expect(adapter.capabilities.has('basis')).toBe(true);
  });

  it('candles : USD notionnel, closed via heure de clôture, endTime = before-1', async () => {
    const { adapter, urls } = fakes({ klines: fx('klines') });
    const c = await adapter.candles('BTC', '15m', { before: 1700002000000, limit: 2 });
    expect(urls[0]).toContain('interval=15m');
    expect(urls[0]).toContain('endTime=1700001999999');
    expect(c).toHaveLength(2);
    expect(c[0]).toMatchObject({ t: 1700000000000, o: 43000.1, v: 51600000.25, closed: true });
    expect(c[1]?.closed).toBe(false);
  });

  it('candles : lignes invalides écartées, 1D => 1d', async () => {
    const { adapter, urls } = fakes({ klines: [[1, 'x'], 'junk', ...(fx('klines') as unknown[])] });
    expect(await adapter.candles('ETH', '1D')).toHaveLength(2);
    expect(urls[0]).toContain('interval=1d');
  });

  it('funding : fractions, tri, valeurs invalides écartées', async () => {
    const { adapter } = fakes({ fundingRate: fx('fundingRate') });
    const f = await adapter.funding('BTC');
    expect(f.map((p) => p.rate)).toEqual([0.0001, -0.00005]);
    expect(f[0]?.venue).toBe('Binance');
  });

  it('openInterest : historique USD + point courant', async () => {
    const { adapter } = fakes({
      openInterestHist: fx('openInterestHist'),
      'fapi/v1/openInterest?': fx('openInterest'),
      premiumIndex: fx('premiumIndex'),
    });
    const oi = await adapter.openInterest('BTC', '1h');
    expect(oi).toHaveLength(3);
    expect(oi[0]?.oiUsd).toBe(4300000000);
    expect(oi[2]?.oiUsd).toBeCloseTo(102000 * 43100);
  });

  it('openInterest : barre non supportée => []', async () => {
    const { adapter } = fakes({});
    expect(await adapter.openInterest('BTC', '1m')).toEqual([]);
  });

  it('openInterest : échec du point courant ignoré', async () => {
    const { adapter } = fakes({ openInterestHist: fx('openInterestHist') });
    expect(await adapter.openInterest('BTC', '1h')).toHaveLength(2);
  });

  it('longShortRatio', async () => {
    const { adapter, urls } = fakes({ globalLongShortAccountRatio: fx('longShortRatio') });
    const r = await adapter.longShortRatio?.('BTC', '1h');
    expect(r?.map((p) => p.ratio)).toEqual([1.8105, 1.2]);
    expect(urls[0]).toContain('period=1h');
  });

  it('basis = (mark - index) / index', async () => {
    const { adapter } = fakes({ premiumIndex: fx('premiumIndex') });
    const b = await adapter.basis?.('BTC');
    expect(b?.[0]?.basis).toBeCloseTo(100 / 43000);
  });

  it('flux WS : ticker, book, trades, liquidations', () => {
    const { adapter, handlers, closed } = fakes({});
    const tk = vi.fn(), bk = vi.fn(), tr = vi.fn(), lq = vi.fn();
    const offs = [
      adapter.ticker$('BTC').subscribe(tk),
      adapter.book$('BTC').subscribe(bk),
      adapter.trades$('BTC').subscribe(tr),
      adapter.liquidations$('BTC').subscribe(lq),
    ];
    handlers[0]?.(fx('ws_ticker'));
    handlers[1]?.(JSON.stringify(fx('ws_depth')));
    handlers[2]?.(fx('ws_aggTrade'));
    handlers[3]?.(fx('ws_forceOrder'));
    handlers[0]?.({ junk: 1 });
    expect(tk).toHaveBeenCalledTimes(1);
    expect(tk.mock.calls[0]?.[0]).toMatchObject({ last: 43100, open24h: 43000 });
    expect(bk.mock.calls[0]?.[0].bids[0]).toEqual({ price: 43099.9, usd: 43099.9 * 2 });
    expect(tr.mock.calls[0]?.[0]).toMatchObject({ side: 'sell', usd: 21550 });
    expect(lq.mock.calls[0]?.[0]).toMatchObject({ side: 'long', price: 42950, usd: 42950 * 0.014 });
    offs.forEach((o) => o());
    expect(closed).toHaveLength(4);
    expect(closed[0]).toContain('btcusdt@ticker');
  });

  it('actif non listé : candles rejette, flux inertes', async () => {
    const { adapter, handlers } = fakes({});
    const syms = SYMBOLS.HYPE as Record<string, string | null>;
    syms.Binance = null;
    try {
      expect(adapter.symbol('HYPE')).toBeNull();
      await expect(adapter.candles('HYPE', '1h')).rejects.toThrow();
      adapter.ticker$('HYPE').subscribe(() => undefined)();
      expect(handlers).toHaveLength(0);
    } finally {
      syms.Binance = 'HYPEUSDT';
    }
  });

  it.skip('live (réseau)', async () => {
    const a = createBinanceAdapter();
    expect((await a.candles('BTC', '1h', { limit: 5 })).length).toBeGreaterThan(0);
  });
});
