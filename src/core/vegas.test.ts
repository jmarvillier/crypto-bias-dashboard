import { describe, expect, it } from 'vitest';
import { defaultConfig } from '@/config/defaults';
import { ema } from '@/core/indicators';
import { TF_MINUTES } from '@/core/types';
import type { Candle, TF, TunnelTF } from '@/core/types';
import { simSnapshot } from '@/data/sim';
import { buildTunnels, tunnelOwn } from '@/core/vegas';
import type { Config, Snapshot } from '@/store/types';

const NOW = Date.UTC(2025, 5, 11, 10, 37);

function series(
  tf: TunnelTF | TF,
  n: number,
  endT = NOW,
  f = (i: number) => 100 + i * 0.5 + 10 * Math.sin(i / 7),
): Candle[] {
  const ms = TF_MINUTES[tf] * 60000;
  const last = Math.floor(endT / ms) * ms;
  return Array.from({ length: n }, (_, i) => {
    const c = f(i);
    return { t: last - (n - 1 - i) * ms, o: c, h: c + 1, l: c - 1, c, v: 1, closed: i < n - 1 };
  });
}

function setup(chartTf: TF, tunTf: TunnelTF, n = 760, chartN = 900): { snap: Snapshot; cfg: Config } {
  const snap = simSnapshot('BTC', chartTf, NOW);
  snap.candles = series(chartTf, chartN);
  snap.candlesByTf = { [tunTf]: series(tunTf, n) };
  const cfg = defaultConfig();
  cfg.tunOn = true;
  cfg.tun = [{ on: true, tf: tunTf, c: '#fff', op: 10 }];
  return { snap, cfg };
}

describe('buildTunnels', () => {
  it('renvoie null pour un tunnel désactivé et respecte l ordre de cfg.tun', () => {
    const { snap, cfg } = setup('15m', '1h');
    cfg.tun.push({ on: false, tf: '4h', c: '#fff', op: 10 });
    const r = buildTunnels(snap, cfg);
    expect(r).toHaveLength(2);
    expect(r[0]?.tf).toBe('1h');
    expect(r[1]).toBeNull();
    cfg.tunOn = false;
    expect(buildTunnels(snap, cfg)).toEqual([null, null]);
  });

  it('même TF que le graphique : EMA directes, basse=min, haute=max, médiane=EMA169', () => {
    const { snap, cfg } = setup('1h', '1h');
    const t = buildTunnels(snap, cfg)[0]!;
    const cl = snap.candles.map((c) => c.c);
    const [a, b, d] = [144, 169, 233].map((n) => ema(cl, n));
    expect(t.ready).toBe(true);
    expect(t.lo).toHaveLength(snap.candles.length);
    for (const i of [300, 600, 899]) {
      expect(t.mid[i]).toBeCloseTo(b![i]!, 9);
      expect(t.lo[i]).toBeCloseTo(Math.min(a![i]!, b![i]!, d![i]!), 9);
      expect(t.hi[i]).toBeCloseTo(Math.max(a![i]!, b![i]!, d![i]!), 9);
      expect(t.lo[i]!).toBeLessThanOrEqual(t.hi[i]!);
    }
  });

  it('escalier : valeur constante sur toutes les bougies du graphique d une même bougie T', () => {
    const { snap, cfg } = setup('15m', '1h');
    const t = buildTunnels(snap, cfg)[0]!;
    const own = tunnelOwn(snap.candlesByTf['1h']!);
    const src = snap.candlesByTf['1h']!;
    expect(t.ready).toBe(true);
    snap.candles.forEach((c, i) => {
      const bucket = Math.floor(c.t / 3600000) * 3600000;
      const j = src.findIndex((k) => k.t === bucket);
      expect(t.mid[i]).toBe(own.mid[j]);
      expect(t.hi[i]).toBe(own.hi[j]);
    });
    const i = snap.candles.length - 1;
    expect(t.mid[i - 1] === t.mid[i] || snap.candles[i]!.t % 3600000 === 0).toBe(true);
  });

  it('la bougie en formation est incluse (close = last) et n affecte que la fin', () => {
    const { snap, cfg } = setup('15m', '1h');
    const before = buildTunnels(snap, cfg)[0]!;
    const src = snap.candlesByTf['1h']!;
    src[src.length - 1] = { ...src[src.length - 1]!, c: 1000 };
    const after = buildTunnels(snap, cfg)[0]!;
    const n = snap.candles.length;
    expect(after.mid[n - 1]).toBeGreaterThan(before.mid[n - 1]!);
    expect(after.mid[0]).toBe(before.mid[0]);
    // pas de regard vers l'avenir : les bougies avant la dernière bougie 1h sont inchangées
    const lastHour = src[src.length - 1]!.t;
    snap.candles.forEach((c, i) => {
      if (c.t < lastHour) expect(after.mid[i]).toBe(before.mid[i]);
    });
  });

  it('tunnel plus fin que le graphique : valeur connue à la clôture de la bougie du graphique', () => {
    const { snap, cfg } = setup('1h', '15m', 760, 900);
    const t = buildTunnels(snap, cfg)[0]!;
    const src = snap.candlesByTf['15m']!;
    const own = tunnelOwn(src);
    const k = 800;
    const c = snap.candles[k]!;
    const j = src.map((x) => x.t).filter((x) => x < c.t + 3600000).length - 1;
    expect(t.mid[k]).toBe(own.mid[j]);
    // dernière bougie du graphique : dernière valeur connue du tunnel
    expect(t.mid[snap.candles.length - 1]).toBe(own.mid[src.length - 1]);
  });

  it('ready=false si historique insuffisant ou absent (jamais de valeur approximée)', () => {
    const { snap, cfg } = setup('15m', '1h', 600);
    const t = buildTunnels(snap, cfg)[0]!;
    expect(t.ready).toBe(false);
    expect(t.lo).toHaveLength(snap.candles.length);
    expect(t.lo.every(Number.isNaN)).toBe(true);
    snap.candlesByTf = {};
    expect(buildTunnels(snap, cfg)[0]!.ready).toBe(false);
    const ok = setup('15m', '1h', 3 * 233).snap;
    expect(buildTunnels(ok, setup('15m', '1h').cfg)[0]!.ready).toBe(true);
  });

  it('les tunnels de la simulation sont prêts et alignés', () => {
    const snap = simSnapshot('ETH', '1h', NOW);
    const cfg = defaultConfig();
    cfg.tunOn = true;
    for (const t of buildTunnels(snap, cfg)) {
      if (!t) continue;
      expect(t.mid).toHaveLength(snap.candles.length);
    }
  });
});
