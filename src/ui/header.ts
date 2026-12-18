/**
 * En-tête sticky : sélecteurs actif / timeframe, pastille de biais du timeframe, prix et variation 24 h, badge SIMULÉ,
 * pastille Sources (liste au survol / focus) et alertes. Texte uniquement (textContent).
 */
import { ASSET_LIST } from '@/config/assets';
import type { Asset, BiasResult, TF } from '@/core/types';
import type { SourceStatus } from '@/store/types';
import { createAlertsPanel, type AlertsPanel, type AlertsView } from './alerts-panel';
import { fmtPct, fmtPrice, fmtSigned, fmtTime, TONE_GLYPH, toneOfNet } from './format';
import { createPopover, type PopoverHandle } from './popover';

export const TF_LIST: TF[] = ['15m', '1h', '4h', '1D', '1W'];

export interface HeaderView {
  asset: Asset;
  tf: TF;
  last: number | null;
  open24: number | null;
  bias: BiasResult | null;
  sources: SourceStatus[];
  alerts: AlertsView;
}

export interface HeaderOptions {
  sim: boolean;
  onAsset(a: Asset): void;
  onTf(tf: TF): void;
  onNotifyChange(on: boolean): void;
}

export interface Header {
  el: HTMLElement;
  alerts: AlertsPanel;
  sources: PopoverHandle;
  update(v: HeaderView): void;
  destroy(): void;
}

const STATE_LABEL = { live: 'en direct', degraded: 'dégradé', down: 'coupé' } as const;
const STATE_DOT = { live: 'live', degraded: 'y', down: 'r' } as const;

function select(id: string, label: string, values: readonly string[]): HTMLSelectElement {
  const s = document.createElement('select');
  s.id = id;
  s.setAttribute('aria-label', label);
  for (const v of values) {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = v;
    s.append(o);
  }
  return s;
}

function dot(cls: string): HTMLElement {
  const i = document.createElement('i');
  i.className = 'dot ' + cls;
  i.setAttribute('aria-hidden', 'true');
  return i;
}

export function createHeader(opts: HeaderOptions): Header {
  const el = document.createElement('header');
  el.className = 'app-header';

  const left = document.createElement('div');
  left.className = 'hleft';
  const selA = select('selA', 'Actif', ASSET_LIST);
  const selTF = select('selTF', 'Timeframe', TF_LIST);
  const bias = document.createElement('span');
  bias.className = 'hbias';
  bias.id = 'hBias';
  bias.setAttribute('role', 'status');
  const priceBox = document.createElement('div');
  const price = document.createElement('span');
  price.className = 'price';
  price.id = 'hPrice';
  price.textContent = '—';
  const chg = document.createElement('span');
  chg.className = 'chg';
  chg.id = 'hChg';
  priceBox.append(price, ' ', chg);
  left.append(selA, selTF, bias, priceBox);

  const right = document.createElement('div');
  right.className = 'hright';
  if (opts.sim) {
    const sim = document.createElement('span');
    sim.className = 'sim';
    sim.title = 'Toutes les données sont simulées';
    sim.textContent = 'SIMULÉ';
    right.append(sim);
  }
  const srcs = document.createElement('span');
  srcs.className = 'pill srcs';
  srcs.tabIndex = 0;
  srcs.setAttribute('role', 'group');
  const srcLabel = document.createElement('span');
  srcLabel.className = 'pl';
  srcLabel.textContent = 'Sources';
  const srcDots = document.createElement('span');
  srcDots.style.display = 'inline-flex';
  srcDots.style.gap = '4px';
  const srcList = document.createElement('span');
  srcList.className = 'pop sl';
  srcList.setAttribute('aria-label', 'Détail des sources de données');
  srcs.append(srcLabel, srcDots, srcList);
  const sources = createPopover({ trigger: srcs, panel: srcList, mode: 'hover' });

  const alerts = createAlertsPanel({ onNotifyChange: opts.onNotifyChange });
  right.append(srcs, alerts.el);
  el.append(left, right);

  selA.addEventListener('change', () => opts.onAsset(selA.value as Asset));
  selTF.addEventListener('change', () => opts.onTf(selTF.value as TF));

  function renderBias(b: BiasResult | null, tf: TF) {
    bias.replaceChildren();
    if (!b) {
      bias.className = 'hbias';
      bias.textContent = `Biais ${tf} · …`;
      bias.title = `Biais du timeframe ${tf} : calcul en cours`;
      return;
    }
    const tone = toneOfNet(b.net);
    bias.className = 'hbias';
    const small = document.createElement('small');
    small.textContent = `Biais ${b.tf}`;
    const v = document.createElement('b');
    v.className = 'tone-' + tone;
    v.textContent = `${TONE_GLYPH[tone]} ${b.verdict}`;
    const sc = document.createElement('i');
    sc.textContent = fmtSigned(b.net);
    const sep = () => {
      const s = document.createElement('span');
      s.className = 'sep';
      s.textContent = '·';
      return s;
    };
    bias.append(small, sep(), v, sep(), sc);
    bias.title = `Biais du timeframe ${b.tf} : ${b.verdict}, score ${fmtSigned(b.net)} / 100`;
  }

  function renderSources(list: SourceStatus[]) {
    srcDots.replaceChildren(...list.map((s) => dot(STATE_DOT[s.state])));
    const counts = { live: 0, degraded: 0, down: 0 };
    for (const s of list) counts[s.state]++;
    srcs.setAttribute(
      'aria-label',
      list.length
        ? `Sources de données : ${counts.live} en direct, ${counts.degraded} dégradée(s), ${counts.down} coupée(s)`
        : 'Sources de données : en attente',
    );
    srcList.replaceChildren(
      ...list.map((s) => {
        const row = document.createElement('span');
        row.className = 'srow';
        const meta: string[] = [STATE_LABEL[s.state]];
        if (s.latencyMs !== undefined) meta.push(`${Math.round(s.latencyMs)} ms`);
        if (s.updatedAt) meta.push(`maj ${fmtTime(s.updatedAt, true)}`);
        const m = document.createElement('span');
        m.className = 'smeta';
        m.textContent = '· ' + meta.join(' · ');
        row.append(dot(STATE_DOT[s.state]), s.venue, m);
        return row;
      }),
    );
    if (!list.length) srcList.textContent = 'En attente des sources…';
  }

  return {
    el,
    alerts,
    sources,
    update(v) {
      if (selA.value !== v.asset) selA.value = v.asset;
      if (selTF.value !== v.tf) selTF.value = v.tf;
      renderBias(v.bias, v.tf);
      if (v.last === null || !Number.isFinite(v.last)) {
        price.textContent = '—';
        chg.textContent = '';
        chg.className = 'chg';
      } else {
        price.textContent = fmtPrice(v.last);
        if (v.open24 && Number.isFinite(v.open24)) {
          const c = (v.last / v.open24 - 1) * 100;
          const tone = c > 0 ? 'up' : c < 0 ? 'dn' : 'neu';
          chg.className = 'chg ' + tone;
          chg.textContent = `${TONE_GLYPH[tone]} ${fmtPct(c, 2, true)}`;
          chg.title = 'Variation sur 24 h';
        } else {
          chg.className = 'chg';
          chg.textContent = '';
          chg.title = '';
        }
      }
      renderSources(v.sources);
      alerts.update(v.alerts);
    },
    destroy() {
      sources.destroy();
      alerts.destroy();
      el.remove();
    },
  };
}
