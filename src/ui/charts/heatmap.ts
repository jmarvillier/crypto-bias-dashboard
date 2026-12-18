/** Rendu canvas pur de la heatmap du carnet (bougies + murs de liquidité). Porté de drawHeat/wallInfo du prototype. */
import { heatHalfSpan } from '@/core/book';
import type { Candle, Wall } from '@/core/types';

export const HEAT_CANDLES = 80;
export const HEAT_AXIS_W = 52;

export interface WallHit {
  wall: Wall;
  x0: number;
  x1: number;
  y: number;
  th: number;
}

export interface HeatmapOptions {
  candles: Candle[];
  walls: Wall[];
  /** Mur survolé (surligné + ligne pointillée). */
  hovered?: Wall | null;
  /** Durée d'une bougie en ms. */
  candleMs: number;
  /** Horloge de référence (mur actif = jusqu'à maintenant). */
  now: number;
  tfLabel?: string;
  /** Demi-largeur (fraction du prix) couverte par le carnet profond ; absent = échelle des 80 dernières bougies. */
  coverage?: number;
}

export interface HeatmapResult {
  hits: WallHit[];
  lo: number;
  hi: number;
}

export function fmtPrice(v: number): string {
  if (v >= 1000) return v.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
  if (v >= 10) return v.toFixed(2);
  if (v >= 1) return v.toFixed(3);
  return v.toFixed(4);
}

/** Fourchette de prix des `count` dernières bougies, élargie de 12 % (min 0,4 % du prix). */
export function priceRange(candles: Candle[], count = HEAT_CANDLES): { lo: number; hi: number } | null {
  const n = candles.length;
  if (n === 0) return null;
  const s = Math.max(0, n - count);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = s; i < n; i++) {
    const k = candles[i]!;
    lo = Math.min(lo, k.l);
    hi = Math.max(hi, k.h);
  }
  if (!Number.isFinite(lo + hi) || hi < lo) return null;
  const pd = Math.max((hi - lo) * 0.12, candles[n - 1]!.c * 0.004);
  return { lo: lo - pd, hi: hi + pd };
}

export function drawHeatmap(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  o: HeatmapOptions,
): HeatmapResult {
  const C = o.candles;
  const n = C.length;
  ctx.clearRect(0, 0, w, h);
  const pw = w - HEAT_AXIS_W;
  ctx.fillStyle = '#0a0d12';
  ctx.fillRect(0, 0, pw, h);
  const range =
    o.coverage !== undefined && n > 0
      ? (() => {
          const c = C[n - 1]!.c;
          const hs = heatHalfSpan(C, o.coverage) * c;
          return { lo: c - hs, hi: c + hs };
        })()
      : priceRange(C);
  if (!range || n === 0 || pw <= 0 || h <= 0) {
    ctx.fillStyle = '#7d8798';
    ctx.font = '11px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('Aucune bougie disponible', Math.max(pw, 0) / 2, h / 2);
    return { hits: [], lo: 0, hi: 0 };
  }
  const { lo, hi } = range;
  const V = HEAT_CANDLES;
  const s = n - V; // peut être < 0 si peu de bougies : l'espace reste vide à gauche
  const X = (i: number): number => ((i - s + 0.5) / V) * pw;
  const Y = (v: number): number => h - ((v - lo) / (hi - lo)) * h;
  const t0 = C[Math.max(0, s)]!.t;
  const i0 = Math.max(0, s);
  const idx = (t: number): number => i0 + (t - t0) / o.candleMs;
  const hits: WallHit[] = [];
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, pw, h);
  ctx.clip();
  if (o.coverage !== undefined) {
    const c = C[n - 1]!.c;
    const y0 = Y(c * (1 + o.coverage));
    const y1 = Y(c * (1 - o.coverage));
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    ctx.fillRect(0, y0, pw, y1 - y0);
  }

  for (const k of o.walls) {
    if (k.price < lo || k.price > hi) continue;
    let a = Math.max(idx(k.startT), i0);
    const b = Math.min(idx(k.endT ?? o.now) + 1, n);
    if (b <= a) continue;
    // Carnet profond : un mur récent reste lisible (largeur minimale ≈ 8 % de la zone de tracé).
    if (o.coverage !== undefined && k.endT === undefined) a = Math.min(a, b - V * 0.08);
    const hot = o.hovered === k;
    const x0 = ((a - s) / V) * pw;
    const ww = ((b - a) / V) * pw;
    const th = o.coverage !== undefined ? 2 + k.z * 4 : 1 + k.z * 3.2;
    const y = Y(k.price);
    hits.push({ wall: k, x0, x1: x0 + ww, y, th });
    ctx.fillStyle = hot ? 'rgba(255,236,150,1)' : `rgba(242,201,76,${0.18 + 0.78 * k.z})`;
    ctx.fillRect(x0, y - 1 - (hot ? 1 : 0), ww, th + (hot ? 2 : 0));
    if (hot) {
      ctx.strokeStyle = 'rgba(255,236,150,.9)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(pw, y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  const bw = Math.max(1, (pw / V) * 0.62);
  for (let i = Math.max(0, s); i < n; i++) {
    const k = C[i]!;
    const col = k.c >= k.o ? '#26a69a' : '#ef5350';
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(X(i), Y(k.h));
    ctx.lineTo(X(i), Y(k.l));
    ctx.stroke();
    ctx.fillRect(X(i) - bw / 2, Math.min(Y(k.o), Y(k.c)), bw, Math.max(1, Math.abs(Y(k.o) - Y(k.c))));
  }
  ctx.restore();
  const ly = Y(C[n - 1]!.c);
  ctx.strokeStyle = 'rgba(232,237,245,.5)';
  ctx.setLineDash([2, 3]);
  ctx.beginPath();
  ctx.moveTo(0, ly);
  ctx.lineTo(pw, ly);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#7d8798';
  ctx.font = '10px system-ui';
  ctx.textAlign = 'right';
  for (let g = 0; g <= 4; g++) {
    const v = lo + ((hi - lo) * g) / 4;
    ctx.fillText(fmtPrice(v), w - 2, Y(v) + 3);
  }
  ctx.textAlign = 'left';
  ctx.fillText(`murs de liquidité (jaune, survole pour le détail) · bougies ${o.tfLabel ?? ''}`, 6, 11);
  return { hits, lo, hi };
}

/** Mur le plus proche du curseur (tolérance 2 px en x, 6 px en y), comme le prototype. */
export function hitTest(hits: WallHit[], mx: number, my: number): WallHit | null {
  let best: WallHit | null = null;
  let bd = Infinity;
  for (const g of hits) {
    if (mx < g.x0 - 2 || mx > g.x1 + 2) continue;
    const d = Math.abs(my - (g.y + g.th / 2 - 1));
    if (d <= 6 && d < bd) {
      bd = d;
      best = g;
    }
  }
  return best;
}

export function fmtDuration(ms: number): string {
  const h = Math.max(0, ms) / 3600000;
  if (h < 1) return `${Math.round(h * 60)} min`;
  if (h < 48) return `${+h.toFixed(1)} h`;
  return `${+(h / 24).toFixed(1)} j`;
}

export interface WallInfo {
  side: string;
  isAsk: boolean;
  priceText: string;
  sizeM: number;
  dist: number;
  exchange: string;
  age: string;
  life: string;
  touched: boolean;
  hint: string;
}

export function wallInfo(k: Wall, mid: number, now: number): WallInfo {
  const isAsk = k.side === 'ask';
  return {
    side: isAsk ? 'Mur vendeur (ask)' : 'Mur acheteur (bid)',
    isAsk,
    priceText: fmtPrice(k.price),
    sizeM: k.usd / 1e6,
    dist: (k.price / mid - 1) * 100,
    exchange: k.venue,
    age: fmtDuration(now - k.startT),
    life: fmtDuration((k.endT ?? now) - k.startT),
    touched: k.touched,
    hint: isAsk
      ? "résistance potentielle : le prix peut buter dessus, ou l'aspirer en cas de squeeze"
      : 'support potentiel : le prix peut rebondir dessus, ou le chasser en cas de cassure',
  };
}
