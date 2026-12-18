// STUB (carte Prix / Vegas) : remplacer par l'implémentation. Garder l'export `createPriceCard`.
import type { Card } from './card';
export function createPriceCard(): Card {
  let el: HTMLElement | null = null;
  return {
    id: 'price',
    title: 'Prix / Vegas',
    info: 'À implémenter.',
    mount(body) {
      el = body;
      el.textContent = 'Prix / Vegas — à implémenter';
    },
    update() {},
    resize() {},
  };
}
