/**
 * Gestionnaire unique des fenêtres flottantes (panneau d'alertes, liste des sources). SPEC_TECHNIQUE §3.3 bis.
 * Fermeture : clic extérieur, Échap (écouteur en CAPTURE, prioritaire sur le plein écran), nouveau clic sur le
 * déclencheur. aria-expanded sur le déclencheur ; focus rendu au déclencheur à la fermeture clavier.
 */
export interface PopoverOptions {
  trigger: HTMLElement;
  panel: HTMLElement;
  /** `click` : ouverture au clic. `hover` : survol ou focus clavier de `zone`. */
  mode: 'click' | 'hover';
  /** Zone de survol (mode hover) ; par défaut le déclencheur (le panneau doit alors y être contenu). */
  zone?: HTMLElement;
  onToggle?(open: boolean): void;
}

export interface PopoverHandle {
  open(): void;
  close(restoreFocus?: boolean): void;
  toggle(): void;
  isOpen(): boolean;
  destroy(): void;
}

interface Entry {
  o: PopoverOptions;
  open: boolean;
  handle: PopoverHandle;
  openedAt: number;
}

const registry = new Set<Entry>();
let seq = 0;
let listening = false;

function onDocClick(e: MouseEvent): void {
  const t = e.target as Node | null;
  for (const en of [...registry]) {
    if (!en.open) continue;
    if (t && (en.o.trigger.contains(t) || en.o.panel.contains(t) || en.o.zone?.contains(t))) continue;
    en.handle.close();
  }
}

function onKeyCapture(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return;
  const opened = [...registry].filter((en) => en.open);
  if (!opened.length) return;
  // Priorité aux fenêtres flottantes : le plein écran ne doit pas se fermer au même Échap. Un popover ouvert au
  // simple survol (sans focus dedans) se ferme sans consommer l'événement.
  const a = document.activeElement;
  const consume = opened.some(
    (en) => en.o.mode === 'click' || (a && (en.o.trigger.contains(a) || en.o.panel.contains(a))),
  );
  if (consume) {
    e.stopPropagation();
    e.preventDefault();
  }
  for (const en of opened) en.handle.close(consume);
}

function listen(on: boolean): void {
  if (on === listening) return;
  listening = on;
  if (on) {
    document.addEventListener('click', onDocClick);
    window.addEventListener('keydown', onKeyCapture, true);
  } else {
    document.removeEventListener('click', onDocClick);
    window.removeEventListener('keydown', onKeyCapture, true);
  }
}

export function hasOpenPopover(): boolean {
  for (const en of registry) if (en.open) return true;
  return false;
}

export function closeAllPopovers(restoreFocus = false): void {
  for (const en of [...registry]) if (en.open) en.handle.close(restoreFocus);
}

export function createPopover(o: PopoverOptions): PopoverHandle {
  const { trigger, panel } = o;
  if (!panel.id) panel.id = 'pop-' + ++seq;
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', panel.id);
  panel.hidden = true;

  const entry: Entry = { o, open: false, openedAt: 0, handle: null as unknown as PopoverHandle };
  const set = (open: boolean) => {
    if (entry.open === open) return;
    entry.open = open;
    panel.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    o.onToggle?.(open);
  };
  const handle: PopoverHandle = {
    open() {
      for (const other of registry) if (other !== entry && other.open) other.handle.close();
      set(true);
    },
    close(restoreFocus = false) {
      const wasOpen = entry.open;
      set(false);
      if (restoreFocus && wasOpen && document.activeElement !== trigger) {
        const a = document.activeElement;
        if (!a || a === document.body || panel.contains(a) || trigger.contains(a)) trigger.focus();
      }
    },
    toggle() {
      if (entry.open) handle.close();
      else handle.open();
    },
    isOpen: () => entry.open,
    destroy() {
      cleanups.forEach((f) => f());
      set(false);
      registry.delete(entry);
      if (!registry.size) listen(false);
    },
  };
  entry.handle = handle;

  const cleanups: (() => void)[] = [];
  const on = <K extends keyof HTMLElementEventMap>(
    el: HTMLElement,
    ev: K,
    fn: (e: HTMLElementEventMap[K]) => void,
  ) => {
    el.addEventListener(ev, fn as EventListener);
    cleanups.push(() => el.removeEventListener(ev, fn as EventListener));
  };

  if (o.mode === 'click') {
    on(trigger, 'click', () => handle.toggle());
    // Un clic dans le panneau ne le ferme pas (le clic global ignore le contenu).
  } else {
    const zone = o.zone ?? trigger;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const clear = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    };
    on(zone, 'mouseenter', () => {
      clear();
      handle.open();
    });
    on(zone, 'focusin', () => {
      clear();
      handle.open();
    });
    on(zone, 'mouseleave', () => {
      clear();
      timer = setTimeout(() => {
        if (!zone.contains(document.activeElement)) handle.close();
      }, 120);
    });
    on(zone, 'focusout', (e) => {
      const next = (e as FocusEvent).relatedTarget as Node | null;
      if (!next || !zone.contains(next)) handle.close();
    });
    cleanups.push(clear);
  }

  registry.add(entry);
  listen(true);
  return handle;
}
