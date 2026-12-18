import type { Card, CardContext } from './card';
import { drawOscillator, mk, setupCanvas, spanLabel, statSpan } from '../charts/lines';
import { waveTrend } from '@/core/indicators';
import { TF_MINUTES } from '@/core/types';

const WIN = 200;

export function createLsCard(): Card {
  let stats: HTMLElement, na: HTMLElement, canvas: HTMLCanvasElement;
  let wt1: number[] = [],
    wt2: number[] = [];

  function draw(): void {
    if (!canvas || wt1.length < 2) return;
    const p = setupCanvas(canvas);
    if (p) drawOscillator(p.ctx, p.w, p.h, wt1, wt2, { max: 100, zones: [40, 80] });
  }

  return {
    id: 'ls',
    title: 'Ratio L/S',
    info:
      "Ratio long/short des comptes (sentiment de la foule), lissé par l'oscillateur WaveTrend (ligne verte, signal rouge, histogramme bleu).\n" +
      'Lecture contrarienne : WT > +40 = trop de longs (baissier) ; WT < −40 = trop de shorts (haussier) ; au-delà de ±80 = extrême (5 étoiles). Les points marquent les croisements des deux lignes.',
    mount(body) {
      na = mk('div', { cls: 'na', text: 'n/a — ratio long/short indisponible' });
      na.style.display = 'none';
      canvas = mk('canvas', { style: 'width:100%;height:130px;display:block' });
      stats = mk('div', {
        cls: 'stats',
        style: 'display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;margin-top:6px',
      });
      body.replaceChildren(na, canvas, stats);
    },
    update(ctx: CardContext) {
      const ratios = ctx.snapshot.ls
        .map((x) => x.ratio)
        .filter((v) => Number.isFinite(v))
        .slice(-WIN);
      stats.replaceChildren();
      const ok = ratios.length >= 22;
      na.style.display = ok ? 'none' : '';
      canvas.style.display = ok ? 'block' : 'none';
      if (!ok) {
        wt1 = wt2 = [];
        return;
      }
      const wt = waveTrend(ratios);
      wt1 = wt.wt1;
      wt2 = wt.wt2;
      const r = ratios[ratios.length - 1]!,
        lg = (r / (1 + r)) * 100,
        w = wt1[wt1.length - 1]!;
      stats.append(
        statSpan('ratio L/S', r.toFixed(2)),
        statSpan('longs', `${lg.toFixed(1)} %`),
        statSpan('WT', w.toFixed(0), w > 40 ? 'dn' : w < -40 ? 'up' : undefined),
        statSpan(`${ratios.length} bougies =`, spanLabel((ratios.length * TF_MINUTES[ctx.tf]) / 60)),
      );
      draw();
    },
    resize: draw,
  };
}
