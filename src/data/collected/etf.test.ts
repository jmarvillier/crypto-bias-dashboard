import { describe, expect, it, vi } from 'vitest';
import { loadEtfFlows, parseEtfPayload } from './etf';

const NOW = Date.UTC(2026, 11, 18);
const resp = (body: unknown, ok = true) => ({ ok, json: async () => body }) as Response;

describe('loadEtfFlows', () => {
  it('renvoie les 12 derniers flux d’un JSON frais', async () => {
    const flows = Array.from({ length: 20 }, (_, i) => i);
    const fetchImpl = vi.fn(async () => resp({ updatedAt: NOW - 3600000, flows })) as unknown as typeof fetch;
    const r = await loadEtfFlows('BTC', undefined, { fetchImpl, now: () => NOW, baseUrl: '/x/etf/' });
    expect(r!.flows).toEqual(flows.slice(-12));
    expect(r!.updatedAt).toBe(NOW - 3600000);
    expect((fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toBe('/x/etf/btc.json');
  });
  it('null pour un actif non couvert, sans appel réseau', async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    expect(await loadEtfFlows('SOL', undefined, { fetchImpl })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('null si périmé, HTTP en erreur, JSON invalide ou réseau en échec', async () => {
    const stale = (async () =>
      resp({ updatedAt: NOW - 10 * 86400000, flows: [1] })) as unknown as typeof fetch;
    expect(await loadEtfFlows('ETH', undefined, { fetchImpl: stale, now: () => NOW })).toBeNull();
    const bad = (async () => resp({}, false)) as unknown as typeof fetch;
    expect(await loadEtfFlows('ETH', undefined, { fetchImpl: bad, now: () => NOW })).toBeNull();
    const boom = (async () => {
      throw new Error('net');
    }) as unknown as typeof fetch;
    expect(await loadEtfFlows('ETH', undefined, { fetchImpl: boom, now: () => NOW })).toBeNull();
  });
  it('propage l’annulation', async () => {
    const ac = new AbortController();
    ac.abort();
    const boom = (async () => {
      throw new DOMException('x', 'AbortError');
    }) as unknown as typeof fetch;
    await expect(loadEtfFlows('BTC', ac.signal, { fetchImpl: boom })).rejects.toBeTruthy();
  });
});

describe('parseEtfPayload', () => {
  it('accepte {usd}, date ISO, et rejette les valeurs invalides', () => {
    expect(
      parseEtfPayload({ updatedAt: new Date(NOW).toISOString(), flows: [{ usd: 5 }, 6] }, NOW, 1e9, 12)!
        .flows,
    ).toEqual([5, 6]);
    expect(parseEtfPayload({ updatedAt: NOW, flows: [1, 'x'] }, NOW, 1e9, 12)).toBeNull();
    expect(parseEtfPayload({ updatedAt: NOW, flows: [] }, NOW, 1e9, 12)).toBeNull();
    expect(parseEtfPayload(null, NOW, 1e9, 12)).toBeNull();
    expect(parseEtfPayload({ updatedAt: 'n/a', flows: [1] }, NOW, 1e9, 12)).toBeNull();
  });
});
