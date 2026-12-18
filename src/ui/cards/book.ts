// STUB (carte Carnet) : remplacer par l'implémentation. Garder l'export `createBookCard`.
import type { Card } from './card';
export function createBookCard(): Card {
  let el: HTMLElement | null = null;
  return {
    id: 'book',
    title: 'Carnet',
    info: 'À implémenter.',
    mount(body) {
      el = body;
      el.textContent = 'Carnet — à implémenter';
    },
    update() {},
    resize() {},
  };
}
