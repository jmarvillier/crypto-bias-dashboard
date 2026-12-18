// STUB (carte Basis) : remplacer par l'implémentation. Garder l'export `createBasisCard`.
import type { Card } from './card';
export function createBasisCard(): Card {
  let el: HTMLElement | null = null;
  return {
    id: 'basis',
    title: 'Basis',
    info: 'À implémenter.',
    mount(body) {
      el = body;
      el.textContent = 'Basis — à implémenter';
    },
    update() {},
    resize() {},
  };
}
