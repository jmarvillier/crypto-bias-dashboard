import type { Card, CardContext } from './card';
import {
  COLORS,
  drawLineChart,
  formatMoney,
  formatPct,
  mk,
  setupCanvas,
  spanLabel,
  statSpan,
} from '../charts/lines';
import { TF_MINUTES } from '@/core/types';

const WIN = 200;
const LOOKBACK = 24;

export type OiReading =
  | 'Nouveaux longs (tendance saine)'
  | 'Nouveaux shorts'
  | 'Short squeeze, mouvement fragile'
  | 'Capitulation / clôtures de positions'
  | 'Neutre';

/** Lecture parmi les 4 cas (prix × OI) ; neutre si les deux variations < 0,5 σ. */
export function readOiPrice(dPrice: number, dOi: number, sigPrice: number, sigOi: number): OiReading {
  if (Math.abs(dPrice) <= 0.5 * sigPrice && Math.abs(dOi) <= 0.5 * sigOi) return 'Neutre';
  if (dPrice >= 0) return dOi >= 0 ? 'Nouveaux longs (tendance saine)' : 'Short squeeze, mouvement fragile';
  return dOi >= 0 ? 'Nouveaux shorts' : 'Capitulation / clôtures de positions';
}

function sigma(a: number[]): number {
  const r: number[] = [];
  for (let i = 1; i < a.length; i++) if (a[i - 1]) r.push(a[i]! / a[i - 1]! - 1);
  if (r.length < 2) return 0;
  const m = r.reduce((s, v) => s + v, 0) / r.length;
  return Math.sqrt(r.reduce((s, v) => s + (v - m) ** 2, 0) / r.length) * Math.sqrt(LOOKBACK);
}

export function createOiCard(): Card {
  let stats: HTMLElement, na: HTMLElement, canvas: HTMLCanvasElement;
  let oi: number[] = [],
    pr: number[] = [];

  function draw(): void {
    if (!canvas || oi.length < 2) return;
    const p = setupCanvas(canvas);
    if (!p) return;
    drawLineChart(
      p.ctx,
      p.w,
      p.h,
      [
        { d: oi, color: COLORS.gray, fill: 'rgba(138,147,163,.12)' },
        { d: pr, color: COLORS.blue, norm: true, lw: 1.2 },
      ],
      { fmt: formatMoney, left: 56 },
    );
  }

  return {
    id: 'oi',
    title: 'OI vs prix',
    info:
      "Open interest agrégé (gris) superposé au prix (bleu) : l'OI mesure les positions ouvertes, donc l'argent frais engagé.\n" +
      'Quatre lectures : prix ↑ + OI ↑ = nouveaux longs (tendance saine, haussier) ; prix ↓ + OI ↑ = nouveaux shorts (baissier) ; prix ↑ + OI ↓ = short squeeze, mouvement fragile (haussier atténué ×0,4) ; prix ↓ + OI ↓ = capitulation, rebond possible (haussier atténué ×0,3).\n' +
      'Intensité normalisée par la volatilité habituelle ; sous 0,5 σ sur les deux axes : neutre. Alerte si |Δ OI| > 4 % sur 24 bougies.',
    mount(body) {
      na = mk('div', { cls: 'na', text: 'n/a — open interest indisponible' });
      na.style.display = 'none';
      canvas = mk('canvas', { style: 'width:100%;height:130px;display:block' });
      stats = mk('div', {
        cls: 'stats',
        style: 'display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;margin-top:6px',
      });
      body.replaceChildren(na, canvas, stats);
    },
    update(ctx: CardContext) {
      const s = ctx.snapshot;
      // séries alignées sur leur fin (même pas) ; un trou dans la fenêtre = n/a, jamais de décalage ni d'invention
      const n = Math.min(WIN, s.oi.length, s.candles.length);
      oi = s.oi.slice(-n).map((x) => x.oiUsd);
      pr = s.candles.slice(-n).map((k) => k.c);
      if (oi.some((v) => !Number.isFinite(v)) || pr.some((v) => !Number.isFinite(v))) oi = pr = [];
      stats.replaceChildren();
      const ok = oi.length > LOOKBACK;
      na.style.display = ok ? 'none' : '';
      canvas.style.display = ok ? 'block' : 'none';
      if (!ok) {
        oi = pr = [];
        return;
      }
      const dOi = oi[oi.length - 1]! / oi[oi.length - 1 - LOOKBACK]! - 1,
        dPr = pr[pr.length - 1]! / pr[pr.length - 1 - LOOKBACK]! - 1;
      const reading = readOiPrice(dPr, dOi, sigma(pr), sigma(oi));
      const w = spanLabel((LOOKBACK * TF_MINUTES[ctx.tf]) / 60);
      stats.append(
        statSpan('OI', formatMoney(oi[oi.length - 1]!)),
        statSpan(`Δ OI ${w}`, formatPct(dOi * 100), dOi >= 0 ? 'up' : 'dn'),
        statSpan(`Δ prix ${w}`, formatPct(dPr * 100), dPr >= 0 ? 'up' : 'dn'),
        mk('span', { text: '— prix (bleu) · OI (gris)', style: 'color:#8a93a3' }),
        mk('span', { style: 'flex-basis:100%' }, 'Lecture : ', mk('b', { text: reading })),
      );
      draw();
    },
    resize: draw,
  };
}
