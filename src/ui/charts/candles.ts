/**
 * Primitives de rendu canvas 2D de la carte Prix : bougies, volume, EMA, dernier prix, sous-graphes MACD / OBV.
 * Toutes les fonctions sont pures vis-à-vis du contexte 2D passé en paramètre (aucun accès au DOM).
 * Portage fidèle de `drawMain` / `drawMacd` / `drawObv` du prototype (docs/prototype/index.html).
 */
import type { Candle } from '@/core/types';
import type { Divergence } from '@/core/indicators';

/** Marge droite réservée aux libellés de prix (prototype : LM = 58). */
export const AXIS_W = 58;
export const UP = '#26a69a';
export const DOWN = '#ef5350';
export const MUTED = '#7d8798';

/** Géométrie du graphe principal : fenêtre visible [s, n) et projections prix/indice → pixels. */
export interface Geo {
  w: number;
  h: number;
  /** Largeur de la zone de tracé (hors axe des prix). */
  pw: number;
  /** Hauteur de la zone de tracé (hors volume). */
  ph: number;
  /** Hauteur réservée au volume. */
  hv: number;
  /** Première bougie visible, nombre total de bougies, nombre de bougies visibles (largeur de fenêtre). */
  s: number;
  n: number;
  V: number;
  /** Fin (exclue) des bougies à tracer : min(n, bord droit) ; le bord droit peut dépasser n (marge vide). */
  end: number;
  lo: number;
  hi: number;
  X(i: number): number;
  Y(v: number): number;
}

/** Entier RVB d'une couleur #rgb / #rrggbb (blanc si invalide). */
function rgbInt(hex: string): number {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  const v = parseInt(h.slice(0, 6), 16);
  return Number.isFinite(v) ? v : 0xffffff;
}
export function hexA(hex: string, a: number): string {
  const v = rgbInt(hex);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`;
}
/** Éclaircit une couleur (étiquettes sur fond sombre). */
export function lite(hex: string): string {
  const v = rgbInt(hex);
  const m = (c: number) => Math.round(c + (255 - c) * 0.45);
  return `rgb(${m((v >> 16) & 255)},${m((v >> 8) & 255)},${m(v & 255)})`;
}
export function fmtPrice(v: number): string {
  if (!Number.isFinite(v)) return '—';
  return v >= 1000
    ? v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
    : v >= 10
      ? v.toFixed(2)
      : v >= 1
        ? v.toFixed(3)
        : v.toFixed(4);
}
export function txt(
  x: CanvasRenderingContext2D,
  s: string,
  px: number,
  py: number,
  col: string,
  align: CanvasTextAlign = 'left',
  font = '11px system-ui',
): void {
  x.fillStyle = col;
  x.textAlign = align;
  x.font = font;
  x.fillText(s, px, py);
}
/** Courbe `A[i]` pour i dans [s, n) ; les valeurs non finies interrompent le tracé. */
export function linePath(
  x: CanvasRenderingContext2D,
  A: ArrayLike<number>,
  X: (i: number) => number,
  Y: (v: number) => number,
  s: number,
  n: number,
  col: string,
  lw = 1,
): void {
  x.beginPath();
  let pen = false;
  for (let i = s; i < n; i++) {
    const v = A[i];
    if (v === undefined || !Number.isFinite(v)) {
      pen = false;
      continue;
    }
    if (pen) x.lineTo(X(i), Y(v));
    else x.moveTo(X(i), Y(v));
    pen = true;
  }
  x.strokeStyle = col;
  x.lineWidth = lw;
  x.stroke();
}
/** Fond rempli entre deux courbes A (aller) et B (retour). */
export function bandPath(
  x: CanvasRenderingContext2D,
  A: ArrayLike<number>,
  B: ArrayLike<number>,
  X: (i: number) => number,
  Y: (v: number) => number,
  s: number,
  n: number,
  col: string,
): void {
  // Segments contigus où lo ET hi sont finis (les NaN de chauffe ne doivent pas fausser le polygone).
  let i = s;
  while (i < n) {
    while (i < n && !(Number.isFinite(A[i]) && Number.isFinite(B[i]))) i++;
    const a = i;
    while (i < n && Number.isFinite(A[i]) && Number.isFinite(B[i])) i++;
    if (i - a < 2) continue;
    x.beginPath();
    for (let j = a; j < i; j++) x[j === a ? 'moveTo' : 'lineTo'](X(j), Y(A[j]!));
    for (let j = i - 1; j >= a; j--) x.lineTo(X(j), Y(B[j]!));
    x.closePath();
    x.fillStyle = col;
    x.fill();
  }
}

/** Plus bas / plus haut des bougies visibles, étendus par `extra`, avec 7 % de marge. */
export function priceRange(
  C: readonly Candle[],
  s: number,
  n: number,
  extra: readonly number[] = [],
): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = s; i < n; i++) {
    lo = Math.min(lo, C[i]!.l);
    hi = Math.max(hi, C[i]!.h);
  }
  for (const v of extra) {
    if (!Number.isFinite(v)) continue;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
  if (hi <= lo) {
    const d = Math.abs(hi) * 0.01 || 1;
    return [lo - d, hi + d];
  }
  const pd = (hi - lo) * 0.07;
  return [lo - pd, hi + pd];
}

/**
 * `right` = indice (fractionnaire) du bord droit de la fenêtre, par défaut n (dernière bougie collée au bord).
 * Le déplacement (pan) et le zoom ne font que changer `view` et `right`.
 */
export function makeGeo(
  w: number,
  h: number,
  n: number,
  view: number,
  lo: number,
  hi: number,
  right: number = n,
): Geo {
  const V = Math.max(1, Math.min(view, Math.max(right, 1)));
  const s0 = right - V;
  const s = s0;
  const first = Math.max(0, Math.floor(s));
  const end = Math.max(first, Math.min(n, Math.ceil(right)));
  const pw = Math.max(1, w - AXIS_W);
  const hv = h * 0.18;
  const ph = h - hv - 4;
  return {
    w,
    h,
    pw,
    ph,
    hv,
    s: first,
    n,
    V,
    end,
    lo,
    hi,
    X: (i) => ((i - s0 + 0.5) / V) * pw,
    Y: (v) => ph - ((v - lo) / (hi - lo)) * ph,
  };
}

/** Quadrillage horizontal + libellés de prix sur l'axe de droite. */
export function drawGrid(x: CanvasRenderingContext2D, g: Geo): void {
  x.clearRect(0, 0, g.w, g.h);
  for (let k = 0; k <= 5; k++) {
    const v = g.lo + ((g.hi - g.lo) * k) / 5;
    const y = g.Y(v);
    x.strokeStyle = '#1a2029';
    x.lineWidth = 1;
    x.beginPath();
    x.moveTo(0, y);
    x.lineTo(g.pw, y);
    x.stroke();
    txt(x, fmtPrice(v), g.w - 2, y + 3, MUTED, 'right');
  }
}

export function drawCandles(x: CanvasRenderingContext2D, g: Geo, C: readonly Candle[]): void {
  const bw = Math.max(1, (g.pw / g.V) * 0.68);
  x.lineWidth = 1;
  for (let i = g.s; i < g.end; i++) {
    const k = C[i]!;
    const col = k.c >= k.o ? UP : DOWN;
    x.strokeStyle = col;
    x.fillStyle = col;
    x.beginPath();
    x.moveTo(g.X(i), g.Y(k.h));
    x.lineTo(g.X(i), g.Y(k.l));
    x.stroke();
    x.fillRect(g.X(i) - bw / 2, Math.min(g.Y(k.o), g.Y(k.c)), bw, Math.max(1, Math.abs(g.Y(k.o) - g.Y(k.c))));
  }
}

/** Volume en bas du graphe principal. */
export function drawVolume(x: CanvasRenderingContext2D, g: Geo, C: readonly Candle[]): void {
  let mv = 0;
  for (let i = g.s; i < g.end; i++) mv = Math.max(mv, C[i]!.v);
  if (mv <= 0) return;
  const bw = Math.max(1, (g.pw / g.V) * 0.68);
  for (let i = g.s; i < g.end; i++) {
    const k = C[i]!;
    x.fillStyle = k.c >= k.o ? 'rgba(38,166,154,.45)' : 'rgba(239,83,80,.45)';
    const bh = (k.v / mv) * g.hv;
    x.fillRect(g.X(i) - bw / 2, g.h - bh, bw, bh);
  }
}

/** Ligne pointillée du dernier prix + étiquette colorée sur l'axe. */
export function drawLastPrice(x: CanvasRenderingContext2D, g: Geo, C: readonly Candle[]): void {
  const k = C[g.n - 1]!;
  const ly = g.Y(k.c);
  x.strokeStyle = '#d5dbe5';
  x.lineWidth = 1;
  x.setLineDash([2, 3]);
  x.beginPath();
  x.moveTo(0, ly);
  x.lineTo(g.pw, ly);
  x.stroke();
  x.setLineDash([]);
  x.fillStyle = k.c >= k.o ? UP : DOWN;
  x.fillRect(g.pw, ly - 8, AXIS_W, 16);
  txt(x, fmtPrice(k.c), g.w - 3, ly + 4, '#fff', 'right', 'bold 11px system-ui');
}

export function drawEma(
  x: CanvasRenderingContext2D,
  g: Geo,
  e: ArrayLike<number>,
  col = 'rgba(255,255,255,.75)',
): void {
  linePath(x, e, g.X, g.Y, g.s, g.end, col, 1);
}

export interface MacdData {
  hist: readonly number[];
  macd: readonly number[];
  signal: readonly number[];
  /** HVP 0‑100 : fond violet quand < HVP_LOW (compression de volatilité). */
  hvp?: readonly number[];
  div?: readonly Divergence[];
}

export const HVP_LOW = 20;
const BULL = '#26a69a';
const BEAR = '#ef5350';

/** Traits reliant les extrêmes de l'indicateur en divergence avec le prix. */
function drawDivs(
  x: CanvasRenderingContext2D,
  divs: readonly Divergence[] | undefined,
  A: readonly number[],
  X: (i: number) => number,
  Y: (v: number) => number,
  s: number,
  e: number,
): void {
  if (!divs) return;
  for (const d of divs) {
    if (d.i2 < s || d.i1 >= e) continue;
    const col = d.kind === 'bull' ? BULL : BEAR;
    const x1 = X(d.i1);
    const y1 = Y(A[d.i1]!);
    const x2 = X(d.i2);
    const y2 = Y(A[d.i2]!);
    x.strokeStyle = col;
    x.fillStyle = col;
    x.lineWidth = 1.6;
    x.beginPath();
    x.moveTo(x1, y1);
    x.lineTo(x2, y2);
    x.stroke();
    for (const [px, py] of [[x1, y1], [x2, y2]] as const) {
      x.beginPath();
      x.arc(px, py, 2.5, 0, Math.PI * 2);
      x.fill();
    }
  }
}

/** Sous-graphe MACD 12·26·9 : histogramme (4 teintes) + lignes MACD / signal. */
export function drawMacdPane(
  x: CanvasRenderingContext2D,
  w: number,
  h: number,
  d: MacdData,
  view: number,
  right?: number,
): void {
  x.clearRect(0, 0, w, h);
  const n = d.hist.length;
  const r = right ?? n;
  const V = Math.max(1, Math.min(view, Math.max(r, 1)));
  const s0 = r - V;
  const s = Math.max(0, Math.floor(s0));
  const e = Math.min(n, Math.ceil(r));
  const pw = Math.max(1, w - AXIS_W);
  const X = (i: number) => ((i - s0 + 0.5) / V) * pw;
  let m = 0;
  for (let i = s; i < e; i++) {
    for (const v of [d.hist[i]!, d.macd[i]!, d.signal[i]!])
      if (Number.isFinite(v)) m = Math.max(m, Math.abs(v));
  }
  m = m * 1.1 || 1;
  const Y = (v: number) => h / 2 - (v / m) * (h / 2);
  x.strokeStyle = '#1a2029';
  x.lineWidth = 1;
  x.beginPath();
  x.moveTo(0, h / 2);
  x.lineTo(pw, h / 2);
  x.stroke();
  if (d.hvp) {
    x.fillStyle = 'rgba(168,85,247,0.22)';
    const cw = pw / V;
    for (let i = s; i < e; i++) {
      const q = d.hvp[i];
      if (q !== undefined && Number.isFinite(q) && q < HVP_LOW) x.fillRect(X(i) - cw / 2, 0, cw + 0.5, h);
    }
  }
  const bw = Math.max(1, (pw / V) * 0.6);
  for (let i = s; i < e; i++) {
    const v = d.hist[i]!;
    if (!Number.isFinite(v)) continue;
    const g = v >= (d.hist[i - 1] ?? 0);
    x.fillStyle = v >= 0 ? (g ? '#26a69a' : '#1c6e66') : g ? '#a33e3c' : '#ef5350';
    x.fillRect(X(i) - bw / 2, Math.min(Y(v), h / 2), bw, Math.abs(Y(v) - h / 2));
  }
  linePath(x, d.macd, X, Y, s, e, '#4c9ffe');
  linePath(x, d.signal, X, Y, s, e, '#f2994a');
  drawDivs(x, d.div, d.macd, X, Y, s, e);
  txt(x, d.hvp ? `MACD 12·26·9 · fond violet = HVP < ${HVP_LOW}` : 'MACD 12·26·9', 6, 11, MUTED);
}

/** Divergences sur le prix : trait entre les deux pivots (mèches hautes ou basses). Plein = MACD, pointillé = OBV seul. */
export function drawPriceDivs(
  x: CanvasRenderingContext2D,
  g: Geo,
  C: readonly Candle[],
  macdDivs: readonly Divergence[],
  obvDivs: readonly Divergence[],
): void {
  const seen = new Map<string, { d: Divergence; solid: boolean }>();
  for (const [list, solid] of [[obvDivs, false], [macdDivs, true]] as const) {
    for (const d of list) {
      const key = `${d.kind}:${d.p1}:${d.p2}`;
      const prev = seen.get(key);
      seen.set(key, { d, solid: solid || !!prev?.solid });
    }
  }
  for (const { d, solid } of seen.values()) {
    if (d.p2 < g.s || d.p1 >= g.end) continue;
    const bull = d.kind === 'bull';
    const col = bull ? BULL : BEAR;
    const a = bull ? C[d.p1]!.l : C[d.p1]!.h;
    const b = bull ? C[d.p2]!.l : C[d.p2]!.h;
    x.strokeStyle = col;
    x.fillStyle = col;
    x.lineWidth = 1.6;
    x.setLineDash(solid ? [] : [5, 4]);
    x.beginPath();
    x.moveTo(g.X(d.p1), g.Y(a));
    x.lineTo(g.X(d.p2), g.Y(b));
    x.stroke();
    x.setLineDash([]);
    for (const [px, py] of [[g.X(d.p1), g.Y(a)], [g.X(d.p2), g.Y(b)]] as const) {
      x.beginPath();
      x.arc(px, py, 2.5, 0, Math.PI * 2);
      x.fill();
    }
  }
}

/** Sous-graphe OBV (cumul du volume signé). */
export function drawObvPane(
  x: CanvasRenderingContext2D,
  w: number,
  h: number,
  obv: readonly number[],
  view: number,
  right?: number,
  div?: readonly Divergence[],
): void {
  x.clearRect(0, 0, w, h);
  const n = obv.length;
  const r = right ?? n;
  const V = Math.max(1, Math.min(view, Math.max(r, 1)));
  const s0 = r - V;
  const s = Math.max(0, Math.floor(s0));
  const e = Math.min(n, Math.ceil(r));
  const pw = Math.max(1, w - AXIS_W);
  const X = (i: number) => ((i - s0 + 0.5) / V) * pw;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = s; i < e; i++) {
    const v = obv[i]!;
    if (!Number.isFinite(v)) continue;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  if (!Number.isFinite(lo)) {
    lo = 0;
    hi = 1;
  }
  const Y = (v: number) => h - 4 - ((v - lo) / (hi - lo || 1)) * (h - 10);
  linePath(x, obv, X, Y, s, e, '#a06bff', 1.2);
  drawDivs(x, div, obv, X, Y, s, e);
  txt(x, 'OBV (CVD en prod. via flux de trades)', 6, 11, MUTED);
}

/** Axe des abscisses (dates) : une étiquette environ tous les 80 px, bougies futures extrapolées. */
export function drawTimeAxis(
  x: CanvasRenderingContext2D,
  w: number,
  h: number,
  C: readonly Candle[],
  tfMs: number,
  view: number,
  right: number,
): void {
  x.clearRect(0, 0, w, h);
  const n = C.length;
  if (!n) return;
  const pw = Math.max(1, w - AXIS_W);
  x.strokeStyle = '#2a3340';
  x.lineWidth = 1;
  x.beginPath();
  x.moveTo(0, 0.5);
  x.lineTo(pw, 0.5);
  x.stroke();
  const V = Math.max(1, Math.min(view, Math.max(right, 1)));
  const s0 = right - V;
  const X = (i: number) => ((i - s0 + 0.5) / V) * pw;
  const timeAt = (i: number) => (i < n ? C[Math.max(0, i)]!.t : C[n - 1]!.t + (i - (n - 1)) * tfMs);
  const raw = (V * 80) / pw;
  const steps = [1, 2, 3, 4, 6, 8, 12, 24, 48, 96, 168, 336];
  const step = Math.max(1, steps.find((k) => k >= raw) ?? Math.ceil(raw));
  const intraday = tfMs < 86400000;
  const fmtDay = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short' });
  const fmtDayY = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: '2-digit' });
  const fmtHm = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
  let prevDay = '';
  x.strokeStyle = '#4a5568';
  const first = Math.ceil(s0 / step) * step;
  for (let i = first; i < right; i += step) {
    const px = X(i);
    if (px < 14 || px > pw - 14) continue;
    const d = new Date(timeAt(i));
    const dayKey = d.toDateString();
    let label: string;
    if (intraday) label = dayKey !== prevDay ? fmtDay.format(d) : fmtHm.format(d);
    else label = tfMs >= 604800000 ? fmtDayY.format(d) : fmtDay.format(d);
    prevDay = dayKey;
    x.beginPath();
    x.moveTo(px, 0);
    x.lineTo(px, 5);
    x.stroke();
    txt(x, label, px, h - 5, '#a8b3c4', 'center');
  }
}
