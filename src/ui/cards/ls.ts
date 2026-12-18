// STUB (carte Ratio L/S) : remplacer par l'implémentation. Garder l'export `createLsCard`.
import type { Card } from './card';
export function createLsCard(): Card {
  let el: HTMLElement | null = null;
  return {
    id: 'ls',
    title: 'Ratio L/S',
    info: 'À implémenter.',
    mount(body) {
      el = body;
      el.textContent = 'Ratio L/S — à implémenter';
    },
    update() {},
    resize() {},
  };
}
