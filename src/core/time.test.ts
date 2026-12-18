import { describe, expect, it } from 'vitest';
import { periodEnd, periodStart, previousPeriod } from './time';

const u = (...a: [number, number, number, number?, number?]) => Date.UTC(...a);

describe('time', () => {
  it('jour', () => {
    expect(periodStart(u(2024, 2, 15, 13, 30), 'D')).toBe(u(2024, 2, 15));
    expect(periodEnd(u(2024, 1, 28, 23), 'D')).toBe(u(2024, 1, 29));
  });
  it('semaine : lundi 00:00 UTC', () => {
    expect(periodStart(u(2024, 0, 3), 'W')).toBe(u(2024, 0, 1)); // mercredi
    expect(periodStart(u(2024, 0, 7, 23), 'W')).toBe(u(2024, 0, 1)); // dimanche
    expect(periodStart(u(2024, 0, 1), 'W')).toBe(u(2024, 0, 1)); // lundi
    expect(periodStart(u(2024, 0, 1, 0, 0) - 1, 'W')).toBe(u(2023, 11, 25));
  });
  it('semaine à cheval sur deux mois / années', () => {
    expect(periodStart(u(2025, 0, 1), 'W')).toBe(u(2024, 11, 30));
    expect(periodEnd(u(2025, 0, 1), 'W')).toBe(u(2025, 0, 6));
  });
  it('mois', () => {
    expect(periodStart(u(2024, 1, 29, 12), 'M')).toBe(u(2024, 1, 1));
    expect(periodEnd(u(2024, 11, 31), 'M')).toBe(u(2025, 0, 1));
  });
  it('année', () => {
    expect(periodStart(u(2024, 11, 31, 23), 'Y')).toBe(u(2024, 0, 1));
    expect(periodEnd(u(2024, 5, 1), 'Y')).toBe(u(2025, 0, 1));
  });
  it('période précédente', () => {
    expect(previousPeriod(u(2024, 0, 1), 'D')).toBe(u(2023, 11, 31));
    expect(previousPeriod(u(2024, 0, 10), 'W')).toBe(u(2024, 0, 1));
    expect(previousPeriod(u(2024, 0, 15), 'M')).toBe(u(2023, 11, 1));
    expect(previousPeriod(u(2024, 6, 1), 'Y')).toBe(u(2023, 0, 1));
  });
});
