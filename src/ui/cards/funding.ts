// STUB (carte Funding) : remplacer par l'implémentation. Garder l'export `createFundingCard`.
import type { Card } from './card';
export function createFundingCard(): Card {
  let el: HTMLElement | null = null;
  return {
    id: 'funding',
    title: 'Funding',
    info: 'À implémenter.',
    mount(body) {
      el = body;
      el.textContent = 'Funding — à implémenter';
    },
    update() {},
    resize() {},
  };
}
