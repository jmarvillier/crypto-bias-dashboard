// Cache IndexedDB des bougies par (actif, TF). Dégradation silencieuse si indisponible.
import type { Candle } from '@/core/types';

export interface CandleCache {
  get(key: string): Promise<Candle[] | undefined>;
  put(key: string, candles: Candle[]): Promise<void>;
  /** Extensions additives. */
  delete?(key: string): Promise<void>;
}

export interface CandleCacheOptions {
  dbName?: string;
  /** Injection (tests) ; défaut globalThis.indexedDB. */
  factory?: IDBFactory | undefined;
}

const STORE = 'candles';

/** Clé de cache : actif + timeframe, ex. cacheKey('BTC','1h') = 'BTC|1h'. */
export function cacheKey(asset: string, tf: string): string {
  return `${asset}|${tf}`;
}

export function openCandleCache(opts: CandleCacheOptions = {}): CandleCache {
  const dbName = opts.dbName ?? 'cbd-candles';
  let dbP: Promise<IDBDatabase | undefined> | undefined;

  const open = (): Promise<IDBDatabase | undefined> => {
    dbP ??= new Promise((resolve) => {
      try {
        const idb = 'factory' in opts ? opts.factory : globalThis.indexedDB;
        if (!idb) return resolve(undefined);
        const req = idb.open(dbName, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
        };
        const fail = (): void => {
          dbP = undefined; // permet une nouvelle tentative
          resolve(undefined);
        };
        req.onsuccess = () => {
          const db = req.result;
          const reset = (): void => {
            dbP = undefined;
            db.close();
          };
          db.onversionchange = reset;
          db.onclose = () => {
            dbP = undefined;
          };
          resolve(db);
        };
        req.onerror = fail;
        req.onblocked = fail;
      } catch {
        dbP = undefined;
        resolve(undefined);
      }
    });
    return dbP;
  };

  const run = async <T>(
    mode: IDBTransactionMode,
    fn: (s: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T | undefined> => {
    const db = await open();
    if (!db) return undefined;
    return new Promise<T | undefined>((resolve) => {
      try {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        let out: T | undefined;
        req.onsuccess = () => {
          out = req.result;
        };
        tx.oncomplete = () => resolve(out);
        tx.onerror = tx.onabort = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
  };

  return {
    async get(key) {
      const v = await run<unknown>('readonly', (s) => s.get(key));
      return Array.isArray(v) ? (v as Candle[]) : undefined;
    },
    async put(key, candles) {
      await run('readwrite', (s) => s.put(candles, key));
    },
    async delete(key) {
      await run('readwrite', (s) => s.delete(key));
    },
  };
}
