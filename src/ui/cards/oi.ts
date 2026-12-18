// STUB (carte OI vs prix) : remplacer par l'implémentation. Garder l'export `createOiCard`.
import type { Card } from './card';
export function createOiCard(): Card {
  let el: HTMLElement | null = null;
  return {
    id: 'oi',
    title: 'OI vs prix',
    info: 'À implémenter.',
    mount(body) {
      el = body;
      el.textContent = 'OI vs prix — à implémenter';
    },
    update() {},
    resize() {},
  };
}
