import { describe, expect, it } from 'vitest';
import { defaultConfig } from '@/config/defaults';
import { simSnapshot } from '@/data/sim';
import { pivotLevels, pivotSegments } from '@/core/pivots';
import type { Candle, PivotLevel } from '@/core/types';
import type { Config, Snapshot } from '@/store/types';

const DAY = 86400000;
const START = Date.UTC(2023, 5, 1);

function dailies(nowDay: number): Candle[] {
  const out: Candle[] = [];
  for (let t = START, i = 0; t <= nowDay; t += DAY, i++) {
    out.push({ t, o: 100 + i, h: 110 + i, l: 90 + (i % 5), c: 100 + i + 0.5, v: 1, closed: t < nowDay });
  }
  return out;
}

function setup(now: number, only?: 'D' | 'W' | 'M' | 'Y'): { snap: Snapshot; cfg: Config } {
  const snap = simSnapshot('BTC', '1h', now);
  snap.now = now;
  snap.daily = dailies(Math.floor(now / DAY) * DAY);
  const cfg = defaultConfig();
  cfg.pivOn = true;
  for (const p of ['D', 'W', 'M', 'Y'] as const) cfg.piv[p].on = only ? p === only : true;
  for (const k of Object.keys(cfg.lv) as PivotLevel[]) cfg.lv[k] = true;
  cfg.max = 1;
  return { snap, cfg };
}

function hlc(snap: Snapshot, from: number, to: number): [number, number, number] {
  const r = snap.daily.filter((c) => c.t >= from && c.t < to);
  return [Math.max(...r.map((c) => c.h)), Math.min(...r.map((c) => c.l)), r[r.length - 1]!.c];
}

describe('pivotLevels', () => {
  it('formules classiques', () => {
    const l = pivotLevels(120, 80, 110);
    const P = 310 / 3;
    expect(l.P).toBeCloseTo(P, 10);
    expect(l.R1).toBeCloseTo(2 * P - 80, 10);
    expect(l.S1).toBeCloseTo(2 * P - 120, 10);
    expect(l.R2).toBeCloseTo(P + 40, 10);
    expect(l.S2).toBeCloseTo(P - 40, 10);
    expect(l.R3).toBeCloseTo(120 + 2 * (P - 80), 10);
    expect(l.S3).toBeCloseTo(80 - 2 * (120 - P), 10);
    expect(l.R4).toBeCloseTo(120 + 3 * (P - 80), 10);
    expect(l.S4).toBeCloseTo(80 - 3 * (120 - P), 10);
    expect(l.R5).toBeCloseTo(120 + 4 * (P - 80), 10);
    expect(l.S5).toBeCloseTo(80 - 4 * (120 - P), 10);
  });
});

describe('pivotSegments', () => {
  const NOW = Date.UTC(2025, 2, 12, 10, 0); // mercredi 12 mars 2025

  it('D : jour UTC précédent complet, segment = jour courant jusqu à now', () => {
    const { snap, cfg } = setup(NOW, 'D');
    const segs = pivotSegments(snap, cfg);
    expect(segs).toHaveLength(11);
    const [H, L, C] = hlc(snap, Date.UTC(2025, 2, 11), Date.UTC(2025, 2, 12));
    const P = segs.find((s) => s.level === 'P')!;
    expect(P.price).toBeCloseTo((H + L + C) / 3, 10);
    expect(P.startT).toBe(Date.UTC(2025, 2, 12));
    expect(P.endT).toBe(NOW);
    expect(P.periodsAgo).toBe(0);
  });

  it('W : semaine précédente lundi→dimanche UTC', () => {
    const { snap, cfg } = setup(NOW, 'W');
    const [H, L, C] = hlc(snap, Date.UTC(2025, 2, 3), Date.UTC(2025, 2, 10));
    const P = pivotSegments(snap, cfg).find((s) => s.level === 'P')!;
    expect(P.price).toBeCloseTo((H + L + C) / 3, 10);
    expect(P.startT).toBe(Date.UTC(2025, 2, 10));
  });

  it('dimanche : la semaine courante démarre le lundi précédent', () => {
    const { snap, cfg } = setup(Date.UTC(2025, 2, 16, 23, 0), 'W');
    const [H, L, C] = hlc(snap, Date.UTC(2025, 2, 3), Date.UTC(2025, 2, 10));
    const P = pivotSegments(snap, cfg).find((s) => s.level === 'P')!;
    expect(P.startT).toBe(Date.UTC(2025, 2, 10));
    expect(P.price).toBeCloseTo((H + L + C) / 3, 10);
  });

  it('M : mois précédent, y compris au changement d année (janvier -> décembre)', () => {
    const { snap, cfg } = setup(Date.UTC(2025, 0, 15, 8), 'M');
    const [H, L, C] = hlc(snap, Date.UTC(2024, 11, 1), Date.UTC(2025, 0, 1));
    const P = pivotSegments(snap, cfg).find((s) => s.level === 'P')!;
    expect(P.price).toBeCloseTo((H + L + C) / 3, 10);
    expect(P.startT).toBe(Date.UTC(2025, 0, 1));
  });

  it('Y : année précédente complète', () => {
    const { snap, cfg } = setup(NOW, 'Y');
    const [H, L, C] = hlc(snap, Date.UTC(2024, 0, 1), Date.UTC(2025, 0, 1));
    const P = pivotSegments(snap, cfg).find((s) => s.level === 'P')!;
    expect(P.price).toBeCloseTo((H + L + C) / 3, 10);
    expect(P.startT).toBe(Date.UTC(2025, 0, 1));
  });

  it('max périodes passées : bornes contiguës, periodsAgo croissant', () => {
    const { snap, cfg } = setup(NOW, 'M');
    cfg.max = 3;
    cfg.lv.P = true;
    for (const k of Object.keys(cfg.lv) as PivotLevel[]) cfg.lv[k] = k === 'P';
    const segs = pivotSegments(snap, cfg);
    expect(segs.map((s) => s.periodsAgo)).toEqual([0, 1, 2]);
    expect(segs[1]!.startT).toBe(Date.UTC(2025, 1, 1));
    expect(segs[1]!.endT).toBe(Date.UTC(2025, 2, 1));
    expect(segs[2]!.endT).toBe(segs[1]!.startT);
  });

  it('filtre les niveaux, les périodes et pivOn', () => {
    const { snap, cfg } = setup(NOW);
    for (const k of Object.keys(cfg.lv) as PivotLevel[]) cfg.lv[k] = k === 'P' || k === 'R1';
    cfg.piv.Y.on = false;
    const segs = pivotSegments(snap, cfg);
    expect(segs).toHaveLength(6);
    expect(segs.some((s) => s.period === 'Y')).toBe(false);
    cfg.pivOn = false;
    expect(pivotSegments(snap, cfg)).toEqual([]);
  });

  it('période tronquée par le début de l historique ou données absentes : rien d inventé', () => {
    const { snap, cfg } = setup(Date.UTC(2023, 6, 20), 'M'); // données depuis le 1er juin 2023 : juin complet
    expect(pivotSegments(snap, cfg).length).toBeGreaterThan(0);
    snap.daily = snap.daily.filter((c) => c.t >= Date.UTC(2023, 5, 10));
    expect(pivotSegments(snap, cfg)).toEqual([]);
    snap.daily = [];
    expect(pivotSegments(snap, cfg)).toEqual([]);
  });
});

describe('pivotSegments : trous', () => {
  it('un jour manquant (hier) => aucun pivot D inventé', () => {
    const now = Date.UTC(2025, 2, 12, 10);
    const { snap, cfg } = setup(now, 'D');
    snap.daily = snap.daily.filter((c) => c.t !== Date.UTC(2025, 2, 11));
    expect(pivotSegments(snap, cfg)).toEqual([]);
  });
  it('mois incomplet en fin de données => ignoré', () => {
    const now = Date.UTC(2025, 2, 12, 10);
    const { snap, cfg } = setup(now, 'M');
    snap.daily = snap.daily.filter((c) => c.t !== Date.UTC(2025, 1, 28));
    expect(pivotSegments(snap, cfg)).toEqual([]);
  });
});
