/**
 * Carte « Prix / Vegas / Pivots » (SPEC_FONCTIONNELLE §5.1) : bougies du timeframe (≈150 visibles), EMA12, volume,
 * sous-graphes MACD 12-26-9 et OBV, tunnels Vegas MTF, pivots, panneau de réglages repliable.
 */
import { buildTunnels } from '@/core/vegas';
import { pivotSegments } from '@/core/pivots';
import { divergences, ema, hvp, macd, obv } from '@/core/indicators';
import type { Divergence } from '@/core/indicators';
import { TF_MINUTES } from '@/core/types';
import type { Tunnel } from '@/core/types';
import type { Config } from '@/store/types';
import type { Card, CardContext } from './card';
import {
  fmtPrice,
  drawCandles,
  drawEma,
  drawGrid,
  drawLastPrice,
  drawMacdPane,
  drawPriceDivs,
  drawObvPane,
  drawTimeAxis,
  drawVolume,
  makeGeo,
  AXIS_W,
  priceRange,
  txt,
  MUTED,
} from '@/ui/charts/candles';
import { drawNotReady, drawOffScreen, drawTunnels, tunnelArrow, tunnelExtent } from '@/ui/charts/tunnels';
import type { OffScreen } from '@/ui/charts/tunnels';
import { drawPivots, pivotExtent, visibleSegments } from '@/ui/charts/pivots';
import { createSettingsPanel, type SettingsPanel } from '@/ui/settings/panel';

/** Nombre de bougies visibles par défaut (prototype : 150). */
export const VIEW = 150;
const MIN_VIEW = 15;
const MAX_VIEW = 1000;
/** Marge vide à droite par défaut (en bougies) : les dernières bougies ne collent plus à l'axe des prix. */
const RIGHT_PAD = 12;

/** Fenêtre visible : `view` bougies, bord droit = n + pad (pad < 0 : on a reculé dans l'historique). */
export interface ViewState {
  view: number;
  pad: number;
}
export function clampView(v: ViewState, n: number): ViewState {
  const view = Math.max(MIN_VIEW, Math.min(MAX_VIEW, Math.min(v.view, Math.max(n + RIGHT_PAD, MIN_VIEW))));
  // Le bord droit reste dans [min(view, n), n + view/2] : on ne quitte jamais l'historique ni ne part dans le vide.
  const minRight = Math.min(view, n);
  const pad = Math.max(minRight - n, Math.min(Math.round(view / 2), v.pad));
  return { view, pad };
}

const STYLE_ID = 'pc-price-style';
const CSS = `
.pc-root{display:flex;flex-direction:column;gap:0}
.pc-cw{position:relative;width:100%;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
.pc-cw canvas{display:block;width:100%;height:100%;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
.pc-xh{position:absolute;left:0;height:0;border-top:1px solid rgba(213,219,229,.28);pointer-events:none;display:none}
.pc-xv{position:absolute;top:0;width:0;border-left:1px solid rgba(213,219,229,.28);pointer-events:none;display:none}
.pc-xl{position:absolute;right:0;width:${AXIS_W}px;height:16px;line-height:16px;text-align:center;font:bold 11px system-ui;background:#3a4558;color:#fff;pointer-events:none;display:none;transform:translateY(-8px)}
.pc-cw.pan canvas{cursor:crosshair}
.pc-cw.pan canvas{cursor:grab;touch-action:pan-y}.pc-cw.pan.drag canvas{cursor:grabbing}
.pc-hint{display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:10px;color:var(--mut,#7d8798);margin:4px 0 0}.pc-reset{font-size:11px;padding:3px 10px}
.pc-ctl{margin:0 0 8px}
.pc-head{background:var(--card,#10151c);color:var(--tx,#e8edf5);border:1px solid var(--line,#232b36);border-radius:6px;padding:4px 10px;font-size:12px;cursor:pointer}
.pc-head:hover{border-color:var(--mut,#7d8798)}
.pc-cfgbody{margin-top:8px}.pc-cfgbody[hidden]{display:none}
.pc-chips{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;font-size:11px;color:var(--mut,#7d8798)}
.pc-tgs{display:flex;gap:4px;flex-wrap:wrap;align-items:center;margin-right:8px}
.pc-tg{display:inline-flex;align-items:center;gap:5px;border:1px solid var(--line,#232b36);background:#0e1217;color:var(--mut,#7d8798);border-radius:6px;padding:2px 7px;font:inherit;font-size:11px;cursor:pointer}
.pc-tg i{width:8px;height:8px;border-radius:2px;background:var(--c);opacity:.35}
.pc-tg.on{color:var(--tx,#e8edf5);border-color:var(--c);background:#161c25}.pc-tg.on i{opacity:1}
.pc-cfgp{margin-top:8px;border:1px solid var(--line,#232b36);background:#0e1217;border-radius:8px;padding:8px 12px;font-size:12px;color:var(--tx,#e8edf5);max-height:300px;overflow:auto}
.pc-cfgp h4{margin:10px 0 4px;font-size:11px;letter-spacing:.05em;text-transform:uppercase;color:var(--mut,#7d8798)}.pc-cfgp h4:first-child{margin-top:0}
.pc-rw{display:flex;gap:8px 10px;align-items:center;margin:3px 0;flex-wrap:wrap}
.pc-cfgp label{display:inline-flex;gap:6px;align-items:center}
.pc-cfgp input[type=color]{width:26px;height:20px;border:1px solid var(--line,#232b36);padding:0;background:none;cursor:pointer}
.pc-cfgp input[type=number]{width:46px;background:var(--card,#10151c);color:var(--tx,#e8edf5);border:1px solid var(--line,#232b36);border-radius:4px;padding:1px 4px}
.pc-cfgp select{font-size:12px;padding:2px 4px;font-weight:400}
.pc-cfgp input[type=range]{width:90px}
`;

interface Canvas2D {
  x: CanvasRenderingContext2D;
  w: number;
  h: number;
}
function prepare(c: HTMLCanvasElement): Canvas2D | null {
  const r = c.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return null;
  const x = c.getContext('2d');
  if (!x) return null;
  const d = window.devicePixelRatio || 1;
  c.width = Math.max(1, Math.round(r.width * d));
  c.height = Math.max(1, Math.round(r.height * d));
  x.setTransform(d, 0, 0, d, 0, 0);
  return { x, w: r.width, h: r.height };
}

export interface PriceModel {
  e12: number[];
  macd: { macd: number[]; signal: number[]; hist: number[] };
  obv: number[];
  hvp: number[];
  divMacd: Divergence[];
  divObv: Divergence[];
  tunnels: (Tunnel | null)[];
  segs: ReturnType<typeof visibleSegments>;
}
export function computeModel(ctx: CardContext): PriceModel {
  const { snapshot, cfg } = ctx;
  const C = snapshot.candles;
  const closes = C.map((k) => k.c);
  const mac = macd(closes, 12, 26, 9);
  const o = obv(C);
  return {
    e12: ema(closes, 12),
    macd: mac,
    obv: o,
    hvp: hvp(C),
    divMacd: divergences(C, mac.macd),
    divObv: divergences(C, o),
    tunnels: buildTunnels(snapshot, cfg),
    segs: cfg.pivOn ? visibleSegments(pivotSegments(snapshot, cfg), cfg) : [],
  };
}

function tunnelFlags(m: PriceModel, cfg: Config, close: number, n: number) {
  const arrows = cfg.tun.map((_, i) => tunnelArrow(m.tunnels[i], close, n));
  const notReady = cfg.tun.map((t, i) => {
    const z = m.tunnels[i];
    return !!z && t.on && cfg.tunOn && !(z.ready && z.lo.length >= n);
  });
  return { arrows, notReady };
}

export function createPriceCard(): Card {
  let body: HTMLElement | null = null;
  let root: HTMLElement | null = null;
  let panel: SettingsPanel | null = null;
  let cMain: HTMLCanvasElement | null = null;
  let cMacd: HTMLCanvasElement | null = null;
  let cObv: HTMLCanvasElement | null = null;
  let cTime: HTMLCanvasElement | null = null;
  let wMain: HTMLElement | null = null;
  let wMacd: HTMLElement | null = null;
  let wObv: HTMLElement | null = null;
  let wTime: HTMLElement | null = null;
  let ro: ResizeObserver | null = null;
  let last: CardContext | null = null;
  let lastW = 0;
  let lastH = 0;
  let vs: ViewState = { view: VIEW, pad: RIGHT_PAD };
  let xhLine: HTMLElement | null = null;
  let xhLabel: HTMLElement | null = null;
  let xvLine: HTMLElement | null = null;
  let hoverX: number | null = null;
  /** Dernier Y (px, relatif au canvas principal) du pointeur ; null = pas de réticule. */
  let hoverY: number | null = null;
  let lastG: { lo: number; hi: number; ph: number; pw: number } | null = null;

  /** Ligne horizontale très légère + prix sous le curseur / le doigt (à la TradingView). */
  const updateCross = () => {
    if (!xhLine || !xhLabel || !xvLine) return;
    const g = lastG;
    if (hoverY === null || hoverX === null || !g || hoverY < 0 || hoverY > g.ph) {
      xhLine.style.display = xhLabel.style.display = xvLine.style.display = 'none';
      return;
    }
    const price = g.lo + ((g.ph - hoverY) / g.ph) * (g.hi - g.lo);
    xhLine.style.top = xhLabel.style.top = `${hoverY}px`;
    xhLine.style.width = `${g.pw}px`;
    const inPlot = hoverX >= 0 && hoverX <= g.pw;
    xvLine.style.left = `${hoverX}px`;
    xvLine.style.height = `${g.ph}px`;
    xvLine.style.display = inPlot ? 'block' : 'none';
    xhLabel.textContent = fmtPrice(price);
    xhLine.style.display = xhLabel.style.display = 'block';
  };
  const bindCross = (el: HTMLElement) => {
    const set = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      hoverY = ev.clientY - r.top;
      hoverX = ev.clientX - r.left;
      updateCross();
    };
    const clear = () => {
      hoverY = hoverX = null;
      updateCross();
    };
    el.addEventListener('pointermove', set);
    el.addEventListener('pointerdown', set);
    el.addEventListener('pointerleave', clear);
    // Tactile : le réticule disparaît quand le doigt se lève (la souris, elle, survole sans appuyer).
    el.addEventListener('pointerup', (ev) => ev.pointerType !== 'mouse' && clear());
    el.addEventListener('pointercancel', clear);
    xhLine = document.createElement('div');
    xhLine.className = 'pc-xh';
    xvLine = document.createElement('div');
    xvLine.className = 'pc-xv';
    xhLabel = document.createElement('div');
    xhLabel.className = 'pc-xl';
    el.append(xhLine, xvLine, xhLabel);
  };

  const wrap = (canvas: HTMLCanvasElement): HTMLElement => {
    const w = document.createElement('div');
    w.className = 'pc-cw';
    w.append(canvas);
    return w;
  };

  const layout = () => {
    if (!wMain || !wMacd || !wObv || !wTime || !body) return;
    const fs = !!body.closest('.fs') || !!document.fullscreenElement?.contains(body);
    const vh = window.innerHeight;
    wMain.style.height = fs ? `${Math.round(vh * 0.5)}px` : '330px';
    wMacd.style.height = fs ? `${Math.round(vh * 0.11)}px` : '78px';
    wObv.style.height = fs ? `${Math.round(vh * 0.11)}px` : '62px';
    wTime.style.height = '22px';
  };

  const resetView = () => {
    vs = { view: VIEW, pad: RIGHT_PAD };
    render();
  };

  /** Zoom (molette), déplacement (glisser), réinitialisation (double-clic) sur les trois canvas. */
  const bindInteractions = (el: HTMLElement) => {
    el.classList.add('pan');
    const plotW = () => Math.max(1, el.getBoundingClientRect().width - AXIS_W);
    el.addEventListener(
      'wheel',
      (ev) => {
        const n = last?.snapshot.candles.length ?? 0;
        if (!n) return;
        ev.preventDefault();
        const r = el.getBoundingClientRect();
        const f = Math.max(0, Math.min(1, (ev.clientX - r.left) / plotW()));
        const k = Math.exp(Math.max(-100, Math.min(100, ev.deltaY)) * 0.0015);
        const view = vs.view * k;
        // On garde la bougie sous le curseur immobile.
        const right = n + vs.pad;
        const idx = right - vs.view + f * vs.view;
        const newRight = idx + (1 - f) * view;
        vs = clampView({ view, pad: newRight - n }, n);
        render();
      },
      { passive: false },
    );
    // Pointeurs actifs : 1 = déplacement, 2 = pincement (zoom centré sur le milieu des doigts).
    const ptrs = new Map<number, { x: number; y: number }>();
    let drag: { x: number; pad: number } | null = null;
    let pinch: { dist: number; view: number } | null = null;
    const dist = () => {
      const [a, b] = [...ptrs.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const startDrag = () => {
      const p = [...ptrs.values()][0];
      drag = p ? { x: p.x, pad: vs.pad } : null;
    };
    el.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      el.setPointerCapture?.(ev.pointerId);
      if (ptrs.size === 2) {
        drag = null;
        pinch = { dist: dist(), view: vs.view };
      } else if (ptrs.size === 1) startDrag();
      el.classList.add('drag');
    });
    el.addEventListener('pointermove', (ev) => {
      if (!ptrs.has(ev.pointerId)) return;
      ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      const n = last?.snapshot.candles.length ?? 0;
      if (!n) return;
      if (pinch && ptrs.size === 2) {
        const d = dist();
        if (d < 10 || pinch.dist < 10) return;
        const [a, b] = [...ptrs.values()];
        const r = el.getBoundingClientRect();
        const f = Math.max(0, Math.min(1, ((a!.x + b!.x) / 2 - r.left) / plotW()));
        const view = pinch.view * (pinch.dist / d); // doigts qui s'écartent = on zoome (moins de bougies)
        const idx = n + vs.pad - vs.view + f * vs.view;
        vs = clampView({ view, pad: idx + (1 - f) * view - n }, n);
        render();
      } else if (drag) {
        const dBars = ((ev.clientX - drag.x) / plotW()) * vs.view;
        vs = clampView({ view: vs.view, pad: drag.pad - dBars }, n);
        render();
      }
    });
    const end = (ev: PointerEvent) => {
      ptrs.delete(ev.pointerId);
      pinch = null;
      if (ptrs.size === 1)
        startDrag(); // un doigt levé : on continue en déplacement
      else drag = null;
      if (!ptrs.size) el.classList.remove('drag');
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('dblclick', resetView);
    // iOS : empêche la sélection de texte / loupe au toucher ou appui long sur le graphique.
    el.addEventListener('selectstart', (ev) => ev.preventDefault());
    el.addEventListener('contextmenu', (ev) => ev.preventDefault());
  };

  const render = () => {
    if (!last || !cMain || !cMacd || !cObv || !cTime || !panel) return;
    const ctx = last;
    const { snapshot, cfg } = ctx;
    const C = snapshot.candles;
    const n = C.length;
    const model = computeModel(ctx);
    const flags = n ? tunnelFlags(model, cfg, C[n - 1]!.c, n) : { arrows: [], notReady: [] };
    panel.sync(cfg, flags.arrows, flags.notReady);
    if (!n) return;

    const main = prepare(cMain);
    if (main) {
      const { x, w, h } = main;
      vs = clampView(vs, n);
      const right = n + vs.pad;
      const s = Math.max(0, Math.floor(right - vs.view));
      const e = Math.min(n, Math.ceil(right));
      const extra: number[] = cfg.autoscale
        ? [...tunnelExtent(model.tunnels, n, s, e), ...pivotExtent(model.segs)]
        : [];
      const [lo, hi] = priceRange(C, s, Math.max(e, s + 1), extra);
      const g = makeGeo(w, h, n, vs.view, lo, hi, right);
      lastG = { lo, hi, ph: g.ph, pw: g.pw };
      drawGrid(x, g);
      x.save();
      x.beginPath();
      x.rect(0, 0, g.pw, g.ph);
      x.clip();
      const tun = drawTunnels(x, g, model.tunnels, cfg);
      drawCandles(x, g, C);
      drawEma(x, g, model.e12);
      drawPriceDivs(x, g, C, model.divMacd, model.divObv);
      const tfMs = TF_MINUTES[snapshot.tf] * 60000;
      const pOff = drawPivots(x, g, model.segs, cfg, C, tfMs);
      x.restore();
      const off: OffScreen = { up: [...tun.off.up, ...pOff.up], dn: [...tun.off.dn, ...pOff.dn] };
      drawOffScreen(x, g, off);
      drawNotReady(x, g, tun.notReady);
      drawLastPrice(x, g, C);
      drawVolume(x, g, C);
      txt(x, 'EMA12 (blanc) · niveaux hors écran listés avec ▲ ▼', 6, 12, MUTED);
      updateCross();
    }
    const m = prepare(cMacd);
    if (m) drawMacdPane(m.x, m.w, m.h, { ...model.macd, hvp: model.hvp, div: model.divMacd }, vs.view, n + vs.pad);
    const o = prepare(cObv);
    if (o) drawObvPane(o.x, o.w, o.h, model.obv, vs.view, n + vs.pad, model.divObv);
    const t = prepare(cTime);
    if (t) drawTimeAxis(t.x, t.w, t.h, C, TF_MINUTES[snapshot.tf] * 60000, vs.view, n + vs.pad);
  };

  return {
    id: 'price',
    title: 'Prix / Vegas / Pivots',
    info:
      'Bougies du timeframe choisi (≈150 visibles), EMA 12 (blanche), volume, MACD 12-26-9 et OBV. ' +
      'Les tunnels Vegas MTF sont formés des EMA 144/169/233 calculées sur leur propre timeframe : 3 courbes (basse, médiane = EMA169, haute) et un fond entre les extrêmes. ' +
      'Les boutons de tunnel indiquent ▲ (prix au-dessus), ▼ (en dessous) ou ◆ (dedans). Les pivots sont calculés sur la période précédente (jour, semaine, mois, année). ' +
      "Les niveaux hors zone sont listés avec ▲ ▼. Notation (±5) : position du prix par rapport au tunnel 144/169/233 en ATR (−3…+3), alignement multi-timeframe (±1), signe de l'histogramme MACD (±1).",
    mount(b) {
      body = b;
      if (!document.getElementById(STYLE_ID)) {
        const st = document.createElement('style');
        st.id = STYLE_ID;
        st.textContent = CSS;
        document.head.append(st);
      }
      root = document.createElement('div');
      root.className = 'pc-root';
      panel = createSettingsPanel((fn) => last?.patchConfig(fn));
      cMain = document.createElement('canvas');
      cMacd = document.createElement('canvas');
      cObv = document.createElement('canvas');
      cTime = document.createElement('canvas');
      cMain.setAttribute('role', 'img');
      cMain.setAttribute('aria-label', 'Graphique des prix avec tunnels Vegas et pivots');
      wMain = wrap(cMain);
      wMacd = wrap(cMacd);
      wObv = wrap(cObv);
      wTime = wrap(cTime);
      for (const w of [wMain, wMacd, wObv, wTime]) bindInteractions(w);
      bindCross(wMain);
      const hint = document.createElement('div');
      hint.className = 'pc-hint';
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'pc-head pc-reset';
      reset.textContent = '⟲ Réinitialiser la vue';
      reset.addEventListener('click', resetView);
      const txtHint = document.createElement('span');
      txtHint.textContent = 'Molette / pincement : zoom · glisser : déplacer · double-clic : réinitialiser';
      hint.append(reset, txtHint);
      root.append(panel.root, wMain, wTime, wMacd, wObv, hint);
      b.append(root);
      layout();
      if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver((entries) => {
          const w = entries[0]?.contentRect.width ?? 0;
          const h = entries[0]?.contentRect.height ?? 0;
          if (Math.abs(w - lastW) < 1 && Math.abs(h - lastH) < 1) return;
          lastW = w;
          lastH = h;
          layout();
          render();
        });
        ro.observe(root);
      }
    },
    update(ctx) {
      last = ctx;
      render();
    },
    resize() {
      layout();
      render();
    },
    destroy() {
      ro?.disconnect();
      ro = null;
      root?.remove();
      xhLine = xhLabel = xvLine = lastG = hoverY = hoverX = null;
      root = panel = cMain = cMacd = cObv = cTime = wMain = wMacd = wObv = wTime = body = null;
      lastW = lastH = 0;
      vs = { view: VIEW, pad: RIGHT_PAD };
      last = null;
    },
  };
}
