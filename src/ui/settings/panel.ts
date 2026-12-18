/**
 * Panneau « Paramètres · Tunnels Vegas & Pivots » (repliable, FERMÉ par défaut) :
 * boutons rapides (avec ▲ ▼ ◆), commutateurs globaux, réglages par tunnel, jeux de pivots, niveaux, options, échelle.
 * Aucune donnée distante n'est injectée : tout est construit via l'API DOM (textContent), jamais innerHTML.
 */
import type { PivotLevel, PivotPeriod, TunnelTF } from '@/core/types';
import type { Config } from '@/store/types';

export const TUNNEL_TFS: readonly TunnelTF[] = [
  '1m',
  '3m',
  '5m',
  '15m',
  '30m',
  '1h',
  '2h',
  '4h',
  '12h',
  '1D',
  '3D',
];
export const PIVOT_PERIODS: readonly PivotPeriod[] = ['D', 'W', 'M', 'Y'];
export const PIVOT_LEVELS: readonly PivotLevel[] = [
  'P',
  'R1',
  'S1',
  'R2',
  'S2',
  'R3',
  'S3',
  'R4',
  'S4',
  'R5',
  'S5',
];
const PIVOT_NAMES: Record<PivotPeriod, string> = {
  D: 'Daily Pivot Point',
  W: 'Weekly Pivot Point',
  M: 'Monthly Pivot Point',
  Y: 'Yearly Pivot Point',
};

export type PatchFn = (patch: (cfg: Config) => void) => void;
export interface SettingsPanel {
  root: HTMLElement;
  /** Resynchronise l'état des contrôles avec la config et les flèches ▲▼◆ (une par tunnel, '' = aucune). */
  sync(cfg: Config, arrows: readonly string[], notReady: readonly boolean[]): void;
  /** Ouverture / fermeture (fermé par défaut). */
  setOpen(open: boolean): void;
  isOpen(): boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function clampInt(v: number, lo: number, hi: number): number {
  const r = Math.round(Number.isFinite(v) ? v : lo);
  return Math.min(hi, Math.max(lo, r));
}

export function createSettingsPanel(patchConfig: PatchFn): SettingsPanel {
  const root = el('div', 'pc-ctl');
  const head = el('button', 'pc-head');
  head.type = 'button';
  const car = el('span', 'pc-car', '▸');
  head.append(car, document.createTextNode(' Paramètres · Tunnels Vegas & Pivots'));
  head.setAttribute('aria-expanded', 'false');
  const bodyEl = el('div', 'pc-cfgbody');
  bodyEl.hidden = true;
  root.append(head, bodyEl);

  const syncers: ((cfg: Config) => void)[] = [];
  let open = false;
  const setOpen = (o: boolean) => {
    open = o;
    bodyEl.hidden = !o;
    head.setAttribute('aria-expanded', String(o));
    car.textContent = o ? '▾' : '▸';
  };
  head.addEventListener('click', () => setOpen(!open));

  /* ----- widgets liés à la config ----- */
  const checkbox = (label: string, get: (c: Config) => boolean, set: (c: Config, v: boolean) => void) => {
    const l = el('label');
    const i = el('input');
    i.type = 'checkbox';
    i.addEventListener('change', () => {
      const v = i.checked;
      patchConfig((c) => set(c, v));
    });
    l.append(i, document.createTextNode(' ' + label));
    syncers.push((c) => {
      const v = get(c);
      if (i.checked !== v) i.checked = v;
    });
    return l;
  };
  const select = <T extends string>(
    opts: readonly { v: T; l: string }[],
    get: (c: Config) => T,
    set: (c: Config, v: T) => void,
  ) => {
    const s = el('select');
    for (const o of opts) {
      const op = el('option', undefined, o.l);
      op.value = o.v;
      s.append(op);
    }
    s.addEventListener('change', () => {
      const v = s.value as T;
      patchConfig((c) => set(c, v));
    });
    syncers.push((c) => {
      const v = get(c);
      if (s.value !== v) s.value = v;
    });
    return s;
  };
  const color = (get: (c: Config) => string, set: (c: Config, v: string) => void) => {
    const i = el('input');
    i.type = 'color';
    i.addEventListener('input', () => {
      const v = i.value.toUpperCase();
      patchConfig((c) => set(c, v));
    });
    syncers.push((c) => {
      const v = get(c).toLowerCase();
      if (i.value !== v) i.value = v;
    });
    return i;
  };
  const range = (max: number, get: (c: Config) => number, set: (c: Config, v: number) => void) => {
    const i = el('input');
    i.type = 'range';
    i.min = '0';
    i.max = String(max);
    i.addEventListener('input', () => {
      const v = Number(i.value) / 100;
      patchConfig((c) => set(c, v));
    });
    syncers.push((c) => {
      const v = String(Math.round(get(c) * 100));
      if (i.value !== v) i.value = v;
    });
    return i;
  };
  const number = (get: (c: Config) => number, set: (c: Config, v: number) => void) => {
    const i = el('input');
    i.type = 'number';
    i.min = '1';
    i.max = '5';
    i.addEventListener('change', () => {
      const v = clampInt(Number(i.value), 1, 5);
      i.value = String(v);
      patchConfig((c) => set(c, v));
    });
    syncers.push((c) => {
      const v = String(get(c));
      if (i.value !== v && document.activeElement !== i) i.value = v;
    });
    return i;
  };
  const row = (...kids: (Node | string)[]) => {
    const r = el('div', 'pc-rw');
    r.append(...kids.map((k) => (typeof k === 'string' ? document.createTextNode(k) : k)));
    return r;
  };

  /* ----- boutons rapides ----- */
  const chips = el('div', 'pc-chips');
  const tunBtns: { b: HTMLButtonElement; ar: HTMLSpanElement; sw: HTMLElement; lab: HTMLElement }[] = [];
  chips.append(el('span', undefined, 'Tunnels'));
  const tunGroup = el('span', 'pc-tgs');
  for (let i = 0; i < 6; i++) {
    const b = el('button', 'pc-tg');
    b.type = 'button';
    const sw = el('i');
    const lab = el('span');
    const ar = el('span', 'pc-ar');
    b.append(sw, lab, ar);
    b.addEventListener('click', () =>
      patchConfig((c) => {
        const t = c.tun[i];
        if (t) t.on = !t.on;
      }),
    );
    tunGroup.append(b);
    tunBtns.push({ b, ar, sw, lab });
  }
  chips.append(tunGroup, el('span', undefined, 'Pivots'));
  const pivGroup = el('span', 'pc-tgs');
  const pivBtns = PIVOT_PERIODS.map((p) => {
    const b = el('button', 'pc-tg');
    b.type = 'button';
    b.title = PIVOT_NAMES[p];
    const sw = el('i');
    b.append(sw, el('span', undefined, p));
    b.addEventListener('click', () =>
      patchConfig((c) => {
        c.piv[p].on = !c.piv[p].on;
      }),
    );
    pivGroup.append(b);
    return { p, b, sw };
  });
  chips.append(pivGroup);
  bodyEl.append(chips);

  /* ----- panneau détaillé ----- */
  const panel = el('div', 'pc-cfgp');
  bodyEl.append(panel);
  const append = (n: Node) => panel.append(n);
  const sectionP = (title: string) => append(el('h4', undefined, title));

  sectionP('Affichage global');
  append(
    row(
      checkbox(
        'Vegas Tunnels',
        (c) => c.tunOn,
        (c, v) => (c.tunOn = v),
      ),
      checkbox(
        'Pivot Points',
        (c) => c.pivOn,
        (c, v) => (c.pivOn = v),
      ),
    ),
  );

  sectionP('Vegas Tunnels (3 courbes basse / médiane / haute + fond)');
  for (let i = 0; i < 6; i++) {
    append(
      row(
        checkbox(
          `Tunnel ${i + 1}`,
          (c) => c.tun[i]?.on ?? false,
          (c, v) => {
            const t = c.tun[i];
            if (t) t.on = v;
          },
        ),
        select(
          TUNNEL_TFS.map((v) => ({ v, l: v })),
          (c) => c.tun[i]?.tf ?? '1h',
          (c, v) => {
            const t = c.tun[i];
            if (t) t.tf = v;
          },
        ),
        color(
          (c) => c.tun[i]?.c ?? '#ffffff',
          (c, v) => {
            const t = c.tun[i];
            if (t) t.c = v;
          },
        ),
        el('span', undefined, 'fond'),
        range(
          60,
          (c) => c.tun[i]?.op ?? 0,
          (c, v) => {
            const t = c.tun[i];
            if (t) t.op = v;
          },
        ),
      ),
    );
  }

  sectionP('Pivot Point Timeframe');
  for (const p of PIVOT_PERIODS) {
    append(
      row(
        checkbox(
          PIVOT_NAMES[p],
          (c) => c.piv[p].on,
          (c, v) => (c.piv[p].on = v),
        ),
        color(
          (c) => c.piv[p].c,
          (c, v) => (c.piv[p].c = v),
        ),
        el('span', undefined, 'opacité'),
        range(
          100,
          (c) => c.piv[p].a,
          (c, v) => (c.piv[p].a = v),
        ),
      ),
    );
  }

  sectionP('Pivot Point levels');
  const lv = el('div', 'pc-rw');
  for (const k of PIVOT_LEVELS)
    lv.append(
      checkbox(
        k,
        (c) => c.lv[k],
        (c, v) => (c.lv[k] = v),
      ),
    );
  append(lv);

  sectionP('Pivot Point Options');
  const posL = el('label');
  posL.append(
    document.createTextNode('Label Position '),
    select(
      [
        { v: 'right' as const, l: 'Right' },
        { v: 'left' as const, l: 'Left' },
      ],
      (c) => c.pos,
      (c, v) => (c.pos = v),
    ),
  );
  const widL = el('label');
  widL.append(
    document.createTextNode('Pivot Point Width '),
    number(
      (c) => c.width,
      (c, v) => (c.width = v),
    ),
  );
  const maxL = el('label');
  maxL.append(
    document.createTextNode('Max Pivot Points per Timeframe '),
    number(
      (c) => c.max,
      (c, v) => (c.max = v),
    ),
  );
  append(
    row(
      checkbox(
        'Show Label Names',
        (c) => c.names,
        (c, v) => (c.names = v),
      ),
      checkbox(
        'Show Label Prices',
        (c) => c.prices,
        (c, v) => (c.prices = v),
      ),
      posL,
      widL,
      maxL,
    ),
  );

  sectionP('Échelle');
  append(
    row(
      checkbox(
        'Échelle automatique incluant tunnels et pivots (sinon : prix seul, les niveaux hors écran sont listés avec ▲ ▼)',
        (c) => c.autoscale,
        (c, v) => (c.autoscale = v),
      ),
    ),
  );

  return {
    root,
    setOpen,
    isOpen: () => open,
    sync(cfg, arrows, notReady) {
      for (const f of syncers) f(cfg);
      tunBtns.forEach((t, i) => {
        const c = cfg.tun[i];
        if (!c) return;
        t.b.classList.toggle('on', c.on);
        t.b.setAttribute('aria-pressed', String(c.on));
        t.b.style.setProperty('--c', c.c);
        t.lab.textContent = c.tf;
        t.b.title = notReady[i]
          ? `Tunnel ${i + 1} · ${c.tf} · historique insuffisant`
          : `Tunnel ${i + 1} · ${c.tf}`;
        const a = notReady[i] ? '⏳' : (arrows[i] ?? '');
        t.ar.textContent = a ? ' ' + a : '';
        t.ar.style.color = a === '▲' ? '#26a69a' : a === '▼' ? '#ef5350' : '#e8edf5';
      });
      for (const p of pivBtns) {
        const c = cfg.piv[p.p];
        p.b.classList.toggle('on', c.on);
        p.b.setAttribute('aria-pressed', String(c.on));
        p.b.style.setProperty('--c', c.c);
      }
    },
  };
}
