/** Carte Carnet d'ordres · heatmap · DOM (SPEC_FONCTIONNELLE §5.2). */
import type { Card, CardContext } from './card';
import type { BookLevel, Wall } from '@/core/types';
import { TF_MINUTES } from '@/core/types';
import { bookWindow, bucketBook, DOM_BUCKETS } from '@/core/book';
import { drawHeatmap, fmtPrice, hitTest, wallInfo, type WallHit } from '@/ui/charts/heatmap';

const RED = '#ef5350';
const GREEN = '#26a69a';
const LEVELS = 8;
/** Rafraîchissement du carnet (heatmap + DOM) : au plus une fois par REFRESH_MS, pour que l'écran ne « vibre » pas. */
const REFRESH_MS = 2000;
/** Hauteur réservée du DOM : 2×8 lignes de 16 px + ligne du milieu, pour éviter tout saut de mise en page. */
const DOM_HEIGHT = 2 * LEVELS * 16 + 34;

const INFO =
  'Photographie de la liquidité passive (ordres limites en attente).\n' +
  "Heatmap : les traits jaunes sont de gros murs d'ordres. Plus ils sont épais et vifs, plus l'ordre est gros. Le prix est souvent attiré vers ces niveaux, ou rebondit dessus.\n" +
  'DOM (ladder) : tailles par niveau juste au-dessus (rouge, vendeurs) et en dessous (vert, acheteurs) du prix.\n' +
  'Attention : un mur peut être retiré à tout moment (spoofing). À croiser avec le prix, jamais seul.';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  css = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (css) e.style.cssText = css;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function createBookCard(): Card {
  let ctx: CardContext | null = null;
  let canvas: HTMLCanvasElement;
  let tip: HTMLDivElement;
  let dom: HTMLDivElement;
  let empty: HTMLDivElement;
  let hits: WallHit[] = [];
  let hovered: Wall | null = null;
  let lastRefresh = 0;
  let lastKey = '';

  function draw(): void {
    if (!canvas || !ctx) return;
    const snap = ctx.snapshot;
    const r = canvas.getBoundingClientRect();
    const w = Math.round(r.width);
    const h = Math.round(r.height);
    if (w === 0 || h === 0) {
      hits = [];
      hovered = null;
      hideTip();
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const g = canvas.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const res = drawHeatmap(g, w, h, {
      candles: snap.candles,
      walls: snap.walls,
      hovered,
      candleMs: TF_MINUTES[ctx.tf] * 60000,
      now: snap.now,
      tfLabel: ctx.tf,
      coverage: snap.depth ? bookWindow(snap.depth, ctx.tf) : undefined,
    });
    hits = res.hits;
  }

  function hideTip(): void {
    tip.style.display = 'none';
  }

  function onMove(ev: MouseEvent): void {
    if (!ctx) return;
    const r = canvas.getBoundingClientRect();
    const mx = ev.clientX - r.left;
    const my = ev.clientY - r.top;
    const best = hitTest(hits, mx, my);
    const prev = hovered;
    hovered = best ? best.wall : null;
    canvas.style.cursor = best ? 'pointer' : 'default';
    if (!best) {
      hideTip();
      if (prev) draw();
      return;
    }
    const c = ctx.snapshot.candles;
    const mid = c[c.length - 1]?.c ?? ctx.snapshot.last;
    const i = wallInfo(best.wall, mid, ctx.snapshot.now);
    tip.textContent = '';
    const head = el('b', `color:${i.isAsk ? RED : GREEN}`, i.side);
    tip.append(head, document.createTextNode(` · ${i.priceText}`));
    const line = (label: string, strong?: string, rest = ''): void => {
      tip.append(document.createElement('br'), document.createTextNode(label));
      if (strong !== undefined) tip.append(el('b', '', strong));
      if (rest) tip.append(document.createTextNode(rest));
    };
    line('Taille : ', `${i.sizeM.toFixed(1)} M$`);
    line('Distance au prix : ', `${i.dist >= 0 ? '+' : ''}${i.dist.toFixed(2)}%`);
    line(`Bourse : ${i.exchange}`);
    line(`Posé depuis : ${i.age} · actif sur ${i.life}`);
    line(`Touché par le prix : ${i.touched ? 'oui' : 'non (vierge)'}`);
    tip.append(document.createElement('br'), el('span', 'color:#7d8798', i.hint));
    tip.style.display = 'block';
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    tip.style.left = `${Math.max(4, Math.min(mx + 14, r.width - tw - 4))}px`;
    tip.style.top = `${Math.max(4, Math.min(my - th - 10 < 4 ? my + 16 : my - th - 10, r.height - th - 4))}px`;
    if (prev !== hovered) draw();
  }

  function onLeave(): void {
    const prev = hovered;
    hovered = null;
    hideTip();
    canvas.style.cursor = 'default';
    if (prev) draw();
  }

  function row(p: number, usd: number, max: number, c: string): HTMLDivElement {
    const d = el(
      'div',
      'display:grid;grid-template-columns:70px 54px 1fr;gap:6px;align-items:center;height:16px',
    );
    d.append(el('span', `color:${c}`, fmtPrice(p)), el('span', '', `${(usd / 1e6).toFixed(2)}M`));
    const bar = el(
      'div',
      `height:11px;border-radius:2px;background:${c};opacity:.55;width:${max > 0 ? Math.min(100, (usd / max) * 100) : 0}%`,
    );
    d.append(bar);
    return d;
  }

  function renderDom(): void {
    if (!ctx) return;
    dom.textContent = '';
    const snap = ctx.snapshot;
    const bk = snap.depth ? bucketBook(snap.depth, ctx.tf, DOM_BUCKETS) : null;
    const asks = bk ? bk.asks : snap.book.asks;
    const bids = bk ? bk.bids : snap.book.bids;
    if (asks.length === 0 || bids.length === 0) {
      empty.style.display = 'block';
      dom.style.display = 'none';
      return;
    }
    empty.style.display = 'none';
    dom.style.display = 'block';
    // asks triés du plus proche au plus loin ; on affiche les 8 plus proches, le plus loin en haut.
    const A: BookLevel[] = [...asks].sort((a, b) => a.price - b.price).slice(0, LEVELS);
    const B: BookLevel[] = [...bids].sort((a, b) => b.price - a.price).slice(0, LEVELS);
    const max = Math.max(...A.map((l) => l.usd), ...B.map((l) => l.usd));
    for (let i = A.length - 1; i >= 0; i--) dom.append(row(A[i]!.price, A[i]!.usd, max, RED));
    const bestAsk = snap.depth?.asks[0]?.price ?? A[0]!.price;
    const bestBid = snap.depth?.bids[0]?.price ?? B[0]!.price;
    const mid = (bestAsk + bestBid) / 2;
    const spread = ((bestAsk - bestBid) / mid) * 100;
    const m = el(
      'div',
      'text-align:center;padding:3px;margin:2px 0;border-top:1px solid #232b36;border-bottom:1px solid #232b36;font-weight:700',
      fmtPrice(mid) + ' ',
    );
    m.append(el('span', 'font-weight:400;color:#7d8798', `spread ${spread.toFixed(3)}%`));
    dom.append(m);
    for (const l of B) dom.append(row(l.price, l.usd, max, GREEN));
  }

  return {
    id: 'book',
    title: "Carnet d'ordres · heatmap · DOM",
    info: INFO,
    mount(body) {
      body.textContent = '';
      const cw = el('div', 'position:relative;width:100%;height:200px');
      canvas = el('canvas');
      canvas.style.cssText = 'display:block;width:100%;height:100%';
      tip = el(
        'div',
        'position:absolute;display:none;pointer-events:none;z-index:5;background:#0f141b;border:1px solid #2a3340;border-radius:6px;padding:6px 8px;font-size:11.5px;line-height:1.45;max-width:260px;color:#e8edf5',
      );
      cw.append(canvas, tip);
      dom = el(
        'div',
        `font-size:11.5px;font-variant-numeric:tabular-nums;margin-top:6px;min-height:${DOM_HEIGHT}px`,
      );
      empty = el(
        'div',
        'display:none;margin-top:6px;font-size:12px;color:#7d8798;text-align:center',
        'Carnet indisponible : aucune donnée de profondeur reçue pour le moment.',
      );
      body.append(cw, dom, empty);
      canvas.addEventListener('mousemove', onMove);
      canvas.addEventListener('mouseleave', onLeave);
    },
    update(c) {
      ctx = c;
      if (hovered) {
        const h = hovered;
        hovered =
          c.snapshot.walls.find(
            (k) => k.venue === h.venue && k.side === h.side && k.price === h.price && k.startT === h.startT,
          ) ?? null;
        if (!hovered) hideTip();
      }
      // Throttle : on ne redessine que toutes les REFRESH_MS, ou tout de suite si l'actif / timeframe change.
      const key = `${c.asset}|${c.tf}`;
      const t = Date.now();
      if (key === lastKey && t - lastRefresh < REFRESH_MS) return;
      lastKey = key;
      lastRefresh = t;
      draw();
      renderDom();
    },
    resize() {
      draw();
    },
    destroy() {
      canvas?.removeEventListener('mousemove', onMove);
      canvas?.removeEventListener('mouseleave', onLeave);
    },
  };
}
