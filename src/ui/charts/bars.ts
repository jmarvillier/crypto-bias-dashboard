/** Primitives canvas 2D pures pour les cartes à barres (Liquidations, Flux ETF) — portées de docs/prototype/index.html. */

export const BAR_UP = '#26a69a';
export const BAR_DN = '#ef5350';
export const AXIS = '#26303d';
export const MUTED = '#7d8798';

export interface Surface {
  x: CanvasRenderingContext2D;
  w: number;
  h: number;
}

/** Dimensionne le canvas à sa taille CSS × devicePixelRatio et renvoie le contexte en pixels CSS. `null` si indisponible. */
export function fitCanvas(c: HTMLCanvasElement): Surface | null {
  const r = c.getBoundingClientRect();
  const d = (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1;
  c.width = Math.max(1, Math.round(r.width * d));
  c.height = Math.max(1, Math.round(r.height * d));
  const x = c.getContext('2d');
  if (!x) return null;
  x.setTransform(d, 0, 0, d, 0, 0);
  return { x, w: r.width, h: r.height };
}

export function drawText(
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

/** Barres verticales depuis la ligne de base `y0` ; `yOf` projette une valeur en ordonnée ; `xOf` le centre de la barre i. */
export function drawBars(
  x: CanvasRenderingContext2D,
  vals: readonly number[],
  xOf: (i: number) => number,
  y0: number,
  yOf: (v: number) => number,
  barW: number,
  color: (v: number, i: number) => string,
): void {
  vals.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    x.fillStyle = color(v, i);
    const y = yOf(v);
    x.fillRect(xOf(i) - barW / 2, Math.min(y, y0), barW, Math.abs(y - y0));
  });
}

export function drawHLine(x: CanvasRenderingContext2D, x0: number, x1: number, y: number, col = AXIS): void {
  x.strokeStyle = col;
  x.lineWidth = 1;
  x.beginPath();
  x.moveTo(x0, y);
  x.lineTo(x1, y);
  x.stroke();
}

/** Montant USD abrégé (k$ / M$ / Md$), format du prototype. */
export function money(v: number): string {
  const a = Math.abs(v);
  return a >= 1e9
    ? (v / 1e9).toFixed(2) + ' Md$'
    : a >= 1e6
      ? (v / 1e6).toFixed(1) + ' M$'
      : (v / 1e3).toFixed(0) + ' k$';
}

/** Histogramme symétrique : `up` au-dessus de la ligne médiane, `down` en dessous (valeurs positives). */
export function drawDualBars(
  s: Surface,
  up: readonly number[],
  down: readonly number[],
  o: {
    left?: number;
    upColor?: string;
    downColor?: string;
    upLabel?: string;
    downLabel?: string;
    fmt?: (v: number) => string;
  },
): void {
  const { x, w, h } = s;
  const L = o.left ?? 52;
  const n = Math.max(up.length, down.length);
  x.clearRect(0, 0, w, h);
  if (n === 0) return;
  const pw = w - L - 4;
  const mx = (Math.max(0, ...up, ...down) || 1) * 1.1;
  const y0 = h / 2;
  const Y = (v: number): number => y0 - (v / mx) * (h / 2 - 6);
  const X = (i: number): number => L + ((i + 0.5) / n) * pw;
  const bw = Math.max(1, (pw / n) * 0.7);
  const fmt = o.fmt ?? money;
  drawHLine(x, L, w - 4, y0);
  drawText(x, fmt(mx), L - 4, 12, MUTED, 'right');
  drawText(x, fmt(-mx), L - 4, h - 4, MUTED, 'right');
  const uc = o.upColor ?? BAR_UP;
  const dc = o.downColor ?? BAR_DN;
  drawBars(x, up, X, y0, Y, bw, () => uc);
  drawBars(
    x,
    down.map((v) => -v),
    X,
    y0,
    Y,
    bw,
    () => dc,
  );
  if (o.upLabel) drawText(x, o.upLabel, L + 4, 12, uc);
  if (o.downLabel) drawText(x, o.downLabel, L + 4, h - 4, dc);
}
