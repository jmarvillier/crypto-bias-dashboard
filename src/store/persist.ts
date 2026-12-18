/**
 * Persistance versionnée. Clé `cd` = `{ v, asset, tf, notify, cfg }`.
 * Lit aussi l'ancienne clé `cd2` du prototype (config tunnels/pivots seule, sans version) et la migre.
 * Migrations ascendantes uniquement ; aucune clé n'est jamais supprimée (retour arrière sans perte).
 */
import { ASSET_LIST } from '@/config/assets';
import { defaultConfig } from '@/config/defaults';
import type { TunnelTF } from '@/core/types';
import { TF_LIST } from './route';
import type { Config, PersistedState } from './types';

export const PERSIST_KEY = 'cd';
export const LEGACY_KEY = 'cd2';
export const CURRENT_VERSION = 2;

const TUNNEL_TFS: string[] = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '12h', '1D', '3D'];

type Raw = Record<string, unknown>;
type Migration = (s: Raw) => Raw;

/** Migrations `vN -> vN+1`, indexées par N. */
export const MIGRATIONS: Record<number, Migration> = {
  // v1 (cd2 enveloppé) -> v2 : ajout de `notify`.
  1: (s) => ({ ...s, v: 2, notify: typeof s.notify === 'boolean' ? s.notify : false }),
};

export function migrate(raw: Raw): Raw {
  let s = raw;
  let v = typeof s.v === 'number' ? s.v : 1;
  while (v < CURRENT_VERSION) {
    const m = MIGRATIONS[v];
    if (!m) break;
    s = m(s);
    v = typeof s.v === 'number' ? s.v : v + 1;
  }
  return s;
}

/** Fusion profonde sur le modèle `dm` du prototype : la forme et les types viennent des défauts. */
export function deepMerge<T>(d: T, s: unknown): T {
  if (s === null || s === undefined) return d;
  if (Array.isArray(d)) {
    const src = Array.isArray(s) ? s : [];
    return d.map((v, i) => deepMerge(v, src[i])) as T;
  }
  if (d && typeof d === 'object') {
    const src = s && typeof s === 'object' && !Array.isArray(s) ? (s as Raw) : {};
    const o: Raw = {};
    for (const k of Object.keys(d)) o[k] = deepMerge((d as Raw)[k], src[k]);
    return o as T;
  }
  return (typeof s === typeof d ? s : d) as T;
}

function sanitizeConfig(c: Config): Config {
  const def = defaultConfig();
  c.tun = c.tun.map((t, i) => (TUNNEL_TFS.includes(t.tf) ? t : { ...t, tf: def.tun[i]!.tf as TunnelTF }));
  c.max = Math.min(5, Math.max(1, Math.round(c.max) || def.max));
  for (const t of c.tun) t.op = Math.min(1, Math.max(0, t.op));
  if (c.pos !== 'left' && c.pos !== 'right') c.pos = def.pos;
  if (!(c.width > 0)) c.width = def.width;
  return c;
}

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function readJson(st: Storage, key: string): Raw | null {
  try {
    const raw = st.getItem(key);
    if (!raw) return null;
    const p: unknown = JSON.parse(raw);
    return p && typeof p === 'object' && !Array.isArray(p) ? (p as Raw) : null;
  } catch {
    return null;
  }
}

/** Normalise un état brut (déjà migré) en `PersistedState` complet. */
export function normalize(raw: Raw): PersistedState {
  const asset = ASSET_LIST.find((a) => a === raw.asset) ?? 'BTC';
  const tf = TF_LIST.find((t) => t === raw.tf) ?? '1h';
  return {
    v: CURRENT_VERSION,
    asset,
    tf,
    notify: raw.notify === true,
    cfg: sanitizeConfig(deepMerge(defaultConfig(), raw.cfg)),
  };
}

export function loadPersisted(st: Storage | null = storage()): PersistedState | null {
  if (!st) return null;
  const cur = readJson(st, PERSIST_KEY);
  if (cur) return normalize(migrate(cur));
  const legacy = readJson(st, LEGACY_KEY);
  if (legacy) return normalize(migrate({ v: 1, cfg: legacy }));
  return null;
}

export function savePersisted(s: PersistedState, st: Storage | null = storage()): void {
  if (!st) return;
  try {
    st.setItem(
      PERSIST_KEY,
      JSON.stringify({ v: CURRENT_VERSION, asset: s.asset, tf: s.tf, notify: s.notify, cfg: s.cfg }),
    );
  } catch {
    /* quota / mode privé : la persistance est best-effort */
  }
}
