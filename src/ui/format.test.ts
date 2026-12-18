// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  cardTint,
  fmtMoney,
  fmtPct,
  fmtSigned,
  renderStars,
  scoreRgb,
  starCount,
  toneOfNet,
  toneOfScore,
} from './format';

describe('format', () => {
  it('signe avec vrai moins', () => {
    expect(fmtSigned(26)).toBe('+26');
    expect(fmtSigned(-3)).toBe('\u22123');
    expect(fmtSigned(0.2)).toBe('0');
    expect(fmtSigned(-0.2, 1)).toBe('\u22120.2');
  });
  it('pourcentage et montants', () => {
    expect(fmtPct(1.234, 2, true)).toBe('+1,23\u00a0%');
    expect(fmtMoney(2_500_000)).toContain('M$');
    expect(fmtMoney(3.2e9)).toContain('Md$');
    expect(fmtMoney(999_960)).toBe('1\u00a0M$');
    expect(fmtPct(-0.004)).toBe('0,00\u00a0%');
  });
  it('étoiles arrondies et tonalité', () => {
    expect(starCount(2.5)).toBe(3);
    expect(starCount(-0.4)).toBe(0);
    expect(toneOfScore(0.4)).toBe('neu');
    expect(toneOfScore(-3)).toBe('dn');
    expect(toneOfScore(null)).toBe('neu');
    expect(toneOfNet(26)).toBe('up');
    expect(toneOfNet(-15)).toBe('dn');
    expect(toneOfNet(14)).toBe('neu');
  });
  it('renderStars : glyphe + étoiles (jamais la couleur seule)', () => {
    const el = document.createElement('span');
    renderStars(el, 3);
    expect(el.textContent).toBe('▲ ★★★★★');
    renderStars(el, -2);
    expect(el.textContent).toBe('▼ ★★★★★');
    expect(el.querySelector('.tone-dn')?.textContent).toBe('▼ ★★');
    renderStars(el, 0);
    expect(el.textContent).toBe('● ☆☆☆☆☆');
    renderStars(el, null);
    expect(el.textContent).toBe('n/a');
  });
  it('fond dégradé et bordure à partir de 2,5', () => {
    expect(cardTint(null)).toEqual({ background: '', border: '' });
    expect(cardTint(2.4).border).toBe('');
    expect(cardTint(2.5).border).toContain('rgba(');
    expect(cardTint(-4).background).toContain('linear-gradient(135deg');
    expect(scoreRgb(5)).toEqual([38, 166, 154]);
    expect(scoreRgb(-5)).toEqual([239, 83, 80]);
    expect(scoreRgb(0)).toEqual([232, 237, 245]);
  });
});
