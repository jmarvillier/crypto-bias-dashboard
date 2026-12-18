// STUB (unité 3 « Notation ») : toutes les constantes de scoring/alertes, avec justification en commentaire.
import type { TF } from '@/core/types';
export type Thresholds = Record<string, number>;
export const thresholds: Record<TF, Thresholds> = { '15m': {}, '1h': {}, '4h': {}, '1D': {}, '1W': {} };
