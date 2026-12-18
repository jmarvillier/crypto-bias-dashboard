// Bootstrap : `?sim=1` → hub simulé ; sinon hub réel (peut lever tant qu'il n'est pas implémenté : message affiché).
import './ui/styles/tokens.css';
import './ui/styles/layout.css';
import './ui/styles/components.css';
import { createSimHub } from '@/data/sim';
import { createHub } from '@/data/hub';
import type { Hub } from '@/data/types';
import { createStore } from '@/store/store';
import { createCards } from '@/ui/cards';
import { mountApp } from '@/ui/app';

const root = document.getElementById('app')!;
const q = new URLSearchParams(location.search);
const sim = q.has('sim') && !['0', 'false'].includes(q.get('sim') ?? '');

let hub: Hub | null = null;
try {
  hub = sim ? createSimHub() : createHub();
} catch (e) {
  const box = document.createElement('div');
  box.className = 'banner err';
  box.setAttribute('role', 'alert');
  box.textContent = `Sources de données indisponibles (${e instanceof Error ? e.message : String(e)}). Ajoutez ?sim=1 à l'adresse pour utiliser des données simulées.`;
  root.replaceChildren(box);
}
if (hub) mountApp(root, { hub, store: createStore(), cards: createCards(), sim });
