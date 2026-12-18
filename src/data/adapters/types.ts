/** Contrat d'un adaptateur de bourse (SPEC_TECHNIQUE §3.4). AUCUNE logique. */
import type {
  Asset,
  BookLevel,
  Candle,
  FundingPoint,
  Liquidation,
  LSPoint,
  OIPoint,
  Trade,
  Venue,
} from '@/core/types';

export type Capability =
  | 'candles'
  | 'ticker'
  | 'book'
  | 'trades'
  | 'liquidations'
  | 'funding'
  | 'openInterest'
  | 'longShort'
  | 'basis';

/** Barres supportées par `candles()` (OKX : suffixe `utc` pour 1D/3D/1W). */
export type Bar = '1m' | '3m' | '5m' | '15m' | '30m' | '1h' | '2h' | '4h' | '12h' | '1D' | '3D' | '1W';

export interface Ticker {
  last: number;
  open24h: number;
  t: number;
  venue: Venue;
}
export interface BookSnapshot {
  asks: BookLevel[];
  bids: BookLevel[];
  t: number;
  venue: Venue;
}
export interface BasisPoint {
  t: number;
  basis: number;
  venue: Venue;
}

/** Flux push minimaliste ; `unsubscribe` ferme proprement (AbortController côté impl.). */
export interface Stream<T> {
  subscribe(cb: (v: T) => void): () => void;
}

export interface VenueAdapter {
  id: Venue;
  /** `null` = actif non listé sur cette bourse. */
  symbol(asset: Asset): string | null;
  capabilities: ReadonlySet<Capability>;
  /** `before` = ms, bougies strictement antérieures. Ordre croissant en sortie, dernière éventuellement non clôturée. */
  candles(
    asset: Asset,
    bar: Bar,
    opts?: { before?: number; limit?: number; signal?: AbortSignal },
  ): Promise<Candle[]>;
  ticker$(asset: Asset): Stream<Ticker>;
  book$(asset: Asset): Stream<BookSnapshot>;
  /** Carnet profond par REST (≈1 000 niveaux), pour la heatmap et la note du carnet. Optionnel. */
  depth?(asset: Asset, opts?: { signal?: AbortSignal }): Promise<BookSnapshot>;
  trades$(asset: Asset): Stream<Trade>;
  liquidations$(asset: Asset): Stream<Liquidation>;
  funding(asset: Asset, opts?: { signal?: AbortSignal }): Promise<FundingPoint[]>;
  openInterest(asset: Asset, bar: Bar, opts?: { signal?: AbortSignal }): Promise<OIPoint[]>;
  longShortRatio?(asset: Asset, bar: Bar, opts?: { signal?: AbortSignal }): Promise<LSPoint[]>;
  basis?(asset: Asset, opts?: { signal?: AbortSignal }): Promise<BasisPoint[]>;
}
