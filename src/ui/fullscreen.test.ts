// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFullscreen } from './fullscreen';
import { createPopover } from './popover';

afterEach(() => {
  document.body.replaceChildren();
  document.body.className = '';
});

function card() {
  const el = document.createElement('section');
  el.className = 'card';
  const b = document.createElement('button');
  b.className = 'fsb';
  el.append(b);
  document.body.append(el);
  return { el, b };
}
const esc = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

describe('fullscreen', () => {
  it('ouvre : classe fs, scroll bloqué, redessin rAF', async () => {
    const onResize = vi.fn();
    const fs = createFullscreen({ onResize });
    const { el, b } = card();
    fs.toggle(el);
    expect(el.classList.contains('fs')).toBe(true);
    expect(document.body.classList.contains('fsopen')).toBe(true);
    expect(b.textContent).toBe('✕');
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(onResize).toHaveBeenCalled();
    fs.destroy();
  });
  it('Échap ferme le plein écran et rend le focus au bouton', () => {
    const fs = createFullscreen({ onResize: () => {} });
    const { el, b } = card();
    fs.toggle(el);
    esc();
    expect(fs.current()).toBeNull();
    expect(document.body.classList.contains('fsopen')).toBe(false);
    expect(document.activeElement).toBe(b);
    fs.destroy();
  });
  it("Échap ferme d'abord le popover, puis le plein écran", () => {
    const fs = createFullscreen({ onResize: () => {} });
    const { el } = card();
    const trigger = document.createElement('button');
    const panel = document.createElement('div');
    document.body.append(trigger, panel);
    const pop = createPopover({ trigger, panel, mode: 'click' });
    fs.toggle(el);
    trigger.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(pop.isOpen()).toBe(false);
    expect(fs.current()).toBe(el);
    esc();
    expect(fs.current()).toBeNull();
    pop.destroy();
    fs.destroy();
  });
  it("l'ouverture ferme les popovers", () => {
    const fs = createFullscreen({ onResize: () => {} });
    const { el } = card();
    const trigger = document.createElement('button');
    const panel = document.createElement('div');
    document.body.append(trigger, panel);
    const pop = createPopover({ trigger, panel, mode: 'click' });
    trigger.click();
    fs.toggle(el);
    expect(pop.isOpen()).toBe(false);
    pop.destroy();
    fs.destroy();
  });
});
