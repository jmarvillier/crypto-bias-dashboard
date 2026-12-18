/** Bouton « ⚡ Alertes » (aria-expanded, compteur), case « 🔔 notifications » et panneau (en cours + journal). */
import type { AlertEvent, CardId, TF } from '@/core/types';
import { CARD_NAMES, fmtTime } from './format';
import { createPopover, type PopoverHandle } from './popover';

export interface ActiveAlert {
  card: CardId;
  text: string;
  tf: TF;
}

export interface AlertsView {
  active: ActiveAlert[];
  log: AlertEvent[];
  notify: boolean;
}

export interface AlertsPanel {
  el: HTMLElement;
  button: HTMLButtonElement;
  checkbox: HTMLInputElement;
  popover: PopoverHandle;
  update(v: AlertsView): void;
  destroy(): void;
}

export function createAlertsPanel(opts: { onNotifyChange(on: boolean): void }): AlertsPanel {
  const el = document.createElement('div');
  el.className = 'alctl';

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chip';
  button.id = 'alBtn';
  button.setAttribute('aria-haspopup', 'dialog');

  const label = document.createElement('label');
  label.className = 'chip';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.id = 'alNotif';
  label.append(checkbox, ' 🔔 notifications');

  const panel = document.createElement('div');
  panel.className = 'pop alpanel';
  panel.id = 'alPanel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Alertes');

  el.append(button, label, panel);
  const popover = createPopover({ trigger: button, panel, mode: 'click' });
  const onChange = () => opts.onNotifyChange(checkbox.checked);
  checkbox.addEventListener('change', onChange);

  function row(): HTMLDivElement {
    return document.createElement('div');
  }

  return {
    el,
    button,
    checkbox,
    popover,
    update(v) {
      const n = v.active.length;
      button.replaceChildren('⚡ Alertes');
      if (n) {
        const b = document.createElement('b');
        b.className = 'live-dot';
        b.textContent = `(${n} active${n > 1 ? 's' : ''})`;
        button.append(' ', b);
      }
      if (v.log.length) button.append(` · ${v.log.length} au journal`);
      checkbox.checked = v.notify;

      const rows: HTMLElement[] = [];
      for (const a of v.active) {
        const r = row();
        const b = document.createElement('b');
        b.className = 'live-dot';
        b.textContent = '● en cours';
        r.append(b, ` · ${a.tf} · ${CARD_NAMES[a.card]} : ${a.text}`);
        rows.push(r);
      }
      for (const e of v.log) {
        const r = row();
        const t = document.createElement('span');
        t.className = 'neu';
        t.textContent = fmtTime(e.t, true);
        r.append(t, ` · ${e.asset} ${e.tf} · ${CARD_NAMES[e.card]} : ${e.text}`);
        rows.push(r);
      }
      if (!rows.length) {
        const r = row();
        r.className = 'neu';
        r.textContent = 'Aucune alerte.';
        rows.push(r);
      }
      panel.replaceChildren(...rows);
    },
    destroy() {
      checkbox.removeEventListener('change', onChange);
      popover.destroy();
      el.remove();
    },
  };
}
