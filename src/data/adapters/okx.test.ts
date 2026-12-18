import { describe, expect, it } from 'vitest';
import type { Liquidation, Trade } from '@/core/types';
import type { BookSnapshot } from './types';
import { readFileSync } from 'node:fs';
import { createOkxAdapter, OkxError, rubikPeriod } from './okx';
import type { OkxDeps } from './okx';

const fx = (n: string): unknown => JSON.parse(readFileSync(`tests/fixtures/okx/${n}.json`, 'utf8'));

function fakeGet(routes: Record<string, unknown>, calls: string[] = []): OkxDeps['getJson'] {
  return (async (url: string) => {
    calls.push(url);
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) throw new Error(`route inconnue ${url}`);
    const r = routes[key];
    if (r instanceof Error) throw r;
    return r;
  }) as OkxDeps['getJson'];
}

function fakeWs() {
  const handlers: Array<{ arg: unknown; h: (d: unknown) => void }> = [];
  let unsubs = 0;
  const createWsManager = (() => ({
    subscribe: (arg: unknown, h: (d: unknown) => void) => {
      handlers.push({ arg, h });
      return () => void unsubs++;
    },
    state: () => 'live',
    close: () => undefined,
  })) as unknown as OkxDeps['createWsManager'];
  return { createWsManager, handlers, unsubs: () => unsubs };
}

describe('okx adapter', () => {
  it('symbol + capabilities', () => {
    const a = createOkxAdapter();
    expect(a.symbol('BTC')).toBe('BTC-USDT-SWAP');
    expect(a.capabilities.has('basis')).toBe(true);
    expect(a.capabilities.has('openInterest')).toBe(false);
    expect(createOkxAdapter({ rubik: true }).capabilities.has('openInterest')).toBe(true);
  });

  it('candles: ordre croissant, closed, volume USD, barre UTC', async () => {
    const calls: string[] = [];
    const a = createOkxAdapter({ getJson: fakeGet({ '/market/candles': fx('candles') }, calls) });
    const c = await a.candles('BTC', '1D', { limit: 3 });
    expect(calls[0]).toContain('bar=1Dutc');
    expect(c.map((x) => x.t)).toEqual([1797379200000, 1797465600000, 1797552000000]);
    expect(c.map((x) => x.closed)).toEqual([true, true, false]);
    expect(c[2]!.v).toBeCloseTo(6433937319.12903);
  });

  it('candles: pagination before -> history-candles & after', async () => {
    const calls: string[] = [];
    const a = createOkxAdapter({ getJson: fakeGet({ '/market/history-candles': fx('candles') }, calls) });
    await a.candles('BTC', '1W', { before: 1797600000000, limit: 3 });
    expect(calls[0]).toContain('history-candles');
    expect(calls[0]).toContain('after=1797600000000');
    expect(calls[0]).toContain('bar=1Wutc');
  });

  it('candles: lignes invalides ignorées', async () => {
    const a = createOkxAdapter({ getJson: fakeGet({ '/market/candles': fx('candles-bad') }) });
    const c = await a.candles('BTC', '1h', { limit: 300 });
    expect(c).toHaveLength(1);
  });

  it('erreurs typées : code API (429) et HTTP', async () => {
    const a = createOkxAdapter({ getJson: fakeGet({ '/market/candles': fx('error-50011') }) });
    await expect(a.candles('BTC', '1h')).rejects.toMatchObject({ kind: 'api', code: '50011' });
    const b = createOkxAdapter({ getJson: fakeGet({ '/market/candles': new Error('HTTP 429') }) });
    await expect(b.candles('BTC', '1h')).rejects.toBeInstanceOf(OkxError);
    const c = createOkxAdapter({ getJson: fakeGet({ '/market/candles': 'pas du json' }) });
    await expect(c.candles('BTC', '1h')).rejects.toMatchObject({ kind: 'parse' });
  });

  it('funding : historique croissant + courant', async () => {
    const a = createOkxAdapter({
      getJson: fakeGet({ 'funding-rate-history': fx('funding-history'), 'public/funding-rate?': fx('funding-current') }),
    });
    const f = await a.funding('BTC');
    expect(f.map((x) => x.t)).toEqual([1797580800000, 1797609600000, 1797614712660]);
    expect(f[0]!.rate).toBeCloseTo(-0.0000131120806986);
  });

  it('funding : le taux courant en erreur ne casse pas l historique', async () => {
    const a = createOkxAdapter({
      getJson: fakeGet({ 'funding-rate-history': fx('funding-history'), 'public/funding-rate?': new Error('boom') }),
    });
    expect(await a.funding('BTC')).toHaveLength(2);
  });

  it('OI + L/S via Rubik', async () => {
    const calls: string[] = [];
    const a = createOkxAdapter({
      getJson: fakeGet({ 'open-interest-volume': fx('rubik-oi'), 'long-short-account-ratio': fx('rubik-ls') }, calls),
    });
    const oi = await a.openInterest('BTC', '1h');
    expect(oi[0]).toMatchObject({ t: 1797609600000, oiUsd: 2163671311.3846, venue: 'OKX' });
    const ls = await a.longShortRatio!('BTC', '1D');
    expect(ls[1]!.ratio).toBe(2.51);
    expect(calls[0]).toContain('period=1H');
    expect(calls[1]).toContain('period=1D');
    expect(rubikPeriod('15m')).toBe('5m');
  });

  it('basis = (mark - index) / index', async () => {
    const a = createOkxAdapter({ getJson: fakeGet({ 'mark-price': fx('mark-price'), 'index-tickers?instId=BTC-USDT': fx('index-tickers') }) });
    const [b] = await a.basis!('BTC');
    expect(b!.basis).toBeCloseTo((45364.2 - 45382) / 45382);
  });

  it('flux WS : ticker, book, trades (contrats -> USD), liquidations filtrées', async () => {
    const ws = fakeWs();
    const a = createOkxAdapter({
      getJson: fakeGet({ 'public/instruments': fx('instruments') }),
      createWsManager: ws.createWsManager,
    });
    const tick: unknown[] = [];
    const un = a.ticker$('BTC').subscribe((v) => tick.push(v));
    const book: BookSnapshot[] = [];
    a.book$('BTC').subscribe((v) => book.push(v));
    const trades: Trade[] = [];
    a.trades$('BTC').subscribe((v) => trades.push(v));
    const liqs: Liquidation[] = [];
    a.liquidations$('BTC').subscribe((v) => liqs.push(v));

    const by = (ch: string) => ws.handlers.find((h) => (h.arg as { channel: string }).channel === ch)!.h;
    by('tickers')(fx('ws-tickers'));
    by('books5')(fx('ws-books5'));
    by('trades')(fx('ws-trades'));
    by('liquidation-orders')(fx('ws-liquidation'));
    by('tickers')('pong');
    await new Promise((r) => setTimeout(r, 10));

    expect(tick).toEqual([{ last: 45364.2, open24h: 46304.6, t: 1797614728667, venue: 'OKX' }]);
    expect(book[0].asks[0]).toEqual({ price: 45365, usd: 100 * 0.01 * 45365 });
    expect(trades[0]).toMatchObject({ side: 'buy', usd: 10 * 0.01 * 45364.2 });
    expect(liqs.map((l) => l.side)).toEqual(['long', 'short']); // ETH filtré
    expect(liqs[0].usd).toBeCloseTo(100 * 0.01 * 45000);
    un();
    expect(ws.unsubs()).toBe(1);
  });

  it('HYPE : symbole OKX configuré', () => {
    const a = createOkxAdapter();
    expect(a.symbol('HYPE')).toBe('HYPE-USDT-SWAP');
  });

  it.skip('live (réseau)', async () => {
    const a = createOkxAdapter();
    expect((await a.candles('BTC', '1D', { limit: 5 })).length).toBe(5);
  });
});

describe('okx liquidations partagées', () => {
  it('un seul abonnement WS pour plusieurs actifs, fermé au dernier désabonnement', async () => {
    let subs = 0;
    let closed = 0;
    const createWsManager = (() => ({
      subscribe: () => {
        subs++;
        return () => void closed++;
      },
      state: () => 'live',
      close: () => undefined,
    })) as unknown as OkxDeps['createWsManager'];
    const a = createOkxAdapter({ createWsManager });
    const u1 = a.liquidations$('BTC').subscribe(() => undefined);
    const u2 = a.liquidations$('ETH').subscribe(() => undefined);
    expect(subs).toBe(1);
    u1();
    expect(closed).toBe(0);
    u2();
    expect(closed).toBe(1);
  });
});
