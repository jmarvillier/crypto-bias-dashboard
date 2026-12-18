// STUB (unité 9) : bootstrap. `?sim=1` → hub simulé ; sinon hub réel.
import './ui/styles/tokens.css';
import { createSimHub } from '@/data/sim';
import { createHub } from '@/data/hub';
import { createStore } from '@/store/store';
import { createCards } from '@/ui/cards';
import { mountApp } from '@/ui/app';

const root = document.getElementById('app')!;
const sim = new URLSearchParams(location.search).has('sim');
mountApp(root, { hub: sim ? createSimHub() : createHub(), store: createStore(), cards: createCards() });
