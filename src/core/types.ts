/**
 * Contrats du Core (SPEC_TECHNIQUE §3.3). AUCUNE logique ici.
 * Conventions : prix en flottant, tailles en USD notionnel, temps en ms UTC,
 * taux en fractions (0,0001 = 0,01 %).
 */

export type Asset = 'BTC' | 'ETH' | 'SOL' | 'HYPE';
/** Timeframes du graphique / du biais. */
export type TF = '15m' | '1h' | '4h' | '1D' | '1W';
/** Timeframes proposés pour les tunnels MTF. */
export type TunnelTF = '1m' | '3m' | '5m' | '15m' | '30m' | '1h' | '2h' | '4h' | '12h' | '1D' | '3D';
export type Venue = 'OKX' | 'Binance' | 'Bybit' | 'Bitget' | 'Hyperliquid';
export type CardId = 'price' | 'book' | 'funding' | 'oi' | 'ls' | 'liq' | 'basis' | 'etf';
export type PivotPeriod = 'D' | 'W' | 'M' | 'Y';
export type PivotLevel = 'P' | 'R1' | 'S1' | 'R2' | 'S2' | 'R3' | 'S3' | 'R4' | 'S4' | 'R5' | 'S5';

/** Minutes par timeframe (graphique et tunnels). */
export const TF_MINUTES: Record<TunnelTF | TF, number> = {
  '1m': 1,
  '3m': 3,
  '5m': 5,
  '15m': 15,
  '30m': 30,
  '1h': 60,
  '2h': 120,
  '4h': 240,
  '12h': 720,
  '1D': 1440,
  '3D': 4320,
  '1W': 10080,
};

export interface Candle {
  /** Début de bougie, ms UTC. */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  /** Volume (USD notionnel si dispo, sinon base). */
  v: number;
  /** false = bougie en formation. */
  closed: boolean;
}

export interface FundingPoint {
  t: number;
  rate: number;
  venue: Venue;
}
export interface OIPoint {
  t: number;
  oiUsd: number;
  venue: Venue;
}
export interface LSPoint {
  t: number;
  ratio: number;
  venue: Venue;
}
export interface Liquidation {
  t: number;
  side: 'long' | 'short';
  usd: number;
  price: number;
  venue: Venue;
}
export interface BookLevel {
  price: number;
  usd: number;
}
export interface Trade {
  t: number;
  price: number;
  usd: number;
  side: 'buy' | 'sell';
  venue: Venue;
}

/** Mur de liquidité du carnet. */
export interface Wall {
  side: 'bid' | 'ask';
  price: number;
  usd: number;
  /** Début d'observation (ms). */
  startT: number;
  /** Dernière observation (ms) ; absent = toujours actif. */
  endT?: number;
  venue: Venue;
  /** Le prix l'a déjà touché depuis son apparition. */
  touched: boolean;
  /** Score normalisé 0..1 (taille relative). */
  z: number;
}

/**
 * Tunnel MTF : tableaux ALIGNÉS sur les bougies du graphique (même longueur).
 * `ready=false` => historique insuffisant, ne jamais l'afficher.
 */
export interface Tunnel {
  tf: TunnelTF;
  lo: number[];
  mid: number[];
  hi: number[];
  ready: boolean;
}

export interface ScoreResult {
  /** −5..+5, `null` = n/a (exclu du biais). */
  s: number | null;
  /** Règle appliquée + valeurs d'entrée, pour l'infobulle. */
  why: string;
  inputs: Record<string, number>;
}

export type VerdictLabel = 'Haussier fort' | 'Haussier' | 'Neutre' | 'Baissier' | 'Baissier fort';

export interface BiasResult {
  tf: TF;
  bull: number; // %
  bear: number; // %
  neutral: number; // %
  net: number; // −100..+100
  verdict: VerdictLabel;
  families: Record<'trend' | 'pos' | 'flow', { net: number; bull: number; bear: number }>;
}

export interface AlertEvent {
  t: number;
  asset: Asset;
  tf: TF;
  card: CardId;
  text: string;
}
