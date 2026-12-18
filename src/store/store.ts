// STUB (unité 8) : store typé minimal.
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
      s = { ...s, ...p };
      subs.forEach((f) => f(s));
    },
    subscribe(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
}
