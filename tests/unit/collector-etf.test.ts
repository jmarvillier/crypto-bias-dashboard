import { describe, expect, it } from 'vitest';
// @ts-expect-error module .mjs sans types
import { parseInflows, records } from '../../collector/etf.mjs';

const NOW = Date.parse('2026-12-18T05:00:00Z');
const resp = (rows: unknown[]) => ({ code: 0, data: rows });

describe('collecteur ETF — parseInflows', () => {
  it('trie par date, garde les N derniers jours, valeurs en USD', () => {
    const r = parseInflows(
      resp([
        { date: '2026-12-17', totalNetInflow: -5e7 },
        { date: '2026-12-15', totalNetInflow: 1e8 },
        { date: '2026-12-16', totalNetInflow: '2e8' },
      ]),
      { days: 2, now: NOW },
    );
    expect(r.flows).toEqual([2e8, -5e7]);
    expect(r.updatedAt).toBe(NOW);
  });
  it('accepte data.list et un autre nom de champ', () => {
    const r = parseInflows({ data: { list: [{ date: '2026-12-17', netInflow: 3 }] } }, { now: NOW });
    expect(r.flows).toEqual([3]);
  });
  it('échoue plutôt que d\'inventer : forme inconnue, aucun point, données périmées', () => {
    expect(() => parseInflows({ foo: 1 }, { now: NOW })).toThrow(/inattendue/);
    expect(() => parseInflows(resp([{ date: 'x', totalNetInflow: 'y' }]), { now: NOW })).toThrow(/aucun point/);
    expect(() => parseInflows(resp([{ date: '2026-11-01', totalNetInflow: 1 }]), { now: NOW })).toThrow(/périmées/);
  });
  it('records() renvoie null sans tableau', () => {
    expect(records({ data: {} })).toBeNull();
  });
});
