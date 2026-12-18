// Registre des cartes (propriété du scaffold ; ne pas modifier : chaque unité implémente son fichier).
import type { Card } from './card';
import { createPriceCard } from './price';
import { createBookCard } from './book';
import { createFundingCard } from './funding';
import { createOiCard } from './oi';
import { createLsCard } from './ls';
import { createLiqCard } from './liq';
import { createBasisCard } from './basis';
import { createEtfCard } from './etf';
export type { Card, CardContext } from './card';
/** Ordre d'affichage de la grille. */
export function createCards(): Card[] {
  return [
    createPriceCard(),
    createBookCard(),
    createFundingCard(),
    createOiCard(),
    createLsCard(),
    createLiqCard(),
    createBasisCard(),
    createEtfCard(),
  ];
}
