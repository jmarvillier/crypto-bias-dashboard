/** Carte Liquidations (SPEC_FONCTIONNELLE §5.6) : histogramme longs/shorts + flux des 6 dernières. */
import type { Card, CardContext } from './card';
import type { TF } from '@/core/types';
import { TF_MINUTES } from '@/core/types';
import { drawDualBars, fitCanvas, money } from '@/ui/charts/bars';

const BARS = 24;

/** Durée lisible : « 24 h », « 6 j », « 24 sem ». */
export function spanLabel(hours: number): string {
  if (hours < 1) return Math.round(hours * 60) + ' min';
  if (hours < 48) return +hours.toFixed(1) + ' h';
  if (hours < 24 * 60) return +(hours / 24).toFixed(1) + ' j';
  return +(hours / 168).toFixed(1) + ' sem';
}

export function windowTitle(tf: TF, n = BARS): string {
  return `Liquidations ${spanLabel((n * TF_MINUTES[tf]) / 60)}`;
}

function hhmm(t: number, withDate: boolean): string {
  const d = new Date(t);
  const day = withDate
    ? String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' '
    : '';
  return day + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function px(v: number): string {
  return v >= 1000
    ? v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
    : v >= 10
      ? v.toFixed(2)
      : v >= 1
        ? v.toFixed(3)
        : v.toFixed(4);
}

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

export function createLiqCard(): Card {
  let title = 'Liquidations';
  let canvas: HTMLCanvasElement | null = null;
  let sub: HTMLElement | null = null;
  let note: HTMLElement | null = null;
  let feed: HTMLElement | null = null;
  let last: CardContext | null = null;

  const draw = (): void => {
    if (!canvas || !sub || !note || !feed) return;
    const ctx = last;
    sub.replaceChildren();
    feed.replaceChildren();
    note.textContent = '';
    if (!ctx) return;
    const { liqBuckets, liqFeed } = ctx.snapshot;
    const win = liqBuckets.slice(-BARS);
    const s = fitCanvas(canvas);
    if (win.length === 0) {
      s?.x.clearRect(0, 0, s.w, s.h);
      sub.append(el('span', 'na', 'n/a — liquidations indisponibles'));
      return;
    }
    if (s) {
      drawDualBars(
        s,
        win.map((k) => k.short),
        win.map((k) => k.long),
        { upLabel: 'shorts liquidés ↑', downLabel: 'longs liquidés ↓' },
      );
    }
    const tfh = TF_MINUTES[ctx.tf] / 60;
    for (const n of [1, 4, 24]) {
      const part = win.slice(-n);
      if (part.length < n) continue;
      const l = part.reduce((a, k) => a + k.long, 0);
      const sh = part.reduce((a, k) => a + k.short, 0);
      const span = el('span', undefined, spanLabel(n * tfh) + ' ');
      span.append(el('b', 'dn', money(l)), ' longs · ', el('b', 'up', money(sh)), ' shorts');
      sub.append(span);
    }
    if (win.length < BARS && win[0])
      note.textContent = `depuis ${hhmm(win[0].t, ctx.snapshot.now - win[0].t > 86_400_000)} (historique de la session)`;
    const rows = liqFeed.slice(-6).reverse();
    if (rows.length === 0) feed.append(el('div', 'na', 'n/a — aucune liquidation récente'));
    for (const f of rows) {
      const row = el('div');
      const isLong = f.side === 'long';
      row.append(
        el('span', isLong ? 'dn' : 'up', isLong ? 'LONG liquidé' : 'SHORT liquidé'),
        ` ${money(f.usd)} @ ${px(f.price)} `,
        el('span', undefined, '· ' + f.venue),
      );
      (row.lastChild as HTMLElement).style.opacity = '0.6';
      feed.append(row);
    }
  };

  return {
    id: 'liq',
    get title() {
      return title;
    },
    info:
      'Liquidations forcées de positions à effet de levier, agrégées par bougie (24 bougies, la fenêtre suit le timeframe). ' +
      'Barres vertes au-dessus : shorts liquidés ; barres rouges en dessous : longs liquidés. ' +
      'Lecture : le côté qui subit les liquidations domine ; des longs liquidés en force sont baissiers, des shorts liquidés en force haussiers. ' +
      'Notation : déséquilibre longs/shorts, zone morte sous 10 %, note = −6 × déséquilibre bornée à ±5. ' +
      'Le flux en dessous liste les 6 dernières liquidations (sens, montant, prix, bourse).',
    mount(body) {
      const cw = el('div', 'cw');
      cw.style.height = '150px';
      canvas = el('canvas');
      canvas.style.cssText = 'width:100%;height:100%;display:block';
      cw.append(canvas);
      sub = el('div', 'st');
      sub.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px 14px;font-size:11.5px;margin-top:6px';
      note = el('div', 'neu');
      note.style.cssText = 'font-size:11px;margin-top:2px';
      feed = el('div', 'feed');
      body.append(cw, sub, note, feed);
    },
    update(ctx) {
      last = ctx;
      title = windowTitle(ctx.tf, Math.min(BARS, ctx.snapshot.liqBuckets.length || BARS));
      draw();
    },
    resize: draw,
    destroy() {
      canvas = sub = note = feed = null;
      last = null;
    },
  };
}
