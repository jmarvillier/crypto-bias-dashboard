// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { attachTip, hideTip, placeTip } from './tooltip';

describe('placeTip', () => {
  const view = { w: 400, h: 600 };
  it('se place sous la cible', () => {
    expect(placeTip({ left: 50, right: 70, top: 100, bottom: 120 }, { w: 200, h: 80 }, view)).toEqual({
      left: 50,
      top: 128,
    });
  });
  it('reste dans la fenêtre à droite', () => {
    expect(placeTip({ left: 380, right: 395, top: 100, bottom: 120 }, { w: 340, h: 80 }, view).left).toBe(48);
  });
  it('passe au-dessus si pas de place en bas', () => {
    expect(placeTip({ left: 50, right: 70, top: 560, bottom: 580 }, { w: 200, h: 80 }, view).top).toBe(472);
  });
});

describe('attachTip', () => {
  it('affiche au focus, masque au blur et à Échap', () => {
    const b = document.createElement('button');
    document.body.append(b);
    attachTip(b, 'Explication');
    b.dispatchEvent(new FocusEvent('focus'));
    const tip = document.querySelector<HTMLElement>('[role=tooltip]')!;
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toBe('Explication');
    expect(b.getAttribute('aria-describedby')).toBe(tip.id);
    b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(tip.hidden).toBe(true);
    b.dispatchEvent(new FocusEvent('focus'));
    b.dispatchEvent(new FocusEvent('blur'));
    expect(tip.hidden).toBe(true);
    hideTip();
  });
});
