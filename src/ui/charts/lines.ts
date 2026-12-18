/** Primitives de tracé de lignes / aires / zones (canvas 2D). Fonctions pures, portées de lineChart / drawLS du prototype. */

export const COLORS = {
  grid: '#1a2029',
  zeroLine: '#3a4452',
  axisText: '#7d8798',
  up: '#26a69a',
  dn: '#ef5350',
  yellow: '#f2c94c',
  blue: '#4c9ffe',
  gray: '#8a93a3',
} as const;

export interface LineSeries {
  d: number[];
  color: string;
  lw?: number;
  /** Couleur de remplissage de l'aire sous la courbe. */
  fill?: string;
  /** Échelle propre (min/max de la série) au lieu de l'axe de gauche. */
  norm?: boolean;
}

export interface LineChartOpts {
  left?: number;
  zero?: boolean;
  fmt?: (v: number) => string;
}

export interface Plot {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
}

/** Dimensionne le canvas à sa taille CSS × devicePixelRatio ; `null` si le contexte 2D est indisponible. */
export function setupCanvas(canvas: HTMLCanvasElement): Plot | null {
  const r = canvas.getBoundingClientRect();
  const d = (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1;
  canvas.width = Math.max(1, Math.round(r.width * d));
  canvas.height = Math.max(1, Math.round(r.height * d));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(d, 0, 0, d, 0, 0);
  return { ctx, w: r.width, h: r.height };
}

export function drawText(
  ctx: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  color: string,
  align: CanvasTextAlign = 'left',
  font = '11px system-ui',
): void {
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.font = font;
  ctx.fillText(s, x, y);
}

function finite(a: number[]): number[] {
  return a.filter((v) => Number.isFinite(v));
}
function minOf(a: number[]): number {
  let m = Infinity;
  for (const v of a) if (v < m) m = v;
  return m;
}
function maxOf(a: number[]): number {
  let m = -Infinity;
  for (const v of a) if (v > m) m = v;
  return m;
}

/** Courbes (+ aires) avec grille 4 niveaux et ligne zéro optionnelle. */
export function drawLineChart(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  series: LineSeries[],
  o: LineChartOpts = {},
): void {
  ctx.clearRect(0, 0, w, h);
  const L = o.left ?? 48,
    B = 14,
    pw = w - L - 4,
    ph = h - B - 4;
  const base = series.find((s) => !s.norm && finite(s.d).length) ?? series.find((s) => finite(s.d).length);
  if (!base || pw <= 0 || ph <= 0) return;
  const bd = finite(base.d);
  let lo = minOf(bd),
    hi = maxOf(bd);
  if (o.zero) {
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
  }
  const pd = (hi - lo) * 0.1 || 1;
  lo -= pd;
  hi += pd;
  const Yb = (v: number): number => 4 + ph - ((v - lo) / (hi - lo)) * ph;
  ctx.lineWidth = 1;
  for (let g = 0; g <= 3; g++) {
    const v = lo + ((hi - lo) * g) / 3,
      y = Yb(v);
    ctx.strokeStyle = COLORS.grid;
    ctx.beginPath();
    ctx.moveTo(L, y);
    ctx.lineTo(w - 4, y);
    ctx.stroke();
    drawText(ctx, o.fmt ? o.fmt(v) : v.toFixed(2), L - 4, y + 3, COLORS.axisText, 'right');
  }
  if (o.zero) {
    ctx.strokeStyle = COLORS.zeroLine;
    ctx.beginPath();
    ctx.moveTo(L, Yb(0));
    ctx.lineTo(w - 4, Yb(0));
    ctx.stroke();
  }
  for (const s of series) {
    const n = s.d.length;
    if (n < 2) continue;
    let a = lo,
      c = hi;
    if (s.norm) {
      const f = finite(s.d);
      if (!f.length) continue;
      a = minOf(f);
      c = maxOf(f);
      const p = (c - a) * 0.08 || 1;
      a -= p;
      c += p;
    }
    const X = (i: number): number => L + (i / (n - 1)) * pw,
      Y = (v: number): number => 4 + ph - ((v - a) / (c - a)) * ph;
    ctx.beginPath();
    s.d.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))));
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.lw ?? 1.4;
    ctx.stroke();
    if (s.fill) {
      ctx.lineTo(X(n - 1), 4 + ph);
      ctx.lineTo(X(0), 4 + ph);
      ctx.closePath();
      ctx.fillStyle = s.fill;
      ctx.fill();
    }
  }
}

export interface OscOpts {
  /** Étendue verticale ±max. */
  max?: number;
  /** Seuils [alerte, extrême] (zones teintées de part et d'autre). */
  zones?: [number, number];
  left?: number;
}

/** Oscillateur à deux lignes (wt1 verte, wt2 rouge), histogramme wt1−wt2, zones ±alerte / ±extrême, points de croisement. */
export function drawOscillator(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  wt1: number[],
  wt2: number[],
  o: OscOpts = {},
): void {
  ctx.clearRect(0, 0, w, h);
  const n = Math.min(wt1.length, wt2.length);
  const L = o.left ?? 30,
    pw = w - L - 4,
    m = o.max ?? 100,
    [z1, z2] = o.zones ?? [40, 80];
  if (n < 2 || pw <= 0) return;
  const Y = (v: number): number => h / 2 - (Math.max(-m, Math.min(m, v)) / m) * (h / 2 - 6),
    X = (i: number): number => L + (i / (n - 1)) * pw;
  ctx.fillStyle = 'rgba(239,83,80,.14)';
  ctx.fillRect(L, Y(m), pw, Y(z2) - Y(m));
  ctx.fillStyle = 'rgba(239,83,80,.07)';
  ctx.fillRect(L, Y(z2), pw, Y(z1) - Y(z2));
  ctx.fillStyle = 'rgba(38,166,154,.07)';
  ctx.fillRect(L, Y(-z1), pw, Y(-z2) - Y(-z1));
  ctx.fillStyle = 'rgba(38,166,154,.14)';
  ctx.fillRect(L, Y(-z2), pw, Y(-m) - Y(-z2));
  ctx.lineWidth = 1;
  for (const v of [z2, z1, 0, -z1, -z2]) {
    ctx.strokeStyle = '#26303d';
    ctx.setLineDash(v ? [3, 3] : []);
    ctx.beginPath();
    ctx.moveTo(L, Y(v));
    ctx.lineTo(w - 4, Y(v));
    ctx.stroke();
    drawText(ctx, String(v), L - 4, Y(v) + 3, COLORS.axisText, 'right');
  }
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(76,159,254,.45)';
  const bw = pw / n;
  for (let i = 0; i < n; i++) {
    const e = wt1[i]! - wt2[i]!;
    ctx.fillRect(X(i) - bw / 2, Math.min(Y(e), Y(0)), bw, Math.abs(Y(e) - Y(0)));
  }
  const line = (a: number[], color: string, lw: number): void => {
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      if (i) ctx.lineTo(X(i), Y(a[i]!));
      else ctx.moveTo(X(i), Y(a[i]!));
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.stroke();
  };
  line(wt1, COLORS.up, 1.3);
  line(wt2, COLORS.dn, 1.3);
  for (let i = 1; i < n; i++) {
    if (Math.sign(wt1[i]! - wt2[i]!) !== Math.sign(wt1[i - 1]! - wt2[i - 1]!)) {
      ctx.fillStyle = wt1[i]! > wt2[i]! ? COLORS.up : COLORS.dn;
      ctx.beginPath();
      ctx.arc(X(i), Y(wt2[i]!), 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Montant USD abrégé (prototype `money`). */
export function formatMoney(v: number): string {
  const a = Math.abs(v),
    s = v < 0 ? '-' : '';
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(2)} Md`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(1)} M`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(0)} k`;
  return `${s}$${a.toFixed(0)}`;
}

export function formatPct(v: number, d = 2): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(d)} %`;
}

/** Durée lisible en français à partir d'heures. */
export function spanLabel(h: number): string {
  if (h < 1) return `${Math.round(h * 60)} min`;
  if (h < 48) return `${+h.toFixed(1)} h`;
  if (h < 24 * 60) return `${+(h / 24).toFixed(1)} j`;
  return `${+(h / 168).toFixed(1)} sem`;
}

/** Crée un élément DOM (jamais d'innerHTML). */
export function mk<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts: { cls?: string; text?: string; style?: string } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (opts.cls) e.className = opts.cls;
  if (opts.text !== undefined) e.textContent = opts.text;
  if (opts.style) e.style.cssText = opts.style;
  for (const c of children) e.append(c);
  return e;
}

/** Ligne de stats « libellé <b>valeur</b> » ; `cls` colore la valeur (up/dn/neu). */
export function statSpan(label: string, value: string, cls?: string): HTMLSpanElement {
  const b = mk('b', { text: value, cls });
  return mk('span', {}, `${label} `, b);
}
