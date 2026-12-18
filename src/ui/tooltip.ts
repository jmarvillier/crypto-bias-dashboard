/**
 * Infobulle partagée et accessible (ⓘ, étoiles, ⚡) : s'affiche au survol ET au focus clavier, reste dans la
 * fenêtre, se ferme avec Échap sans voler le focus. Texte uniquement (textContent).
 */
let tipEl: HTMLElement | null = null;
let seq = 0;
let current: HTMLElement | null = null;

const MARGIN = 12;
const GAP = 8;

function ensureTip(): HTMLElement {
  if (tipEl && tipEl.isConnected) return tipEl;
  const el = document.createElement('div');
  el.className = 'cb-tip';
  el.id = 'cb-tip-' + ++seq;
  el.setAttribute('role', 'tooltip');
  el.hidden = true;
  document.body.append(el);
  tipEl = el;
  return el;
}

/** Calcul pur de position (testable) : sous la cible, sinon au-dessus ; borné à la fenêtre. */
export function placeTip(
  target: { left: number; right: number; top: number; bottom: number },
  tip: { w: number; h: number },
  view: { w: number; h: number },
): { left: number; top: number } {
  const left = Math.min(Math.max(MARGIN, target.left), Math.max(MARGIN, view.w - tip.w - MARGIN));
  let top = target.bottom + GAP;
  if (top + tip.h > view.h - MARGIN && target.top - GAP - tip.h >= MARGIN) top = target.top - GAP - tip.h;
  top = Math.max(MARGIN, Math.min(top, Math.max(MARGIN, view.h - tip.h - MARGIN)));
  return { left, top };
}

export function hideTip(): void {
  if (!tipEl) return;
  tipEl.hidden = true;
  if (current) {
    current.removeAttribute('aria-describedby');
    current = null;
  }
}

function showTip(target: HTMLElement, text: string): void {
  if (!text) return hideTip();
  const tip = ensureTip();
  if (current && current !== target) current.removeAttribute('aria-describedby');
  tip.textContent = text;
  tip.hidden = false;
  target.setAttribute('aria-describedby', tip.id);
  current = target;
  const r = target.getBoundingClientRect();
  const view = { w: document.documentElement.clientWidth, h: document.documentElement.clientHeight };
  const pos = placeTip(r, { w: tip.offsetWidth, h: tip.offsetHeight }, view);
  tip.style.left = pos.left + 'px';
  tip.style.top = pos.top + 'px';
}

/** Attache l'infobulle à un élément (focusable de préférence). Renvoie la fonction de détachement. */
export function attachTip(target: HTMLElement, text: string | (() => string)): () => void {
  const get = () => (typeof text === 'function' ? text() : text);
  const show = () => showTip(target, get());
  const hide = () => {
    if (current === target) hideTip();
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') hide();
  };
  target.addEventListener('mouseenter', show);
  target.addEventListener('focus', show);
  target.addEventListener('mouseleave', hide);
  target.addEventListener('blur', hide);
  target.addEventListener('keydown', key);
  return () => {
    hide();
    target.removeEventListener('mouseenter', show);
    target.removeEventListener('focus', show);
    target.removeEventListener('mouseleave', hide);
    target.removeEventListener('blur', hide);
    target.removeEventListener('keydown', key);
  };
}

/** Réaffiche le texte si l'infobulle de `target` est ouverte (contenu dynamique). */
export function refreshTip(target: HTMLElement, text: string): void {
  if (current === target) showTip(target, text);
}
