// STUB (carte Flux ETF) : remplacer par l'implémentation. Garder l'export `createEtfCard`.
import type { Card } from './card';
export function createEtfCard(): Card {
  let el: HTMLElement | null = null;
  return {
    id: 'etf',
    title: 'Flux ETF',
    info: 'À implémenter.',
    mount(body) {
      el = body;
      el.textContent = 'Flux ETF — à implémenter';
    },
    update() {},
    resize() {},
  };
}
