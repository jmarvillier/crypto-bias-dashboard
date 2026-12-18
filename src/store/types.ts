/** Contrats du Store et du Snapshot (AUCUNE logique). */
import type { DeepBook } from '@/core/book';
import type {
  Asset,
  AlertEvent,
  BiasResult,
  BookLevel,
  Candle,
  CardId,
  FundingPoint,
  Liquidation,
  LSPoint,
  OIPoint,
  PivotLevel,
  PivotPeriod,
  ScoreResult,
  TF,
  TunnelTF,
  Venue,
  Wall,
} from '@/core/types';

export type SourceState = 'live' | 'degraded' | 'down';
export interface SourceStatus {
  venue: Venue | 'Farside';
  state: SourceState;
  /** Latence en ms, si connue. */
  latencyMs?: number;
  /** Dernière mise à jour, ms UTC. */
  updatedAt?: number;
}

/**
 * Toutes les séries d'un (actif, timeframe) consommées par les cartes et le scoring.
 * Une donnée absente = `null` / tableau vide : jamais inventée (SPEC_FONCTIONNELLE §1.4).
 */
export interface Snapshot {
  asset: Asset;
  tf: TF;
  /** Horloge de référence (ms UTC). */
  now: number;
  /** Bougies du graphique (≈ 900 dernières, dernière = en formation). */
  candles: Candle[];
  /** Bougies de chaque timeframe de tunnel actif (≥ ~700 bougies, cf. SPEC_TECHNIQUE §5.2). */
  candlesByTf: Partial<Record<TunnelTF, Candle[]>>;
  /** Bougies 1D UTC (≥ 1 an) servant aux pivots D/W/M/Y. */
  daily: Candle[];
  last: number;
  /** Prix il y a 24 h (variation 24 h). */
  open24: number;
  /** Funding courant par bourse. */
  funding: FundingPoint[];
  /** Historique de funding moyen (fraction), pas = timeframe. */
  fundingHist: number[];
  /** Open interest agrégé (USD), même pas que le timeframe. */
  oi: OIPoint[];
  /** Ratio long/short (série agrégée). */
  ls: LSPoint[];
  /** Basis en fraction ((futures − spot)/spot), série agrégée. */
  basis: number[];
  /** Écart de basis entre bourses (fraction). */
  basisSpread: number[];
  /** Liquidations agrégées par bougie (24 bougies+), USD. */
  liqBuckets: { t: number; long: number; short: number }[];
  /** Flux des dernières liquidations (plus récente en dernier). */
  liqFeed: Liquidation[];
  book: { asks: BookLevel[]; bids: BookLevel[] };
  /** Carnet profond (REST) ; `null`/absent = seulement le flux WebSocket (quelques niveaux). */
  depth?: DeepBook | null;
  walls: Wall[];
  /** Flux ETF nets quotidiens en USD (12 derniers jours) ; `null` = n/a pour l'actif. */
  etf: number[] | null;
  /** Open interest total de l'actif (USD), pour normaliser les liquidations. */
  oiTotal: number;
  sources: SourceStatus[];
}

export interface TunnelCfg {
  on: boolean;
  tf: TunnelTF;
  c: string;
  op: number;
}
export interface PivotCfg {
  on: boolean;
  c: string;
  a: number;
}

/** Config persistée (schéma `cd2` du prototype, docs/prototype/index.html l.232). */
export interface Config {
  tunOn: boolean;
  pivOn: boolean;
  tun: TunnelCfg[];
  piv: Record<PivotPeriod, PivotCfg>;
  lv: Record<PivotLevel, boolean>;
  names: boolean;
  prices: boolean;
  pos: 'left' | 'right';
  width: number;
  /** Nombre de périodes passées affichées (1..5). */
  max: number;
  autoscale: boolean;
}

export interface PersistedState {
  v: number;
  asset: Asset;
  tf: TF;
  notify: boolean;
  cfg: Config;
}

export interface AppState {
  asset: Asset;
  tf: TF;
  cfg: Config;
  notify: boolean;
  snapshot: Snapshot | null;
  scores: Partial<Record<CardId, ScoreResult>>;
  alerts: Partial<Record<CardId, boolean>>;
  bias: BiasResult | null;
  alertLog: AlertEvent[];
  online: boolean;
}

export type Listener = (s: AppState) => void;
export interface Store {
  get(): AppState;
  set(patch: Partial<AppState>): void;
  subscribe(fn: Listener): () => void;
}
