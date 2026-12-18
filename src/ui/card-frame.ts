/**
 * CADRE d'une carte (titre, ⓘ, ⚡, étoiles, badge source, ⛶, fond dégradé, états) : le corps reste à la carte.
 * Tout le texte est posé via textContent.
 */
import type { CardId, ScoreResult } from '@/core/types';
import type { SourceState, SourceStatus } from '@/store/types';
import type { Card } from './cards/card';
import { CARD_NAMES, cardTint, fmtTime, renderStars, scoreAria, scoreTip } from './format';
import { attachTip, refreshTip } from './tooltip';

type SpanCols = 4 | 8 | 12;
interface Tag {
  label: string;
  cls: 't-live' | 't-rest' | 't-calc' | 't-day';
}
export const CARD_LAYOUT: Record<CardId, { span: SpanCols; tags: Tag[] }> = {
  price: {
    span: 8,
    tags: [
      { label: 'WS live', cls: 't-live' },
      { label: 'calculé', cls: 't-calc' },
    ],
  },
  book: { span: 4, tags: [{ label: 'WS live', cls: 't-live' }] },
  funding: { span: 4, tags: [{ label: 'REST 1 min', cls: 't-rest' }] },
  oi: { span: 4, tags: [{ label: 'REST 1 min', cls: 't-rest' }] },
  ls: {
    span: 4,
    tags: [
      { label: 'REST 1 min', cls: 't-rest' },
      { label: 'calculé', cls: 't-calc' },
    ],
  },
  liq: { span: 8, tags: [{ label: 'WS live', cls: 't-live' }] },
  basis: { span: 4, tags: [{ label: 'calculé', cls: 't-calc' }] },
  etf: { span: 12, tags: [{ label: 'J-1 · quotidien', cls: 't-day' }] },
};

export type FrameState = 'loading' | 'ready' | 'down';

export interface CardStatus {
  state: SourceState | 'unknown';
  /** Dernière mise à jour connue (ms) quand la carte est coupée. */
  since?: number;
}

/** Statut agrégé d'une carte d'après les sources qui l'alimentent (redondantes : coupée = toutes coupées). */
export function cardStatus(id: CardId, sources: SourceStatus[] | undefined): CardStatus {
  const rel = (sources ?? []).filter((s) => (id === 'etf' ? s.venue === 'Farside' : s.venue !== 'Farside'));
  if (!rel.length) return { state: 'unknown' };
  if (rel.every((s) => s.state === 'down')) {
    const t = Math.max(0, ...rel.map((s) => s.updatedAt ?? 0));
    return { state: 'down', since: t || undefined };
  }
  if (rel.some((s) => s.state !== 'live')) return { state: 'degraded' };
  return { state: 'live' };
}

export interface CardFrame {
  id: CardId;
  card: Card;
  el: HTMLElement;
  body: HTMLElement;
  setState(state: FrameState, since?: number): void;
  setScore(result: ScoreResult | null, naReason?: string): void;
  setAlert(on: boolean, text?: string): void;
  setFresh(degraded: boolean): void;
  destroy(): void;
}

export function createCardFrame(card: Card, onFullscreen: (el: HTMLElement) => void): CardFrame {
  const id = card.id;
  const name = CARD_NAMES[id];
  const el = document.createElement('section');
  el.className = `card s${CARD_LAYOUT[id].span}`;
  el.id = 'card-' + id;
  el.dataset.card = id;
  el.dataset.state = 'loading';
  el.setAttribute('aria-labelledby', `card-${id}-t`);

  const h = document.createElement('h3');
  const left = document.createElement('span');
  const title = document.createElement('span');
  title.id = `card-${id}-t`;
  title.textContent = card.title;
  const info = document.createElement('button');
  info.type = 'button';
  info.className = 'info';
  info.textContent = 'ⓘ';
  info.setAttribute('aria-label', `Explication : ${card.title}`);
  const detachInfo = attachTip(info, () => card.info);
  left.append(title, info);

  const rt = document.createElement('span');
  rt.className = 'rt';
  const bolt = document.createElement('span');
  bolt.className = 'bolt';
  bolt.tabIndex = 0;
  bolt.hidden = true;
  bolt.textContent = '⚡';
  bolt.setAttribute('role', 'img');
  bolt.setAttribute('aria-label', 'Alerte en cours');
  let boltText = '';
  const detachBolt = attachTip(bolt, () => '⚡ ' + boltText);

  const stars = document.createElement('span');
  stars.className = 'stars';
  stars.tabIndex = 0;
  stars.setAttribute('role', 'img');
  let starsTip = '';
  const detachStars = attachTip(stars, () => starsTip);

  const tags = document.createElement('span');
  for (const t of CARD_LAYOUT[id].tags) {
    const s = document.createElement('span');
    s.className = `tag ${t.cls}`;
    s.textContent = t.label;
    tags.append(s, ' ');
  }
  const fresh = document.createElement('span');
  fresh.className = 'tag t-warn';
  fresh.textContent = 'dégradé';
  fresh.title = 'Donnée dégradée (polling ou source secondaire) : fraîcheur réduite.';
  fresh.hidden = true;
  tags.append(fresh);

  const fsb = document.createElement('button');
  fsb.type = 'button';
  fsb.className = 'fsb';
  fsb.textContent = '⛶';
  fsb.title = 'Plein écran (Échap pour réduire)';
  fsb.setAttribute('aria-label', 'Plein écran');
  fsb.setAttribute('aria-pressed', 'false');
  fsb.addEventListener('click', () => onFullscreen(el));

  rt.append(bolt, stars, tags, fsb);
  h.append(left, rt);

  const note = document.createElement('p');
  note.className = 'card-note';
  note.setAttribute('role', 'status');
  const skel = document.createElement('div');
  skel.className = 'skel';
  skel.setAttribute('aria-hidden', 'true');
  skel.append(document.createElement('i'), document.createElement('i'), document.createElement('i'));
  const body = document.createElement('div');
  body.className = 'card-body';
  el.append(h, note, skel, body);

  card.mount(body);
  renderStars(stars, null);

  return {
    id,
    card,
    el,
    body,
    setState(state, since) {
      el.dataset.state = state;
      el.setAttribute('aria-busy', String(state === 'loading'));
      note.textContent =
        state === 'down' ? `Données indisponibles${since ? ' depuis ' + fmtTime(since) : ''}` : '';
    },
    setScore(result, naReason) {
      const s = result ? result.s : null;
      renderStars(stars, s);
      stars.setAttribute('aria-label', scoreAria(name, s));
      starsTip =
        s === null
          ? `${name} : n/a\n${naReason ?? 'Non applicable pour cet actif.'}`
          : scoreTip(name, s, result?.why ?? '');
      refreshTip(stars, starsTip);
      const t = cardTint(s);
      el.style.background = t.background;
      el.style.borderColor = t.border;
    },
    setAlert(on, text) {
      bolt.hidden = !on;
      boltText = text ?? '';
      if (on) refreshTip(bolt, '⚡ ' + boltText);
    },
    setFresh(degraded) {
      fresh.hidden = !degraded;
    },
    destroy() {
      detachInfo();
      detachBolt();
      detachStars();
      card.destroy?.();
      el.remove();
    },
  };
}
