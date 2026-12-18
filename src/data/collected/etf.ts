/**
 * Lecture du JSON statique des flux ETF (écrit par le collecteur sur la branche `data` / publié avec le site).
 * `null` = absent, périmé, illisible ou actif non couvert (jamais de valeur inventée).
 * Format accepté : `{ updatedAt: number|string, flows: (number | {usd:number})[] }` (flux nets quotidiens, USD, ordre croissant).
 */
import { ETF_ASSETS } from '@/config/assets';
import type { Asset } from '@/core/types';

export interface EtfOptions {
  /** URL de base des JSON collectés (défaut : branche `data` du dépôt). Fichier : `<baseUrl>/<asset>.json`. */
  baseUrl?: string;
  /** Âge maximal accepté (ms). Défaut 4 jours (week-end + jour férié). */
  maxAgeMs?: number;
  now?: () => number;
  fetchImpl?: typeof fetch;
  /** Nombre de jours conservés (défaut 12). */
  days?: number;
}

export const ETF_DEFAULT_MAX_AGE_MS = 4 * 86400000;

function defaultBase(): string {
  const b = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  return `${b.endsWith('/') ? b : b + '/'}data/etf`;
}

function parseTime(v: unknown): number | null {
  // secondes epoch (< 1e11) -> ms
  if (typeof v === 'number' && Number.isFinite(v)) return v < 1e11 ? v * 1000 : v;
  if (typeof v === 'string') {
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

export function parseEtfPayload(
  raw: unknown,
  now: number,
  maxAgeMs: number,
  days: number,
): { flows: number[]; updatedAt: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as { updatedAt?: unknown; flows?: unknown };
  const updatedAt = parseTime(o.updatedAt);
  if (updatedAt === null || !Array.isArray(o.flows)) return null;
  if (now - updatedAt > maxAgeMs) return null;
  const flows: number[] = [];
  for (const f of o.flows) {
    const v =
      typeof f === 'number' ? f : f && typeof f === 'object' ? (f as { usd?: unknown }).usd : undefined;
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    flows.push(v);
  }
  if (flows.length === 0) return null;
  return { flows: flows.slice(-days), updatedAt };
}

export async function loadEtfFlows(
  asset: Asset,
  signal?: AbortSignal,
  opts: EtfOptions = {},
): Promise<{ flows: number[]; updatedAt: number } | null> {
  if (!ETF_ASSETS.includes(asset)) return null;
  const f = opts.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!f) return null;
  const base = (opts.baseUrl ?? defaultBase()).replace(/\/+$/, '');
  try {
    const res = await f(`${base}/${asset.toLowerCase()}.json`, { signal, cache: 'no-cache' });
    if (!res.ok) return null;
    return parseEtfPayload(
      await res.json(),
      (opts.now ?? Date.now)(),
      opts.maxAgeMs ?? ETF_DEFAULT_MAX_AGE_MS,
      opts.days ?? 12,
    );
  } catch (e) {
    if (signal?.aborted) throw e;
    return null;
  }
}
