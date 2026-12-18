/** Contrat du Hub de données (réel : `data/hub.ts`, simulé : `data/sim.ts`). AUCUNE logique. */
import type { Asset, TF } from '@/core/types';
import type { Snapshot } from '@/store/types';

export interface Hub {
  /** Charge toutes les séries nécessaires (en parallèle) et renvoie un snapshot initial. Annulable. */
  load(asset: Asset, tf: TF, signal?: AbortSignal): Promise<Snapshot>;
  /** Mises à jour temps réel du snapshot courant (cadence libre ; l'UI batch via rAF). Renvoie l'unsubscribe. */
  subscribe(cb: (s: Snapshot) => void): () => void;
  /** Coupe WS / timers. */
  dispose(): void;
}
