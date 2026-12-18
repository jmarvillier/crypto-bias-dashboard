/**
 * Contrat d'une carte. Le CADRE (titre, ⓘ, étoiles, ⚡, badge source, ⛶ plein écran, fond dégradé) est rendu par le
 * shell UI (unité 9) ; la carte ne gère que son CORPS (canvas, listes…).
 */
import type { Asset, CardId, ScoreResult, TF } from '@/core/types';
import type { Config, Snapshot } from '@/store/types';

export interface CardContext {
  snapshot: Snapshot;
  cfg: Config;
  asset: Asset;
  tf: TF;
  result: ScoreResult | null;
  alert: boolean;
  /** Pour un changement de config depuis la carte (ex. panneau de réglages du Prix). */
  patchConfig(patch: (cfg: Config) => void): void;
}

export interface Card {
  id: CardId;
  title: string;
  /** Texte de l'infobulle ⓘ (ce que mesure l'indicateur, comment le lire, règle de notation) — en français. */
  info: string;
  /** Appelé une fois ; construire le DOM / canvases dans `body`. */
  mount(body: HTMLElement): void;
  /** Appelé à chaque nouveau contexte ; le rendu canvas est batché par le shell via rAF. */
  update(ctx: CardContext): void;
  /** Redessiner à la nouvelle taille (plein écran, resize). */
  resize(): void;
  destroy?(): void;
}
