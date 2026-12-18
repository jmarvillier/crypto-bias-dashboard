/** Store minimal typé : état + abonnements. */
import { defaultConfig } from '@/config/defaults';
import type { AppState, Listener, Store } from './types';

export function createStore(initial?: Partial<AppState>): Store {
  let s: AppState = {
    asset: 'BTC',
    tf: '1h',
    cfg: defaultConfig(),
    notify: false,
    snapshot: null,
    scores: {},
    alerts: {},
    bias: null,
    alertLog: [],
    online: true,
    ...initial,
  };
  const subs = new Set<Listener>();
  return {
    get: () => s,
    set(p) {
      const keys = Object.keys(p) as (keyof AppState)[];
      if (keys.every((k) => Object.is(s[k], p[k]))) return;
      s = { ...s, ...p };
      for (const f of [...subs]) {
        try {
          f(s);
        } catch (e) {
          console.error('store: listener en erreur', e);
        }
      }
    },
    subscribe(f) {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
  };
}
