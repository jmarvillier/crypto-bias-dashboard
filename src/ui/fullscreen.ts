/**
 * Plein écran d'une carte : classe `fs` + voile, défilement de la page bloqué, redessin rAF à l'ouverture et à la
 * fermeture. Échap ferme d'abord les fenêtres flottantes (popover.ts, capture), puis le plein écran.
 */
import { closeAllPopovers, hasOpenPopover } from './popover';
import { hideTip } from './tooltip';

export interface FullscreenOptions {
  /** Appelé (rAF) après ouverture/fermeture : les cartes redessinent leurs canvases à la nouvelle taille. */
  onResize(): void;
}

export interface FullscreenController {
  toggle(card: HTMLElement): void;
  close(): void;
  current(): HTMLElement | null;
  destroy(): void;
}

const LABEL_OPEN = 'Plein écran (Échap pour réduire)';
const LABEL_CLOSE = 'Réduire (Échap)';

export function createFullscreen(opts: FullscreenOptions): FullscreenController {
  const overlay = document.createElement('div');
  overlay.className = 'fsov';
  document.body.append(overlay);
  let cur: HTMLElement | null = null;

  const btnOf = (card: HTMLElement) => card.querySelector<HTMLButtonElement>('.fsb');
  const redraw = () => requestAnimationFrame(() => opts.onResize());

  function setButton(card: HTMLElement, open: boolean) {
    const b = btnOf(card);
    if (!b) return;
    b.textContent = open ? '✕' : '⛶';
    b.title = open ? LABEL_CLOSE : LABEL_OPEN;
    b.setAttribute('aria-label', open ? 'Réduire la carte' : 'Plein écran');
    b.setAttribute('aria-pressed', String(open));
  }

  function close() {
    if (!cur) return;
    const card = cur;
    cur = null;
    card.classList.remove('fs');
    card.removeAttribute('aria-modal');
    card.removeAttribute('role');
    document.body.classList.remove('fsopen');
    setButton(card, false);
    hideTip();
    btnOf(card)?.focus();
    redraw();
  }

  function open(card: HTMLElement) {
    if (cur) close();
    closeAllPopovers();
    hideTip();
    cur = card;
    card.classList.add('fs');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    document.body.classList.add('fsopen');
    setButton(card, true);
    card.scrollTop = 0;
    btnOf(card)?.focus();
    redraw();
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !cur || e.defaultPrevented || hasOpenPopover()) return;
    close();
  };
  // Piège à focus : Tab reste dans la carte ouverte (aria-modal).
  const onTab = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || !cur) return;
    const f = [
      ...cur.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    ].filter((x) => !x.hasAttribute('disabled') && x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0]!;
    const last = f[f.length - 1]!;
    const a = document.activeElement;
    if (!cur.contains(a)) {
      e.preventDefault();
      first.focus();
    } else if (e.shiftKey && a === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && a === last) {
      e.preventDefault();
      first.focus();
    }
  };
  overlay.addEventListener('click', close);
  window.addEventListener('keydown', onKey);
  window.addEventListener('keydown', onTab);

  return {
    toggle(card) {
      if (cur === card) close();
      else open(card);
    },
    close,
    current: () => cur,
    destroy() {
      if (cur) {
        cur.classList.remove('fs');
        cur = null;
        document.body.classList.remove('fsopen');
      }
      overlay.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keydown', onTab);
      overlay.remove();
    },
  };
}
