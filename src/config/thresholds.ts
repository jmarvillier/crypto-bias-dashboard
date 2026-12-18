// Unité 3 « Notation » : TOUTES les constantes de scoring et d'alertes.
// Valeurs du prototype (docs/prototype/index.html l.565-645), mises à l'échelle de la volatilité du TF
// là où la grandeur dépend de la durée d'une bougie (variations de prix / d'OI sur 24 bougies).
// Les taux (funding, basis) et l'oscillateur WaveTrend sont indépendants du TF : mêmes seuils partout
// (paramétrables à terme, SPEC_FONCTIONNELLE §4.5).
import type { Asset, TF } from '@/core/types';

export interface Thresholds {
  /** Multiple de volatilité du TF vs 15m (prototype : 1 / 2 / 4 / 10 / 25). */
  volMult: number;
  /** Facteur d'échelle des variations d'OI : sqrt(volMult / 2), égal à 1 en 1h (référence du prototype). */
  oiScale: number;

  // Prix
  /** Écart au centre du tunnel (en ATR) donnant la note de tunnel maximale. */
  priceZFull: number;
  /** Note maximale du tunnel (points). */
  priceTunnelMax: number;
  /** Période de l'ATR. */
  atrPeriod: number;
  /** Nombre de dernières bougies testées pour la cassure du tunnel. */
  breakoutBars: number;

  // Carnet
  bookLevels: number;
  bookGain: number;
  /** Mur « gros » : score z minimal. */
  wallZ: number;
  /** Mur proche : écart relatif maximal au prix. */
  wallDist: number;

  // Funding (en %, ex. 0,01 = 0,01 %)
  fundHigh: number;
  fundHighSpan: number;
  fundLow: number;
  fundLowSpan: number;
  fundAlert: number;

  // OI vs prix
  oiBars: number;
  oiNorm: number;
  oiDead: number;
  oiSqueeze: number;
  oiCapitulation: number;
  oiAlert: number;

  // L/S (WaveTrend)
  wtZone: number;
  wtSpan: number;
  wtAlert: number;

  // Liquidations
  liqBars: number;
  liqDead: number;
  liqGain: number;
  /** Liquidation unique > fraction de l'OI total. */
  liqAlertOi: number;
  liqAlertMs: number;

  // Basis (en %)
  basisNegSpan: number;
  basisHealthyEnd: number;
  basisHealthyRamp: number;
  basisHealthyMax: number;
  basisHeatSpan: number;
  basisAlert: number;

  // ETF
  etfPeriods: number;
  etfNormalMult: number;
  etfAlertMult: number;

  // Biais
  verdictStrongBull: number;
  verdictBull: number;
  verdictBear: number;
  verdictStrongBear: number;
  bookWeight: number;
  alertLogMax: number;
}

const VOL_MULT: Record<TF, number> = { '15m': 1, '1h': 2, '4h': 4, '1D': 10, '1W': 25 };

function make(tf: TF): Thresholds {
  const volMult = VOL_MULT[tf];
  return {
    volMult,
    oiScale: Math.sqrt(volMult / 2),
    priceZFull: 3,
    priceTunnelMax: 3,
    atrPeriod: 14,
    breakoutBars: 3,
    bookLevels: 8,
    bookGain: 8,
    wallZ: 0.85,
    wallDist: 0.0015,
    fundHigh: 0.01,
    fundHighSpan: 0.04,
    fundLow: -0.005,
    fundLowSpan: 0.03,
    fundAlert: 0.03,
    oiBars: 24,
    oiNorm: 0.017,
    oiDead: 0.5,
    oiSqueeze: 0.4,
    oiCapitulation: 0.3,
    oiAlert: 0.04,
    wtZone: 40,
    wtSpan: 40,
    wtAlert: 75,
    liqBars: 24,
    liqDead: 0.1,
    liqGain: 6,
    liqAlertOi: 0.0007,
    liqAlertMs: 8000,
    basisNegSpan: 0.05,
    basisHealthyEnd: 0.08,
    basisHealthyRamp: 0.04,
    basisHealthyMax: 2.5,
    basisHeatSpan: 0.1,
    basisAlert: 0.06,
    etfPeriods: 5,
    etfNormalMult: 3,
    etfAlertMult: 1.1,
    verdictStrongBull: 40,
    verdictBull: 15,
    verdictBear: -15,
    verdictStrongBear: -40,
    bookWeight: 0.5,
    alertLogMax: 20,
  };
}

export const thresholds: Record<TF, Thresholds> = {
  '15m': make('15m'),
  '1h': make('1h'),
  '4h': make('4h'),
  '1D': make('1D'),
  '1W': make('1W'),
};

/** Volatilité par bougie 15m de l'actif (prototype l.208), normalise les variations de prix. */
export const assetVol: Record<Asset, number> = { BTC: 0.0014, ETH: 0.0019, SOL: 0.0026, HYPE: 0.0035 };

/** Flux ETF « normal » quotidien (USD) : BTC 300 M$, ETH 60 M$ (prototype). Autres : repli. */
export const etfNormal: Record<Asset, number> = { BTC: 300e6, ETH: 60e6, SOL: 20e6, HYPE: 20e6 };
