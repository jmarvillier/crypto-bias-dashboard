/**
 * Carnet profond (pur, sans DOM ni réseau).
 * Le flux WebSocket ne donne que 5 à 50 niveaux, soit quelques dollars autour du prix : inexploitable à l'échelle d'un
 * timeframe. On travaille donc sur un carnet profond (REST, ~1 000 niveaux) regroupé par tranches de prix, sur une
 * fenêtre autour du prix qui dépend du timeframe (et qui est bornée par la profondeur réellement reçue).
 */
import type { BookLevel, TF } from '@/core/types';

export interface DeepBook {
  /** Asks croissants, bids décroissants. */
  asks: BookLevel[];
  bids: BookLevel[];
  t: number;
}

/** Demi-fenêtre de prix souhaitée autour du prix (fraction), par timeframe. */
export const BOOK_WINDOW: Record<TF, number> = { '15m': 0.002, '1h': 0.004, '4h': 0.008, '1D': 0.015, '1W': 0.03 };

/** Nombre de tranches de prix par côté. */
export const WALL_BUCKETS = 24;
export const DOM_BUCKETS = 8;

export function deepMid(d: DeepBook): number | null {
  const a = d.asks[0]?.price;
  const b = d.bids[0]?.price;
  return a !== undefined && b !== undefined && a > 0 && b > 0 ? (a + b) / 2 : null;
}

/** Demi-largeur (fraction du prix) réellement couverte par le carnet reçu, côté le moins profond. */
export function deepCoverage(d: DeepBook): number {
  const mid = deepMid(d);
  const a = d.asks[d.asks.length - 1]?.price;
  const b = d.bids[d.bids.length - 1]?.price;
  if (mid === null || a === undefined || b === undefined) return 0;
  return Math.max(0, Math.min(a - mid, mid - b) / mid);
}

/** Demi-fenêtre effective (fraction) : souhaitée pour ce timeframe, plafonnée par la profondeur reçue. */
export function bookWindow(d: DeepBook, tf: TF): number {
  return Math.min(BOOK_WINDOW[tf], deepCoverage(d));
}

/** Pas « rond » (1, 2, 5 × 10^k) supérieur ou égal à `raw` : la grille reste stable d'une mise à jour à l'autre. */
export function niceStep(raw: number): number {
  if (!(raw > 0)) return 1;
  const e = Math.floor(Math.log10(raw));
  const base = 10 ** e;
  const m = raw / base;
  const f = m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10;
  return f * base;
}

export interface Bucketed {
  step: number;
  mid: number;
  /** Demi-fenêtre (fraction du prix). */
  window: number;
  /** Du plus proche au plus loin du prix. */
  asks: BookLevel[];
  bids: BookLevel[];
}

/** Regroupe le carnet en `n` tranches de prix par côté dans la fenêtre du timeframe ; `null` si le carnet est vide. */
export function bucketBook(d: DeepBook, tf: TF, n: number): Bucketed | null {
  const mid = deepMid(d);
  if (mid === null) return null;
  const window = bookWindow(d, tf);
  if (!(window > 0)) return null;
  const step = niceStep((window * mid) / n);
  const side = (levels: BookLevel[], dir: 1 | -1): BookLevel[] => {
    const m = new Map<number, number>();
    for (const l of levels) {
      if (Math.abs(l.price - mid) > window * mid) break; // niveaux triés du plus proche au plus loin
      const k = Math.floor(l.price / step);
      m.set(k, (m.get(k) ?? 0) + l.usd);
    }
    return [...m.entries()]
      .sort((a, b) => (a[0] - b[0]) * dir)
      .map(([k, usd]) => ({ price: (k + 0.5) * step, usd }));
  };
  return { step, mid, window, asks: side(d.asks, 1), bids: side(d.bids, -1) };
}

/** Somme des ordres de chaque côté dans la fenêtre du timeframe (pour la note du carnet). */
export function windowSums(d: DeepBook, tf: TF): { A: number; B: number } | null {
  const mid = deepMid(d);
  if (mid === null) return null;
  const w = bookWindow(d, tf) * mid;
  if (!(w > 0)) return null;
  let A = 0;
  let B = 0;
  for (const l of d.asks) {
    if (l.price - mid > w) break;
    A += l.usd;
  }
  for (const l of d.bids) {
    if (mid - l.price > w) break;
    B += l.usd;
  }
  return { A, B };
}

/** Demi-hauteur (fraction du prix) de la heatmap : couvre la fenêtre du carnet et au moins 1,5 bougie typique. */
export function heatHalfSpan(
  candles: { h: number; l: number; c: number }[],
  coverage: number,
): number {
  const rec = candles.slice(-30);
  const last = candles[candles.length - 1];
  if (!last || last.c <= 0) return Math.max(coverage, 0.002);
  const ranges = rec.map((k) => (k.h - k.l) / last.c).sort((a, b) => a - b);
  const med = ranges[Math.floor(ranges.length / 2)] ?? 0;
  return Math.min(0.15, Math.max(coverage, med * 1.5, 0.002));
}
