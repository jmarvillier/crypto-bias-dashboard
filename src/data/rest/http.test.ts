import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError, getJson, resetHttpState } from './http';

const ok = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 });

beforeEach(() => {
  vi.useFakeTimers();
  resetHttpState();
});
afterEach(() => vi.useRealTimers());

describe('getJson', () => {
  it('retourne le JSON', async () => {
    const f = vi.fn().mockResolvedValue(ok({ a: 1 }));
    await expect(getJson('u', { fetchImpl: f, venue: 'x' })).resolves.toEqual({ a: 1 });
  });

  it('réessaie sur 5xx puis réussit', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(new Response('', { status: 500 }))
      .mockResolvedValueOnce(ok([1]));
    const p = getJson<number[]>('u', { fetchImpl: f });
    await vi.runAllTimersAsync();
    await expect(p).resolves.toEqual([1]);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('429 : typé rate_limit après épuisement des essais', async () => {
    const f = vi
      .fn()
      .mockImplementation(async () => new Response('', { status: 429, headers: { 'Retry-After': '1' } }));
    const p = getJson('u', { fetchImpl: f }).catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    const e = (await p) as HttpError;
    expect(e).toBeInstanceOf(HttpError);
    expect(e.kind).toBe('rate_limit');
    expect(e.status).toBe(429);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('4xx : pas de retry', async () => {
    const f = vi.fn().mockResolvedValue(new Response('', { status: 404 }));
    await expect(getJson('u', { fetchImpl: f })).rejects.toMatchObject({ kind: 'client', status: 404 });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('JSON invalide : erreur parse', async () => {
    const f = vi.fn().mockResolvedValue(new Response('<html>', { status: 200 }));
    await expect(getJson('u', { fetchImpl: f })).rejects.toMatchObject({ kind: 'parse' });
  });

  it('erreur réseau : retry puis kind network', async () => {
    const f = vi.fn().mockRejectedValue(new TypeError('boom'));
    const p = getJson('u', { fetchImpl: f, retries: 2 }).catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    expect(await p).toMatchObject({ kind: 'network' });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('abort pendant le backoff', async () => {
    const f = vi.fn().mockResolvedValue(new Response('', { status: 500 }));
    const ac = new AbortController();
    const p = getJson('u', { fetchImpl: f, signal: ac.signal }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(10);
    ac.abort();
    expect(await p).toMatchObject({ kind: 'abort' });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('abort préalable', async () => {
    const ac = new AbortController();
    ac.abort();
    const f = vi.fn();
    await expect(getJson('u', { fetchImpl: f, signal: ac.signal })).rejects.toMatchObject({ kind: 'abort' });
    expect(f).not.toHaveBeenCalled();
  });

  it('cache mémoire TTL', async () => {
    const f = vi.fn().mockImplementation(async () => ok({ n: Math.random() }));
    const a = await getJson('c', { fetchImpl: f, cacheMs: 1000 });
    const b = await getJson('c', { fetchImpl: f, cacheMs: 1000 });
    expect(b).toEqual(a);
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1500);
    await getJson('c', { fetchImpl: f, cacheMs: 1000 });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('file par bourse : espace les requêtes', async () => {
    const times: number[] = [];
    const f = vi.fn().mockImplementation(async () => {
      times.push(Date.now());
      return ok(1);
    });
    const ps = [1, 2, 3].map((i) => getJson(`u${i}`, { fetchImpl: f, venue: 'okx', minIntervalMs: 200 }));
    await vi.runAllTimersAsync();
    await Promise.all(ps);
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(200);
    expect(times[2]! - times[1]!).toBeGreaterThanOrEqual(200);
  });
});

describe('getJson robustesse', () => {
  it('timeout par tentative -> retry', async () => {
    const f = vi
      .fn()
      .mockImplementation(
        (_u: string, init: RequestInit) =>
          new Promise((_r, rej) => init.signal?.addEventListener('abort', () => rej(new Error('aborted')))),
      );
    const p = getJson('u', { fetchImpl: f, timeoutMs: 100, retries: 2 }).catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    expect(await p).toMatchObject({ kind: 'network' });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('Retry-After démesuré est plafonné', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '7200' } }))
      .mockResolvedValueOnce(ok(1));
    const p = getJson('u', { fetchImpl: f });
    await vi.advanceTimersByTimeAsync(16_000);
    await expect(p).resolves.toBe(1);
  });
});
