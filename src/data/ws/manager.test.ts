import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWsManager, type WsLike, type WsState } from './manager';

class FakeWs implements WsLike {
  static all: FakeWs[] = [];
  readyState = 0;
  sent: string[] = [];
  closed = false;
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: unknown) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  constructor(public url: string) {
    FakeWs.all.push(this);
  }
  send(d: string): void {
    this.sent.push(d);
  }
  close(): void {
    this.closed = true;
    this.readyState = 3;
  }
  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }
  msg(o: unknown): void {
    this.onmessage?.({ data: JSON.stringify(o) });
  }
  drop(): void {
    this.readyState = 3;
    this.onclose?.({});
  }
}

const mk = (extra = {}) => {
  const states: WsState[] = [];
  const m = createWsManager({
    url: 'wss://x',
    wsFactory: (u) => new FakeWs(u),
    onState: (s) => states.push(s),
    subscribeMsg: (c) => JSON.stringify({ sub: c }),
    unsubscribeMsg: (c) => JSON.stringify({ unsub: c }),
    route: (d) => (d as { ch: string }).ch,
    channelKey: (c) => String(c),
    random: () => 0,
    backoffBaseMs: 1000,
    staleMs: 10_000,
    heartbeatMs: 5000,
    heartbeat: () => 'ping',
    ...extra,
  });
  return { m, states };
};

beforeEach(() => {
  vi.useFakeTimers();
  FakeWs.all = [];
});
afterEach(() => vi.useRealTimers());

describe('createWsManager', () => {
  it('connecte, abonne et route les messages', () => {
    const { m, states } = mk();
    const a = vi.fn();
    const b = vi.fn();
    m.subscribe('a', a);
    m.subscribe('b', b);
    expect(states).toEqual(['connecting']);
    const ws = FakeWs.all[0]!;
    ws.open();
    expect(m.state()).toBe('live');
    expect(ws.sent).toEqual(['{"sub":"a"}', '{"sub":"b"}']);
    ws.msg({ ch: 'a', v: 1 });
    expect(a).toHaveBeenCalledWith({ ch: 'a', v: 1 });
    expect(b).not.toHaveBeenCalled();
    m.close();
  });

  it('un seul abonnement serveur par canal, désabonnement au dernier', () => {
    const { m } = mk();
    const u1 = m.subscribe('a', vi.fn());
    const u2 = m.subscribe('a', vi.fn());
    const ws = FakeWs.all[0]!;
    ws.open();
    expect(ws.sent).toEqual(['{"sub":"a"}']);
    u1();
    expect(ws.sent).toHaveLength(1);
    u2();
    u2();
    expect(ws.sent).toEqual(['{"sub":"a"}', '{"unsub":"a"}']);
    m.close();
  });

  it('reconnecte avec backoff exponentiel et ré-abonne', () => {
    const { m, states } = mk();
    const h = vi.fn();
    m.subscribe('a', h);
    FakeWs.all[0]!.open();
    FakeWs.all[0]!.drop();
    expect(m.state()).toBe('down');
    vi.advanceTimersByTime(499);
    expect(FakeWs.all).toHaveLength(1);
    vi.advanceTimersByTime(1); // exp=1000, jitter(0)=500
    expect(FakeWs.all).toHaveLength(2);
    FakeWs.all[1]!.drop(); // pas ouvert : attempts=1 -> 2000/2=1000
    vi.advanceTimersByTime(1000);
    expect(FakeWs.all).toHaveLength(3);
    FakeWs.all[2]!.open();
    expect(FakeWs.all[2]!.sent).toEqual(['{"sub":"a"}']);
    FakeWs.all[2]!.msg({ ch: 'a' });
    expect(h).toHaveBeenCalledTimes(1);
    expect(states).toContain('down');
    m.close();
  });

  it('heartbeat périodique', () => {
    const { m } = mk({ staleMs: 100_000 });
    m.subscribe('a', vi.fn());
    const ws = FakeWs.all[0]!;
    ws.open();
    vi.advanceTimersByTime(10_000);
    expect(ws.sent.filter((s) => s === 'ping')).toHaveLength(2);
    m.close();
  });

  it('watchdog : silence -> stale puis reconnexion', () => {
    const { m, states } = mk();
    m.subscribe('a', vi.fn());
    const ws = FakeWs.all[0]!;
    ws.open();
    vi.advanceTimersByTime(5000);
    ws.msg({ ch: 'a' });
    vi.advanceTimersByTime(9000);
    expect(m.state()).toBe('live');
    vi.advanceTimersByTime(1000);
    expect(m.state()).toBe('stale');
    expect(ws.closed).toBe(true);
    vi.advanceTimersByTime(500);
    expect(FakeWs.all).toHaveLength(2);
    expect(states).toEqual(['connecting', 'live', 'stale', 'connecting']);
    m.close();
  });

  it('close() est propre : pas de reconnexion', () => {
    const { m, states } = mk();
    m.subscribe('a', vi.fn());
    FakeWs.all[0]!.open();
    m.close();
    expect(m.state()).toBe('down');
    expect(FakeWs.all[0]!.closed).toBe(true);
    vi.advanceTimersByTime(120_000);
    expect(FakeWs.all).toHaveLength(1);
    expect(states[states.length - 1]).toBe('down');
  });

  it('un handler qui jette ne bloque pas les autres', () => {
    const { m } = mk();
    const ok = vi.fn();
    m.subscribe('a', () => {
      throw new Error('x');
    });
    m.subscribe('a', ok);
    FakeWs.all[0]!.open();
    FakeWs.all[0]!.msg({ ch: 'a' });
    expect(ok).toHaveBeenCalled();
    m.close();
  });
});
