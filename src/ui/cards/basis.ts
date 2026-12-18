/** Carte Basis (SPEC_FONCTIONNELLE §5.7) : courbe du basis perp/spot en % + écart entre bourses. */
import type { Card, CardContext } from './card';
import { TF_MINUTES } from '@/core/types';
import { MUTED, drawHLine, drawText, fitCanvas } from '@/ui/charts/bars';
import { spanLabel } from './liq';

const C_BASIS = '#f2c94c';
const C_SPREAD = '#4c9ffe';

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

const pct = (v: number, d = 2): string => v.toFixed(d) + '%';

/** Courbes sur une échelle commune (axe en %), ligne zéro incluse. Valeurs d'entrée en fraction. */
function drawLines(c: HTMLCanvasElement, series: { d: number[]; color: string }[]): void {
  const s = fitCanvas(c);
  if (!s) return;
  const { x, w, h } = s;
  const L = 46;
  const B = 14;
  const pw = w - L - 4;
  const ph = h - B - 4;
  x.clearRect(0, 0, w, h);
  const all = series.flatMap((q) => q.d.map((v) => v * 100)).filter(Number.isFinite);
  if (all.length === 0) return;
  let lo = Math.min(0, ...all);
  let hi = Math.max(0, ...all);
  const pad = (hi - lo) * 0.1 || 0.01;
  lo -= pad;
  hi += pad;
  const Y = (v: number): number => 4 + ph - ((v - lo) / (hi - lo)) * ph;
  for (let g = 0; g <= 3; g++) {
    const v = lo + ((hi - lo) * g) / 3;
    drawHLine(x, L, w - 4, Y(v), '#1a2029');
    drawText(x, pct(v, hi - lo < 0.2 ? 3 : 2), L - 4, Y(v) + 3, MUTED, 'right');
  }
  drawHLine(x, L, w - 4, Y(0), '#3a4452');
  const nMax = Math.max(...series.map((q) => q.d.length));
  for (const q of series) {
    if (q.d.length < 2) continue;
    const off = nMax - q.d.length;
    const X = (i: number): number => L + ((i + off) / (nMax - 1)) * pw;
    x.beginPath();
    q.d.forEach((v, i) => (i ? x.lineTo(X(i), Y(v * 100)) : x.moveTo(X(i), Y(v * 100))));
    x.strokeStyle = q.color;
    x.lineWidth = 1.4;
    x.stroke();
  }
}

export function createBasisCard(): Card {
  let canvas: HTMLCanvasElement | null = null;
  let sub: HTMLElement | null = null;
  let last: CardContext | null = null;

  const stat = (color: string, label: string, v: number | undefined): HTMLElement => {
    const sp = el('span', undefined, '● ' + label + ' ');
    sp.style.color = color;
    sp.append(el('b', undefined, v === undefined ? 'n/a' : pct(v * 100, 3)));
    return sp;
  };

  const draw = (): void => {
    if (!canvas || !sub) return;
    sub.replaceChildren();
    const ctx = last;
    if (!ctx) return;
    const { basis, basisSpread } = ctx.snapshot;
    const s = fitCanvas(canvas);
    if (basis.length === 0 && basisSpread.length === 0) {
      s?.x.clearRect(0, 0, s.w, s.h);
      sub.append(el('span', 'na', 'n/a — basis indisponible'));
      return;
    }
    drawLines(canvas, [
      { d: basis, color: C_BASIS },
      { d: basisSpread, color: C_SPREAD },
    ]);
    sub.append(
      stat(C_BASIS, 'basis perp/spot', basis.at(-1)),
      stat(C_SPREAD, 'écart entre bourses', basisSpread.at(-1)),
      el(
        'span',
        undefined,
        `${basis.length} bougies = ${spanLabel((basis.length * TF_MINUTES[ctx.tf]) / 60)}`,
      ),
    );
  };

  return {
    id: 'basis',
    title: 'Basis (futures vs spot)',
    info:
      "Basis = (prix du perpétuel − prix spot) / spot, en %, agrégé sur les bourses (courbe jaune). La courbe bleue donne l'écart de basis entre bourses. " +
      "Lecture : un basis négatif est baissier ; de 0 à 0,08 % c'est une demande saine (haussier) ; au-delà de 0,08 % la surchauffe redevient baissière (jusqu'à 0,18 %). " +
      "Notation : −5 vers −0,05 %, jusqu'à +2,5 entre 0 et 0,08 %, puis de +2,5 à −2,5 vers 0,18 %. Un écart important entre bourses signale de la fragmentation ou de l'arbitrage.",
    mount(body) {
      const cw = el('div', 'cw');
      cw.style.height = '120px';
      canvas = el('canvas');
      canvas.style.cssText = 'width:100%;height:100%;display:block';
      cw.append(canvas);
      sub = el('div', 'st');
      sub.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px 14px;font-size:11.5px;margin-top:6px';
      body.append(cw, sub);
    },
    update(ctx) {
      last = ctx;
      draw();
    },
    resize: draw,
    destroy() {
      canvas = sub = null;
      last = null;
    },
  };
}
