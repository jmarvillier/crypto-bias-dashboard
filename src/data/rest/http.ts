// Client REST : retry + backoff/jitter, file par bourse (débit limité), cache mémoire TTL.

export type HttpErrorKind = 'network' | 'rate_limit' | 'server' | 'client' | 'parse' | 'abort';

export class HttpError extends Error {
  readonly kind: HttpErrorKind;
  readonly status?: number;
  readonly url: string;
  constructor(kind: HttpErrorKind, url: string, message: string, status?: number) {
    super(message);
    this.name = 'HttpError';
    this.kind = kind;
    this.url = url;
    if (status !== undefined) this.status = status;
  }
}

export interface HttpOptions {
  signal?: AbortSignal;
  /** Nombre total d'essais (défaut 3). */
  retries?: number;
  venue?: string;
  /** TTL du cache mémoire en ms (0/absent = pas de cache). */
  cacheMs?: number;
  /** Base du backoff exponentiel en ms (défaut 500). */
  backoffMs?: number;
  /** Surcharge de fetch (tests). */
  fetchImpl?: typeof fetch;
  /** Intervalle minimal entre deux requêtes de cette bourse (surcharge ponctuelle). */
  minIntervalMs?: number;
  headers?: Record<string, string>;
  /** Délai max par tentative en ms (défaut 15 s). */
  timeoutMs?: number;
}

/**
 * Intervalle minimal par bourse, ≈ 50 % des limites documentées [À VÉRIFIER] :
 * Binance 1200 poids/min, OKX 20 req/2 s, Bybit 120 req/5 s, Hyperliquid 1200 poids/min.
 */
const DEFAULT_INTERVALS: Record<string, number> = {
  binance: 100,
  okx: 200,
  bybit: 90,
  hyperliquid: 100,
};
const FALLBACK_INTERVAL_MS = 150;
const MAX_BACKOFF_MS = 15_000;

const intervals = new Map<string, number>(Object.entries(DEFAULT_INTERVALS));
const nextFree = new Map<string, number>();
const cache = new Map<string, { exp: number; value: unknown }>();

/** Règle l'intervalle minimal (ms) entre requêtes d'une bourse. */
export function setVenueInterval(venue: string, ms: number): void {
  intervals.set(venue, Math.max(0, ms));
}

export function clearHttpCache(): void {
  cache.clear();
}

/** Réinitialise l'état interne (tests). */
export function resetHttpState(): void {
  cache.clear();
  nextFree.clear();
  intervals.clear();
  for (const [k, v] of Object.entries(DEFAULT_INTERVALS)) intervals.set(k, v);
}

function abortError(url: string): HttpError {
  return new HttpError('abort', url, 'requête annulée');
}

function sleep(ms: number, signal: AbortSignal | undefined, url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(url));
    const onAbort = (): void => {
      clearTimeout(id);
      reject(abortError(url));
    };
    const id = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function acquireSlot(
  venue: string,
  minInterval: number | undefined,
  signal: AbortSignal | undefined,
  url: string,
): Promise<void> {
  const interval = minInterval ?? intervals.get(venue) ?? FALLBACK_INTERVAL_MS;
  const now = Date.now();
  const start = Math.max(now, nextFree.get(venue) ?? 0);
  const end = start + interval;
  nextFree.set(venue, end);
  try {
    if (start > now) await sleep(start - now, signal, url);
    else if (signal?.aborted) throw abortError(url);
  } catch (e) {
    // libère le créneau réservé si personne ne l'a pris après nous
    if (nextFree.get(venue) === end) nextFree.set(venue, start);
    throw e;
  }
}

function parseRetryAfter(h: string | null): number | undefined {
  if (!h) return undefined;
  const s = Number(h);
  if (Number.isFinite(s) && s >= 0) return Math.min(s * 1000, MAX_BACKOFF_MS);
  const d = Date.parse(h);
  return Number.isNaN(d) ? undefined : Math.min(MAX_BACKOFF_MS, Math.max(0, d - Date.now()));
}

function backoffDelay(attempt: number, base: number): number {
  const exp = Math.min(MAX_BACKOFF_MS, base * 2 ** attempt);
  return exp / 2 + Math.random() * (exp / 2); // jitter
}

export async function getJson<T>(url: string, opts: HttpOptions = {}): Promise<T> {
  const { signal, venue = 'default', cacheMs = 0, backoffMs = 500 } = opts;
  const attempts = Math.max(1, opts.retries ?? 3);
  const doFetch = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  if (cacheMs > 0) {
    const hit = cache.get(url);
    if (hit && hit.exp > Date.now()) return hit.value as T;
  }

  let lastErr: HttpError | undefined;
  for (let i = 0; i < attempts; i++) {
    if (signal?.aborted) throw abortError(url);
    await acquireSlot(venue, opts.minIntervalMs, signal, url);

    let retryAfter: number | undefined;
    const ctrl = new AbortController();
    const onAbort = (): void => ctrl.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 15_000);
    try {
      const init: RequestInit = {
        headers: { Accept: 'application/json', ...opts.headers },
        signal: ctrl.signal,
      };
      const res = await doFetch(url, init);
      if (res.status === 429) {
        retryAfter = parseRetryAfter(res.headers.get('Retry-After'));
        lastErr = new HttpError('rate_limit', url, 'limite de débit atteinte (429)', 429);
      } else if (res.status >= 500) {
        lastErr = new HttpError('server', url, `erreur serveur ${res.status}`, res.status);
      } else if (!res.ok) {
        throw new HttpError('client', url, `erreur HTTP ${res.status}`, res.status);
      } else {
        let value: unknown;
        try {
          value = await res.json();
        } catch {
          throw new HttpError('parse', url, 'JSON invalide', res.status);
        }
        if (cacheMs > 0) cache.set(url, { exp: Date.now() + cacheMs, value });
        return value as T;
      }
    } catch (e) {
      if (e instanceof HttpError) {
        if (e.kind === 'client' || e.kind === 'parse' || e.kind === 'abort') throw e;
        lastErr = e;
      } else if (signal?.aborted) {
        throw abortError(url);
      } else {
        lastErr = new HttpError('network', url, e instanceof Error ? e.message : 'erreur réseau');
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }

    if (i < attempts - 1) {
      const wait = Math.max(retryAfter ?? 0, backoffDelay(i, backoffMs));
      await sleep(wait, signal, url);
    }
  }
  throw lastErr ?? new HttpError('network', url, 'échec');
}
