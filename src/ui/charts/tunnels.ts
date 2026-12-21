/**
 * Rendu des tunnels Vegas MTF (fond semi-transparent entre lo et hi, courbes lo / mid / hi, étiquette TF au bord droit).
 * Pures vis-à-vis du canvas passé en paramètre. Un tunnel `ready:false` n'est JAMAIS tracé.
 */
import type { Tunnel } from '@/core/types';
import type { Config } from '@/store/types';
import { bandPath, fmtPrice, hexA, linePath, lite, txt, type Geo } from './candles';

/** Entrée de la liste « hors écran » (tunnels et pivots). */
export interface OffEntry {
  label: string;
  price: number;
  color: string;
}
export interface OffScreen {
  up: OffEntry[];
  dn: OffEntry[];
}
export interface TunnelDrawResult {
  off: OffScreen;
  /** Libellés des tunnels dont l'historique est insuffisant. */
  notReady: string[];
}

/** Un tunnel est exploitable s'il est prêt et que ses tableaux couvrent la fenêtre visible. */
export function tunnelUsable(z: Tunnel | null | undefined, n: number): z is Tunnel {
  return !!z && z.ready && z.lo.length >= n && z.mid.length >= n && z.hi.length >= n && n > 0;
}

/** ▲ prix au-dessus du tunnel, ▼ en dessous, ◆ dedans ; '' si tunnel absent / non prêt. */
export function tunnelArrow(z: Tunnel | null | undefined, close: number, n: number): '▲' | '▼' | '◆' | '' {
  if (!tunnelUsable(z, n)) return '';
  const hi = z.hi[n - 1]!;
  const lo = z.lo[n - 1]!;
  if (!Number.isFinite(hi) || !Number.isFinite(lo)) return '';
  return close > hi ? '▲' : close < lo ? '▼' : '◆';
}

/** Extrêmes (dernière bougie) des tunnels utilisables, pour l'échelle automatique. */
export function tunnelExtent(tunnels: readonly (Tunnel | null)[], n: number, from = n - 1, to = n): number[] {
  const out: number[] = [];
  for (const z of tunnels) {
    if (!tunnelUsable(z, n)) continue;
    // Sur la fenêtre visible [from, to) : sinon un tunnel lointain écrase les bougies.
    for (let i = Math.max(0, from); i < Math.min(n, to); i++) {
      if (Number.isFinite(z.lo[i]) && Number.isFinite(z.hi[i])) out.push(z.lo[i]!, z.hi[i]!);
    }
  }
  return out;
}

export function drawTunnels(
  x: CanvasRenderingContext2D,
  g: Geo,
  tunnels: readonly (Tunnel | null)[],
  cfg: Config,
): TunnelDrawResult {
  const off: OffScreen = { up: [], dn: [] };
  const notReady: string[] = [];
  cfg.tun.forEach((t, i) => {
    const z = tunnels[i];
    if (!z) return;
    if (!tunnelUsable(z, g.n)) {
      notReady.push(`${t.tf} tunnel : historique insuffisant`);
      return;
    }
    bandPath(x, z.lo, z.hi, g.X, g.Y, g.s, g.end, hexA(t.c, t.op));
    linePath(x, z.lo, g.X, g.Y, g.s, g.end, hexA(t.c, 0.9), 1);
    linePath(x, z.hi, g.X, g.Y, g.s, g.end, hexA(t.c, 0.9), 1);
    x.setLineDash([3, 3]);
    linePath(x, z.mid, g.X, g.Y, g.s, g.end, hexA(t.c, 0.55), 1);
    x.setLineDash([]);
    const m = z.mid[Math.max(0, g.end - 1)]!;
    if (!Number.isFinite(m)) return;
    const ym = g.Y(m);
    if (m > g.hi) off.up.push({ label: `${t.tf} tunnel`, price: m, color: t.c });
    else if (m < g.lo) off.dn.push({ label: `${t.tf} tunnel`, price: m, color: t.c });
    else if (ym > 8 && ym < g.ph - 4)
      txt(x, t.tf, g.pw - 4, ym - 3, lite(t.c), 'right', 'bold 10px system-ui');
  });
  return { off, notReady };
}

/** Liste des niveaux hors zone (6 max par sens) : en haut à gauche pour ▲, en bas à gauche pour ▼. */
export function drawOffScreen(x: CanvasRenderingContext2D, g: Geo, off: OffScreen): void {
  off.up
    .sort((a, b) => a.price - b.price)
    .slice(0, 6)
    .forEach((o, i) => txt(x, `${o.label} ▲ ${fmtPrice(o.price)}`, 4, 26 + 12 * i, lite(o.color)));
  off.dn
    .sort((a, b) => b.price - a.price)
    .slice(0, 6)
    .forEach((o, i) => txt(x, `${o.label} ▼ ${fmtPrice(o.price)}`, 4, g.ph - 6 - 12 * i, lite(o.color)));
}

/** Tunnels « historique insuffisant » : liste grisée en bas à droite de la zone de tracé. */
export function drawNotReady(x: CanvasRenderingContext2D, g: Geo, notReady: readonly string[]): void {
  notReady.forEach((s, i) =>
    txt(x, s, g.pw - 4, g.ph - 6 - 12 * i, '#7d8798', 'right', 'italic 10px system-ui'),
  );
}
