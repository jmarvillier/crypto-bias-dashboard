import type { Card, CardContext } from './card';
import { COLORS, drawLineChart, mk, setupCanvas, spanLabel, statSpan } from '../charts/lines';

const MAX_RATE = 0.0003; // barre pleine à ±0,03 %

export function createFundingCard(): Card {
  let rows: HTMLElement, stats: HTMLElement, src: HTMLElement, na: HTMLElement, canvas: HTMLCanvasElement;
  let hist: number[] = [];

  function draw(): void {
    if (!canvas || hist.length < 2) return;
    const p = setupCanvas(canvas);
    if (!p) return;
    drawLineChart(
      p.ctx,
      p.w,
      p.h,
      [{ d: hist.map((v) => v * 100), color: COLORS.yellow, fill: 'rgba(242,201,76,.1)' }],
      {
        zero: true,
        fmt: (v) => v.toFixed(3),
        left: 44,
      },
    );
  }

  return {
    id: 'funding',
    title: 'Funding',
    info:
      "Taux de financement des perpétuels : ce que paient les longs aux shorts (si positif) ou l'inverse (si négatif), par bourse puis en moyenne.\n" +
      "Lecture contrarienne : un funding moyen > +0,01 % signale des longs surchargés (baissier, jusqu'à −5 vers +0,05 %) ; < −0,005 % des shorts surchargés (haussier, jusqu'à +5 vers −0,035 %) ; entre les deux, neutre.\n" +
      'Alerte si |funding moyen| > 0,03 %.',
    mount(body) {
      rows = mk('div');
      na = mk('div', { cls: 'na', text: 'n/a — funding indisponible' });
      na.style.display = 'none';
      canvas = mk('canvas', { style: 'width:100%;height:110px;display:block' });
      stats = mk('div', {
        cls: 'stats',
        style: 'display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;margin-top:6px',
      });
      src = mk('div', { style: 'font-size:11px;color:#7d8798;margin-top:4px' });
      body.replaceChildren(rows, na, canvas, stats, src);
    },
    update(ctx: CardContext) {
      const f = ctx.snapshot.funding.filter((x) => Number.isFinite(x.rate));
      hist = ctx.snapshot.fundingHist.filter((v) => Number.isFinite(v));
      rows.replaceChildren();
      stats.replaceChildren();
      src.textContent = '';
      na.style.display = f.length ? 'none' : '';
      if (!f.length) hist = [];
      canvas.style.display = hist.length >= 2 ? 'block' : 'none';
      for (const x of f) {
        const pct = x.rate * 100,
          wd = Math.min(50, (Math.abs(x.rate) / MAX_RATE) * 50),
          c = x.rate >= 0 ? COLORS.up : COLORS.dn;
        const bar = mk('i', {
          style: `position:absolute;top:0;bottom:0;${x.rate >= 0 ? 'left:50%' : `left:${50 - wd}%`};width:${wd}%;background:${c}`,
        });
        rows.append(
          mk(
            'div',
            {
              cls: 'frow',
              style:
                'display:grid;grid-template-columns:90px 1fr 70px;gap:8px;align-items:center;font-size:12px;margin:3px 0',
            },
            mk('span', { text: x.venue }),
            mk(
              'div',
              {
                cls: 'fbar',
                style: 'position:relative;height:8px;background:#0e1217;border-radius:4px;overflow:hidden',
              },
              bar,
            ),
            mk('b', { text: `${pct.toFixed(4)} %`, style: `color:${c};text-align:right` }),
          ),
        );
      }
      if (f.length) {
        const avg = f.reduce((s, x) => s + x.rate, 0) / f.length;
        stats.append(
          statSpan('moyenne', `${(avg * 100).toFixed(4)} %`),
          statSpan('annualisé', `${(avg * 3 * 365 * 100).toFixed(1)} %`),
        );
        if (hist.length) {
          stats.append(statSpan('historique', spanLabel(hist.length * 8)));
        }
        src.textContent = `Bourses fournisseuses : ${f.map((x) => x.venue).join(', ')}`;
      }
      draw();
    },
    resize: draw,
  };
}
