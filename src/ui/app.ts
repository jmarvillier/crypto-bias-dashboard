// STUB (unité 9 « Shell UI »). Garder `mountApp` : orchestre hub → scoring → store → cartes.
import type { Hub } from '@/data/types';
import type { Store } from '@/store/types';
import type { Card } from '@/ui/cards/card';
export interface AppDeps {
  hub: Hub;
  store: Store;
  cards: Card[];
}
export function mountApp(root: HTMLElement, _deps: AppDeps): { destroy(): void } {
  root.textContent = 'Crypto Bias Dashboard — shell à implémenter';
  return {
    destroy() {
      root.textContent = '';
    },
  };
}
