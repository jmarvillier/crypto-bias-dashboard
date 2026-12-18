// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { closeAllPopovers, createPopover, hasOpenPopover } from './popover';

function setup(mode: 'click' | 'hover' = 'click') {
  const wrap = document.createElement('div');
  const trigger = document.createElement('button');
  const panel = document.createElement('div');
  const inner = document.createElement('button');
  panel.append(inner);
  if (mode === 'hover') trigger.append(panel);
  else wrap.append(trigger, panel);
  document.body.append(mode === 'hover' ? trigger : wrap);
  const outside = document.createElement('p');
  document.body.append(outside);
  const h = createPopover({ trigger, panel, mode });
  return { trigger, panel, inner, outside, h };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('popover', () => {
  it('toggle au clic sur le déclencheur + aria-expanded', () => {
    const { trigger, panel, h } = setup();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(panel.hidden).toBe(true);
    trigger.click();
    expect(h.isOpen()).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(panel.hidden).toBe(false);
    trigger.click();
    expect(h.isOpen()).toBe(false);
    h.destroy();
  });
  it('un clic dans le panneau ne ferme pas, un clic extérieur ferme', () => {
    const { trigger, inner, outside, h } = setup();
    trigger.click();
    inner.click();
    expect(h.isOpen()).toBe(true);
    outside.click();
    expect(h.isOpen()).toBe(false);
    h.destroy();
  });
  it('Échap (capture) ferme, rend le focus au déclencheur et bloque la propagation', () => {
    const { trigger, inner, h } = setup();
    let bubbled = false;
    window.addEventListener('keydown', () => (bubbled = true));
    trigger.click();
    inner.focus();
    const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.body.dispatchEvent(ev);
    expect(h.isOpen()).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(bubbled).toBe(false);
    expect(ev.defaultPrevented).toBe(true);
    h.destroy();
  });
  it('ouvrir un popover ferme les autres ; closeAll', () => {
    const a = setup();
    const b = setup();
    a.trigger.click();
    b.trigger.click();
    expect(a.h.isOpen()).toBe(false);
    expect(hasOpenPopover()).toBe(true);
    closeAllPopovers();
    expect(hasOpenPopover()).toBe(false);
    a.h.destroy();
    b.h.destroy();
  });
  it('mode hover : focus ouvre, sortie du focus ferme', () => {
    const { trigger, h } = setup('hover');
    trigger.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(h.isOpen()).toBe(true);
    trigger.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
    expect(h.isOpen()).toBe(false);
    h.destroy();
  });
});
