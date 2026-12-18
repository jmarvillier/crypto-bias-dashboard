import type { Config } from '@/store/types';

/** Config par défaut — reprise à l'identique de `defCfg()` du prototype (l.232). */
export function defaultConfig(): Config {
  return {
    tunOn: true,
    pivOn: true,
    tun: [
      { on: true, tf: '3m', c: '#40E0D0', op: 0.1 },
      { on: true, tf: '15m', c: '#FFFFFF', op: 0.26 },
      { on: true, tf: '1h', c: '#E65100', op: 0.12 },
      { on: true, tf: '4h', c: '#B71C1C', op: 0.12 },
      { on: true, tf: '1D', c: '#FFEB3B', op: 0.12 },
      { on: true, tf: '3D', c: '#00CED1', op: 0.12 },
    ],
    piv: {
      D: { on: true, c: '#FFFFFF', a: 1 },
      W: { on: true, c: '#AB47BC', a: 1 },
      M: { on: true, c: '#FFFFFF', a: 0.4 },
      Y: { on: false, c: '#F23645', a: 0.4 },
    },
    lv: {
      P: true,
      R1: true,
      S1: true,
      R2: false,
      S2: false,
      R3: false,
      S3: false,
      R4: false,
      S4: false,
      R5: false,
      S5: false,
    },
    names: true,
    prices: false,
    pos: 'right',
    width: 3,
    max: 1,
    autoscale: false,
  };
}
