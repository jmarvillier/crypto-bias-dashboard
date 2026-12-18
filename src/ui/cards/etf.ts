/** Carte Flux ETF (SPEC_FONCTIONNELLE §5.8) : flux nets quotidiens sur 12 jours en M$, n/a hors BTC/ETH. */
import type { Card, CardContext } from './card';
import { BAR_DN, BAR_UP, drawBars, drawHLine, drawText, fitCanvas } from '@/ui/charts/bars';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function createEtfCard(): Card {
  let box: HTMLElement | null = null;
  let cw: HTMLElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let badge: HTMLElement | null = null;
  let sum: HTMLElement | null = null;
  let last: CardContext | null = null;

  const draw = (): void => {
    if (!box || !cw || !canvas || !badge || !sum || !last) return;
    const ctx = last;
    const E = ctx.snapshot.etf;
    const weekly = ctx.tf === '1W';
    badge.textContent = `Donnée J-1 · net ${weekly ? 'hebdomadaire' : 'journalier'} (M$)`;
    box.querySelector('.na')?.remove();
    sum.replaceChildren();
    if (!E || E.length === 0) {
      badge.textContent = '';
      cw.style.display = 'none';
      box.append(el('div', 'na', `n/a — pas d'ETF spot US pour ${ctx.asset} (disponible pour BTC et ETH)`));
      return;
    }
    cw.style.display = '';
    const s = fitCanvas(canvas);
    if (!s) return;
    const { x, w, h } = s;
    const M = E.map((v) => v / 1e6);
    const L = 52;
    const pw = w - L - 4;
    const mx = (Math.max(...M.map(Math.abs)) || 1) * 1.15;
    const y0 = h / 2 - 4;
    const Y = (v: number): number => y0 - (v / mx) * (y0 - 8);
    const X = (i: number): number => L + ((i + 0.5) / M.length) * pw;
    const bw = (pw / M.length) * 0.55;
    x.clearRect(0, 0, w, h);
    drawHLine(x, L, L + pw, y0);
    drawBars(x, M, X, y0, Y, bw, (v) => (v >= 0 ? BAR_UP : BAR_DN));
    M.forEach((v, i) =>
      drawText(x, v.toFixed(0), X(i), v >= 0 ? Y(v) - 3 : Y(v) + 11, '#9aa4b4', 'center', '10px system-ui'),
    );
    let c = 0;
    const cum = M.map((v) => (c += v));
    const a = Math.min(...cum);
    const b = Math.max(...cum);
    x.beginPath();
    cum.forEach((v, i) => {
      const yy = h - 6 - ((v - a) / (b - a || 1)) * (h - 14);
      if (i) x.lineTo(X(i), yy);
      else x.moveTo(X(i), yy);
    });
    x.strokeStyle = '#f2c94c';
    x.lineWidth = 1.4;
    x.stroke();
    const tot = cum[cum.length - 1] ?? 0;
    const lab = el(
      'b',
      tot >= 0 ? 'up' : 'dn',
      `cumul ${M.length} ${weekly ? 'sem' : 'j'} : ${tot.toFixed(0)} M$`,
    );
    sum.append(lab, ' · ', el('span', 'neu', '— cumul (courbe jaune)'));
  };

  return {
    id: 'etf',
    title: 'Flux ETF',
    info:
      'Flux nets quotidiens des ETF spot américains (BTC et ETH), en millions de dollars, sur 12 jours ; barres vertes = entrées, rouges = sorties, courbe jaune = cumul. ' +
      "Donnée J-1 : publiée une fois par jour, elle n'est pas temps réel. En timeframe 1W, les valeurs sont cumulées par semaine. " +
      'Non disponible (n/a) pour les actifs sans ETF spot. ' +
      "Notation : somme des 5 dernières périodes ; entrées = haussier, sorties = baissier, normalisé par le flux « normal » de l'actif.",
    mount(body) {
      box = el('div');
      badge = el('div', 'neu');
      badge.style.cssText = 'font-size:11px;margin-bottom:4px';
      cw = el('div', 'cw');
      cw.style.height = '120px';
      canvas = el('canvas');
      canvas.style.cssText = 'width:100%;height:100%;display:block';
      cw.append(canvas);
      sum = el('div');
      sum.style.cssText = 'font-size:11.5px;margin-top:4px';
      box.append(badge, cw, sum);
      body.append(box);
    },
    update(ctx) {
      last = ctx;
      draw();
    },
    resize: draw,
    destroy() {
      box = cw = canvas = badge = sum = null;
      last = null;
    },
  };
}
