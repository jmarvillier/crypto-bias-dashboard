// Tunnels Vegas MTF (SPEC_TECHNIQUE §5.2, SPEC_FONCTIONNELLE §5.1) : EMA 144/169/233 par timeframe,
// projetées en escalier sur les bougies du graphique, sans regard vers l'avenir.
import { ema } from '@/core/indicators';
import { TF_MINUTES } from '@/core/types';
import type { Candle, Tunnel } from '@/core/types';
import type { Config, Snapshot } from '@/store/types';

export const VEGAS_LENGTHS = [144, 169, 233] as const;
/** Historique minimal : 3 × la plus longue EMA (SPEC_TECHNIQUE §5.2) ; en dessous, jamais de valeur approximée. */
export const VEGAS_MIN_CANDLES = 3 * 233;

/** Courbes d'un tunnel sur ses propres bougies (basse = min, médiane = EMA169, haute = max). */
export function tunnelOwn(candles: Candle[]): { lo: number[]; mid: number[]; hi: number[] } {
  const closes = candles.map((c) => c.c);
  const [a, b, d] = VEGAS_LENGTHS.map((n) => ema(closes, n)) as [number[], number[], number[]];
  const lo: number[] = [];
  const mid: number[] = [];
  const hi: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    lo.push(Math.min(a[i]!, b[i]!, d[i]!));
    mid.push(b[i]!);
    hi.push(Math.max(a[i]!, b[i]!, d[i]!));
  }
  return { lo, mid, hi };
}

function notReady(tf: Tunnel['tf'], n: number): Tunnel {
  const nan = (): number[] => new Array<number>(n).fill(Number.NaN);
  return { tf, lo: nan(), mid: nan(), hi: nan(), ready: false };
}

/** Un tunnel par entrée de `cfg.tun` (même ordre) ; `null` si désactivé. Tableaux alignés sur `snapshot.candles`. */
export function buildTunnels(snapshot: Snapshot, cfg: Config): (Tunnel | null)[] {
  const chart = snapshot.candles;
  const chartMs = TF_MINUTES[snapshot.tf] * 60000;
  return cfg.tun.map((t) => {
    if (!cfg.tunOn || !t.on) return null;
    const src = t.tf === snapshot.tf ? chart : snapshot.candlesByTf[t.tf];
    if (!src || src.length < VEGAS_MIN_CANDLES) return notReady(t.tf, chart.length);
    const own = tunnelOwn(src);
    if (t.tf === snapshot.tf) return { tf: t.tf, ...own, ready: true };
    const tfMs = TF_MINUTES[t.tf] * 60000;
    // Tunnel plus fin que le graphique : valeur connue à la clôture de la bougie du graphique ;
    // sinon : dernière bougie du tunnel déjà ouverte à l'ouverture de la bougie du graphique.
    const horizon = tfMs < chartMs ? chartMs : 0;
    const lo: number[] = [];
    const mid: number[] = [];
    const hi: number[] = [];
    let j = -1;
    for (const c of chart) {
      const limit = c.t + horizon;
      while (j + 1 < src.length && (horizon ? src[j + 1]!.t < limit : src[j + 1]!.t <= limit)) j++;
      lo.push(j >= 0 ? own.lo[j]! : Number.NaN);
      mid.push(j >= 0 ? own.mid[j]! : Number.NaN);
      hi.push(j >= 0 ? own.hi[j]! : Number.NaN);
    }
    return { tf: t.tf, lo, mid, hi, ready: true };
  });
}
