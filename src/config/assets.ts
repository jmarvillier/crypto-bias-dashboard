import type { Asset, Venue } from '@/core/types';

export const ASSET_LIST: Asset[] = ['BTC', 'ETH', 'SOL', 'HYPE'];

/** Symboles par bourse (`null` = non listé / à confirmer par les spikes). */
export const SYMBOLS: Record<Asset, Partial<Record<Venue, string | null>>> = {
  BTC: { OKX: 'BTC-USDT-SWAP', Binance: 'BTCUSDT', Bybit: 'BTCUSDT' },
  ETH: { OKX: 'ETH-USDT-SWAP', Binance: 'ETHUSDT', Bybit: 'ETHUSDT' },
  SOL: { OKX: 'SOL-USDT-SWAP', Binance: 'SOLUSDT', Bybit: 'SOLUSDT' },
  HYPE: { OKX: 'HYPE-USDT-SWAP', Binance: 'HYPEUSDT', Bybit: 'HYPEUSDT' },
};

export const V1_VENUES: Venue[] = ['OKX', 'Binance', 'Bybit'];

/** Actifs ayant des flux ETF. */
export const ETF_ASSETS: Asset[] = ['BTC', 'ETH'];

/** Paramètres de la simulation (repris du prototype l.208). */
export const SIM_PARAMS: Record<Asset, { p: number; vol: number; v: number; oi: number; etf?: number }> = {
  BTC: { p: 43000, vol: 0.0014, v: 900, oi: 9.5e9, etf: 300e6 },
  ETH: { p: 1650, vol: 0.0019, v: 9000, oi: 4.2e9, etf: 60e6 },
  SOL: { p: 74, vol: 0.0026, v: 90000, oi: 1.6e9 },
  HYPE: { p: 24, vol: 0.0035, v: 250000, oi: 1.1e9 },
};
