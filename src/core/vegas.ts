// STUB (unité 2 « Vegas + pivots ») : renvoie des tunnels `ready:false`. Garder la signature.
import type { Tunnel } from '@/core/types';
import type { Config, Snapshot } from '@/store/types';
/** Un tunnel par entrée de `cfg.tun` (même ordre) ; `null` si désactivé. Tableaux alignés sur `snapshot.candles`. */
export function buildTunnels(snapshot: Snapshot, cfg: Config): (Tunnel | null)[] {
  return cfg.tun.map((t) => (cfg.tunOn && t.on ? { tf: t.tf, lo: [], mid: [], hi: [], ready: false } : null));
}
