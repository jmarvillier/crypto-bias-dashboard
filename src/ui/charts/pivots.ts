/**
 * Rendu des pivots (segments horizontaux sur la période courante pour les niveaux de la période précédente).
 * Pures vis-à-vis du canvas. Les niveaux hors zone de prix sont renvoyés pour être listés avec ▲ ▼.
 */
import type { Candle } from '@/core/types';
import type { PivotSegment } from '@/core/pivots';
import type { Config } from '@/store/types';
import { fmtPrice, hexA, txt, type Geo } from './candles';
import type { OffScreen } from './tunnels';

/** Filtre défensif selon la config (jeu actif, niveau actif, nombre de périodes passées). */
export function visibleSegments(segs: readonly PivotSegment[], cfg: Config): PivotSegment[] {
  if (!cfg.pivOn) return [];
  return segs.filter((g) => cfg.piv[g.period].on && cfg.lv[g.level] && g.periodsAgo < cfg.max);
}

/** Prix des niveaux de la dernière période, pour l'échelle automatique. */
export function pivotExtent(segs: readonly PivotSegment[]): number[] {
  return segs.filter((g) => g.periodsAgo === 0 && Number.isFinite(g.price)).map((g) => g.price);
}

/** Indice (fractionnaire) d'un instant sur l'axe des bougies. */
export function timeToIndex(t: number, C: readonly Candle[], tfMs: number): number {
  const last = C[C.length - 1]!;
  return C.length - 1 + (t - last.t) / tfMs;
}

export function drawPivots(
  x: CanvasRenderingContext2D,
  g: Geo,
  segs: readonly PivotSegment[],
  cfg: Config,
  C: readonly Candle[],
  tfMs: number,
): OffScreen {
  const off: OffScreen = { up: [], dn: [] };
  for (const s of segs) {
    const color = cfg.piv[s.period].c;
    if (s.price > g.hi || s.price < g.lo) {
      if (s.periodsAgo === 0)
        (s.price > g.hi ? off.up : off.dn).push({ label: `${s.period} ${s.level}`, price: s.price, color });
      continue;
    }
    const i0 = timeToIndex(s.startT, C, tfMs);
    const i1 = Math.min(timeToIndex(s.endT, C, tfMs), g.n - 0.5);
    const xa = Math.max(0, g.X(i0));
    const xb = Math.min(g.pw, g.X(i1));
    if (!(xb > xa)) continue;
    const y = g.Y(s.price);
    const col = hexA(color, cfg.piv[s.period].a);
    x.strokeStyle = col;
    x.lineWidth = Math.max(1, cfg.width * 0.6);
    x.beginPath();
    x.moveTo(xa, y);
    x.lineTo(xb, y);
    x.stroke();
    x.lineWidth = 1;
    if (cfg.names || cfg.prices) {
      const lab =
        (cfg.names ? `${s.period} ${s.level}` : '') +
        (cfg.prices ? (cfg.names ? ' ' : '') + fmtPrice(s.price) : '');
      if (cfg.pos === 'left') txt(x, lab, xa + 3, y - 3, col, 'left', '10px system-ui');
      else txt(x, lab, xb - 3, y - 3, col, 'right', '10px system-ui');
    }
  }
  return off;
}
