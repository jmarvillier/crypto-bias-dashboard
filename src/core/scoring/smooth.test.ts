import { describe, expect, it } from 'vitest';
import type { CardId, ScoreResult } from '@/core/types';
import { computeBias } from './bias';
import type { ScoreOutput } from './index';
import { createSmoother } from './smooth';

const IDS: CardId[] = ['price', 'book', 'funding', 'oi', 'ls', 'liq', 'basis', 'etf'];
function out(over: Partial<Record<CardId, number | null>>): ScoreOutput {
  const scores = {} as Record<CardId, ScoreResult>;
  for (const id of IDS) scores[id] = { s: over[id] === undefined ? 0 : over[id]!, why: '', inputs: {} };
  return {
    scores,
    alerts: {} as never,
    alertTexts: {},
    bias: computeBias(scores, '1h'),
    reading: {} as never,
  };
}

describe('lissage du biais', () => {
  it('un carnet qui bascule +5/−5 chaque seconde ne fait presque pas bouger le biais', () => {
    const sm = createSmoother();
    const nets: number[] = [];
    for (let i = 0; i < 60; i++)
      nets.push(sm.apply(out({ book: i % 2 ? 5 : -5, price: 2 }), '1h', i * 1000).bias.net);
    const tail = nets.slice(20);
    expect(Math.max(...tail) - Math.min(...tail)).toBeLessThan(3);
  });
  it('sans lissage le même scénario oscille fortement (garde-fou du test)', () => {
    const raw = [5, -5].map((b) => out({ book: b, price: 2 }).bias.net);
    expect(Math.abs(raw[0]! - raw[1]!)).toBeGreaterThan(10);
  });
  it('hystérésis : un score qui frôle la frontière ne fait pas clignoter le verdict', () => {
    const sm = createSmoother();
    // funding/oi/ls/basis ne sont pas lissés : on les fait varier pour viser une frontière (+15)
    const verdicts = new Set<string>();
    sm.apply(out({ funding: 0 }), '1h', 0);
    for (let i = 1; i < 20; i++) {
      const v = i % 2 ? 0.52 : 0.68; // net ≈ 13 puis ≈ 17 : de part et d'autre de la frontière 15
      verdicts.add(sm.apply(out({ oi: v * 5, ls: v * 5, funding: v * 5 }), '1h', i * 1000).bias.verdict);
    }
    expect(verdicts.size).toBe(1);
  });
  it('null reste n/a et reset repart de zéro', () => {
    const sm = createSmoother();
    expect(sm.apply(out({ book: null }), '1h', 0).scores.book.s).toBeNull();
    sm.apply(out({ book: 5 }), '1h', 1000);
    sm.reset();
    expect(sm.apply(out({ book: -5 }), '1h', 2000).scores.book.s).toBe(-5);
  });
});
