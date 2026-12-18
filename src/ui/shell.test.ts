// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createSimHub } from '@/data/sim';
import { createStore } from '@/store/store';
import type { BiasResult } from '@/core/types';
import { createBiasBar } from './biasbar';
import { createCardFrame, cardStatus } from './card-frame';
import { createHeader } from './header';
import { createReading } from './reading';
import { createCards } from './cards';
import { mountApp } from './app';

afterEach(() => document.body.replaceChildren());

const fam = { net: 10, bull: 20, bear: 10 };
const bias: BiasResult = {
  tf: '1h',
  bull: 40,
  bear: 14,
  neutral: 46,
  net: 26,
  verdict: 'Haussier',
  families: { trend: fam, pos: fam, flow: fam },
};

describe('header', () => {
  it('pastille de biais « Biais 1h · Haussier · +26 », badge SIMULÉ, alertes', () => {
    const h = createHeader({ sim: true, onAsset() {}, onTf() {}, onNotifyChange() {} });
    document.body.append(h.el);
    h.update({
      asset: 'BTC',
      tf: '1h',
      last: 43000,
      open24: 42000,
      bias,
      sources: [
        { venue: 'OKX', state: 'live' },
        { venue: 'Farside', state: 'degraded' },
      ],
      alerts: { active: [{ card: 'funding', tf: '1h', text: 'Funding extrême' }], log: [], notify: false },
    });
    expect(h.el.querySelector('#hBias')!.textContent!.replace(/\s/g, '')).toBe('Biais1h·▲Haussier·+26');
    expect(h.el.textContent).toContain('SIMULÉ');
    expect(h.el.querySelector('#alBtn')!.textContent).toContain('1 active');
    expect(h.el.querySelector('#alBtn')!.getAttribute('aria-expanded')).toBe('false');
    h.el.querySelector<HTMLButtonElement>('#alBtn')!.click();
    expect(h.el.querySelector('#alBtn')!.getAttribute('aria-expanded')).toBe('true');
    expect(h.el.querySelector('#alPanel')!.textContent).toContain('Funding extrême');
    h.destroy();
  });
  it('sélecteurs : callbacks', () => {
    const got: string[] = [];
    const h = createHeader({
      sim: false,
      onAsset: (a) => got.push(a),
      onTf: (t) => got.push(t),
      onNotifyChange() {},
    });
    const sel = h.el.querySelector<HTMLSelectElement>('#selA')!;
    sel.value = 'ETH';
    sel.dispatchEvent(new Event('change'));
    const tf = h.el.querySelector<HTMLSelectElement>('#selTF')!;
    tf.value = '4h';
    tf.dispatchEvent(new Event('change'));
    expect(got).toEqual(['ETH', '4h']);
    expect(h.el.textContent).not.toContain('SIMULÉ');
    h.destroy();
  });
});

describe('biasbar / reading', () => {
  it('notes puis barre ; texte via DOM', () => {
    const b = createBiasBar();
    b.update({
      tf: '1h',
      bias,
      scores: { price: { s: 3, why: '', inputs: {} }, etf: { s: null, why: '', inputs: {} } },
    });
    expect(b.el.firstElementChild!.className).toBe('notes');
    expect(b.el.lastElementChild!.className).toBe('bar');
    expect(b.el.querySelectorAll('.ncards > div').length).toBe(8);
    expect(b.el.textContent).toContain('Biais 1h');
    expect(b.el.textContent).toContain('+26 / 100');
    expect(b.el.textContent).toContain('n/a');
  });
  it('lecture rapide : glyphe + texte', () => {
    const r = createReading();
    const data = Object.fromEntries(
      ['price', 'book', 'funding', 'oi', 'ls', 'liq', 'basis', 'etf'].map((k) => [
        k,
        { text: '<b>x</b>' + k, sign: 1 as const },
      ]),
    ) as Parameters<typeof r.update>[0];
    r.update(data);
    expect(r.el.children.length).toBe(8);
    expect(r.el.querySelector('b')!.textContent).toBe('▲');
    expect(r.el.querySelector('b b')).toBeNull(); // pas d'HTML interprété
  });
});

describe('card-frame', () => {
  it('cadre : titre, ⓘ clavier, étoiles, ⚡, plein écran, états', () => {
    const body: HTMLElement[] = [];
    const frame = createCardFrame(
      { id: 'funding', title: 'Funding', info: 'Info', mount: (b) => body.push(b), update() {}, resize() {} },
      () => {},
    );
    document.body.append(frame.el);
    expect(frame.el.dataset.state).toBe('loading');
    expect(body[0]).toBe(frame.body);
    frame.setScore({ s: -4, why: 'règle', inputs: {} });
    expect(frame.el.querySelector('.stars')!.textContent).toContain('▼');
    expect(frame.el.style.background).toContain('linear-gradient');
    expect(frame.el.style.borderColor).not.toBe('');
    frame.setAlert(true, 'x');
    expect((frame.el.querySelector('.bolt') as HTMLElement).hidden).toBe(false);
    frame.setState('down', new Date(2026, 0, 1, 9, 5).getTime());
    expect(frame.el.querySelector('.card-note')!.textContent).toMatch(/Données indisponibles depuis 09:05/);
    expect((frame.el.querySelector('.info') as HTMLElement).tagName).toBe('BUTTON');
    frame.destroy();
  });
  it('statut agrégé des sources', () => {
    expect(cardStatus('etf', [{ venue: 'OKX', state: 'down' }]).state).toBe('unknown');
    expect(
      cardStatus('funding', [
        { venue: 'OKX', state: 'down', updatedAt: 5 },
        { venue: 'Binance', state: 'down', updatedAt: 9 },
      ]),
    ).toEqual({
      state: 'down',
      since: 9,
    });
    expect(
      cardStatus('funding', [
        { venue: 'OKX', state: 'down' },
        { venue: 'Binance', state: 'live' },
      ]).state,
    ).toBe('degraded');
    expect(cardStatus('etf', [{ venue: 'Farside', state: 'live' }]).state).toBe('live');
  });
});

describe('mountApp (hub simulé)', () => {
  it('monte la grille de 8 cartes, remplit le biais et change de timeframe', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const hub = createSimHub();
    const app = mountApp(root, { hub, store: createStore(), cards: createCards(), sim: true });
    expect(root.querySelectorAll('section.card').length).toBe(8);
    expect(root.querySelector('footer')!.textContent).toContain('pas un conseil financier');
    await new Promise((r) => setTimeout(r, 60));
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(root.querySelector('#hBias')!.textContent).toContain('Biais');
    expect(root.querySelector('#hPrice')!.textContent).not.toBe('—');
    const tf = root.querySelector<HTMLSelectElement>('#selTF')!;
    tf.value = '4h';
    tf.dispatchEvent(new Event('change'));
    expect(location.hash).toMatch(/4h/);
    app.destroy();
    expect(root.textContent).toBe('');
  });
});
