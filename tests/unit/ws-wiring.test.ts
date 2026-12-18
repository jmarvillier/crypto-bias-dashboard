import { describe, expect, it } from 'vitest';
import { createWsManager, type WsLike, type WsManagerOptions } from '@/data/ws/manager';
import { createOkxAdapter } from '@/data/adapters/okx';
import { createBybitAdapter } from '@/data/adapters/bybit';

function fakeSocket() {
  const sent: string[] = [];
  let sock!: WsLike;
  const factory = () => {
    sock = {
      readyState: 0,
      send: (m: string) => void sent.push(m),
      close: () => undefined,
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
    } as unknown as WsLike;
    queueMicrotask(() => {
      (sock as { readyState: number }).readyState = 1;
      sock.onopen?.({} as never);
    });
    return sock;
  };
  const push = (o: unknown) => sock.onmessage?.({ data: JSON.stringify(o) } as never);
  return { sent, factory, push };
}

describe('câblage adaptateurs <-> gestionnaire WebSocket réel', () => {
  it('OKX : envoie op:subscribe et route les trames par arg', async () => {
    const f = fakeSocket();
    const a = createOkxAdapter({ createWsManager: (o: WsManagerOptions) => createWsManager({ ...o, wsFactory: f.factory }) });
    const got: number[] = [];
    a.ticker$('BTC').subscribe((t) => got.push(t.last));
    await new Promise((r) => setTimeout(r, 5));
    expect(f.sent.some((m) => m.includes('"op":"subscribe"') && m.includes('BTC-USDT-SWAP'))).toBe(true);
    f.push({ arg: { channel: 'books5', instId: 'BTC-USDT-SWAP' }, data: [{ last: '1', open24h: '1', ts: '1' }] });
    f.push({ arg: { channel: 'tickers', instId: 'BTC-USDT-SWAP' }, data: [{ last: '123', open24h: '100', ts: '1700000000000' }] });
    await new Promise((r) => setTimeout(r, 5));
    expect(got).toEqual([123]);
  });

  it('Bybit : envoie op:subscribe avec le topic et route par topic', async () => {
    const f = fakeSocket();
    const a = createBybitAdapter({ createWsManager: (o: WsManagerOptions) => createWsManager({ ...o, wsFactory: f.factory }) });
    a.ticker$('BTC').subscribe(() => undefined);
    await new Promise((r) => setTimeout(r, 5));
    const sub = f.sent.map((m) => JSON.parse(m) as { op?: string; args?: string[] }).find((m) => m.op === 'subscribe');
    expect(sub?.args?.[0]).toMatch(/^tickers\.BTCUSDT$/);
  });
});
