// STUB (carte Liquidations) : remplacer par l'implémentation. Garder l'export `createLiqCard`.
import type { Card } from './card';
export function createLiqCard(): Card {
  let el: HTMLElement | null = null;
  return {
    id: 'liq',
    title: 'Liquidations',
    info: 'À implémenter.',
    mount(body) {
      el = body;
      el.textContent = 'Liquidations — à implémenter';
    },
    update() {},
    resize() {},
  };
}
