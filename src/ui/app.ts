/**
 * Shell UI : orchestre hub → scoring → store → cartes.
 * - chargement annulable (changement d'actif / timeframe), abonnement temps réel du hub ;
 * - scoring throttlé (continue onglet masqué : les alertes restent actives), rendu batché par rAF et suspendu masqué ;
 * - cartes visibles seulement (IntersectionObserver) ; persistance + hash ; alertes + notifications navigateur.
 */
import { ASSET_LIST } from '@/config/assets';
import { createAlertTracker, createSmoother, scoreAll, type ScoreOutput } from '@/core/scoring';
import type { AlertEvent, Asset, CardId, TF } from '@/core/types';
import type { Hub } from '@/data/types';
import { loadPersisted, savePersisted } from '@/store/persist';
import { formatHash, parseHash } from '@/store/route';
import type { AppState, Config, Snapshot, Store } from '@/store/types';
import { CARD_NAMES } from './format';
import { createBiasBar } from './biasbar';
import { cardStatus, createCardFrame, type CardFrame } from './card-frame';
import type { Card } from './cards/card';
import { createFullscreen } from './fullscreen';
import { createHeader, TF_LIST } from './header';
import { createReading } from './reading';
import { closeAllPopovers } from './popover';

export interface AppDeps {
  hub: Hub;
  store: Store;
  cards: Card[];
  /** Données simulées : affiche le badge « SIMULÉ ». */
  sim?: boolean;
}

/** Intervalle minimal entre deux calculs de scoring (le hub peut pousser plus vite). */
export const SCORE_INTERVAL_MS = 1000;
const PERSIST_VERSION = 1;

const SOURCES_TABLE: [string, string, string][] = [
  ['Bougies, volume', 'OKX / Binance / Bybit (REST + WebSocket)', 'live'],
  ['Vegas, MACD, OBV, pivots, WaveTrend, basis', 'Calculés dans le navigateur', 'local'],
  ['Funding, OI, ratio L/S', 'REST publics des exchanges (historique inclus)', '1 min'],
  ['Liquidations', "WebSocket (historique limité à l'ouverture de la page)", 'live'],
  ['Carnet / heatmap', "WebSocket (heatmap construite depuis l'ouverture de la page)", 'live'],
  ['Flux ETF', 'Farside — fichier JSON mis à jour par collecte planifiée', 'J-1'],
];

function buildFooter(): HTMLElement {
  const f = document.createElement('footer');
  f.className = 'app-footer';
  const t = document.createElement('b');
  t.style.color = 'var(--tx)';
  t.textContent = 'Sources de données par bloc';
  const wrap = document.createElement('div');
  wrap.className = 'table-wrap';
  const table = document.createElement('table');
  const head = table.createTHead().insertRow();
  for (const h of ['Bloc', 'Source', 'Mode']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = h;
    head.append(th);
  }
  const tb = table.createTBody();
  for (const row of SOURCES_TABLE) {
    const tr = tb.insertRow();
    for (const c of row) tr.insertCell().textContent = c;
  }
  wrap.append(table);
  const p = document.createElement('p');
  p.className = 'disclaimer';
  p.textContent =
    "Ce tableau de bord est un résumé mécanique de règles appliquées à des données de marché : ce n'est pas un conseil financier ni une recommandation d'investissement.";
  f.append(t, wrap, p);
  return f;
}

const isAsset = (a: unknown): a is Asset => ASSET_LIST.includes(a as Asset);
const isTf = (t: unknown): t is TF => TF_LIST.includes(t as TF);

export function mountApp(root: HTMLElement, deps: AppDeps): { destroy(): void } {
  const { hub, store, cards } = deps;
  const tracker = createAlertTracker();
  const smoother = createSmoother();

  // ── DOM ────────────────────────────────────────────────────────────────────────────────────────
  root.textContent = '';
  const skip = document.createElement('a');
  skip.className = 'skip-link';
  skip.href = '#grid';
  skip.textContent = 'Aller aux cartes';

  const fs = createFullscreen({ onResize: () => frames.forEach((f) => f.card.resize()) });
  const header = createHeader({
    sim: !!deps.sim,
    onAsset: (a) => loadView(a, store.get().tf),
    onTf: (tf) => loadView(store.get().asset, tf),
    onNotifyChange,
  });
  const offline = document.createElement('div');
  offline.className = 'banner';
  offline.setAttribute('role', 'status');
  offline.hidden = true;
  offline.textContent = 'Hors ligne : reprise automatique au retour de la connexion.';
  const errBox = document.createElement('div');
  errBox.className = 'banner err';
  errBox.setAttribute('role', 'alert');
  errBox.hidden = true;
  const errMsg = document.createElement('span');
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'chip';
  retry.textContent = 'Réessayer';
  errBox.append(errMsg, retry);

  const main = document.createElement('main');
  const biasWrap = document.createElement('section');
  biasWrap.className = 'bias';
  biasWrap.setAttribute('aria-label', 'Biais du timeframe');
  const biasbar = createBiasBar();
  biasWrap.append(biasbar.el);
  const reading = createReading();
  const grid = document.createElement('div');
  grid.className = 'grid';
  grid.id = 'grid';
  const frames: CardFrame[] = cards.map((c) => createCardFrame(c, (el) => fs.toggle(el)));
  grid.append(...frames.map((f) => f.el));
  main.append(biasWrap, reading.el, grid);
  root.append(skip, header.el, offline, errBox, main, buildFooter());

  // ── État initial : hash > persistance > défauts ───────────────────────────────────────────────
  const persisted = loadPersisted();
  const hashed = parseHash(location.hash);
  const cur0 = store.get();
  const asset0 =
    hashed && isAsset(hashed.asset)
      ? hashed.asset
      : isAsset(persisted?.asset)
        ? persisted!.asset
        : cur0.asset;
  const tf0 = hashed && isTf(hashed.tf) ? hashed.tf : isTf(persisted?.tf) ? persisted!.tf : cur0.tf;
  const canNotify = typeof Notification !== 'undefined' && Notification.permission === 'granted';
  store.set({
    asset: asset0,
    tf: tf0,
    cfg: persisted?.cfg ?? cur0.cfg,
    notify: !!persisted?.notify && canNotify,
  });

  // ── Chargement / scoring ───────────────────────────────────────────────────────────────────────
  let abort: AbortController | null = null;
  let loadSeq = 0;
  let latest: Snapshot | null = null;
  let lastOut: ScoreOutput | null = null;
  let needReset = true;
  let scoreTimer: ReturnType<typeof setTimeout> | undefined;
  let lastScoreAt = 0;
  let destroyed = false;
  /** Le chargement initial de la vue courante est terminé (les ticks du hub ne sont pris en compte qu'après). */
  let loaded = false;

  function loadView(asset: Asset, tf: TF, soft = false): void {
    abort?.abort();
    const ac = new AbortController();
    abort = ac;
    const seq = ++loadSeq;
    clearTimeout(scoreTimer);
    scoreTimer = undefined;
    loaded = soft;
    errBox.hidden = true;
    // Rechargement « doux » (reconnexion) : on garde l'affichage et l'état des alertes.
    if (!soft) {
      latest = null;
      lastOut = null;
      needReset = true;
      smoother.reset();
      store.set({ asset, tf, snapshot: null, scores: {}, alerts: {}, bias: null });
      syncHash(asset, tf);
      markAllDirty();
      requestRender();
    }
    hub.load(asset, tf, ac.signal).then(
      (snap) => {
        if (destroyed || ac.signal.aborted || seq !== loadSeq) return;
        loaded = true;
        if (!latest || snap.now >= latest.now) latest = snap;
        runScore();
      },
      (err: unknown) => {
        if (destroyed || ac.signal.aborted || seq !== loadSeq) return;
        errMsg.textContent = `Chargement impossible : ${err instanceof Error ? err.message : String(err)}`;
        errBox.hidden = false;
        if (!store.get().snapshot) frames.forEach((f) => f.setState('down'));
      },
    );
  }

  function runScore(): void {
    scoreTimer = undefined;
    if (!latest || destroyed) return;
    const st = store.get();
    let out: ScoreOutput;
    try {
      out = smoother.apply(scoreAll(latest, st.tf, st.cfg), st.tf, Date.now());
    } catch (e) {
      console.error('scoring', e);
      return;
    }
    lastScoreAt = Date.now();
    errBox.hidden = true;
    let events: AlertEvent[] = [];
    if (needReset) {
      tracker.reset(st.asset, st.tf, out);
      needReset = false;
    } else {
      events = tracker.update(st.asset, st.tf, out, latest.now);
    }
    lastOut = out;
    store.set({
      snapshot: latest,
      scores: out.scores,
      alerts: out.alerts,
      bias: out.bias,
      alertLog: tracker.log(),
    });
    for (const e of events) notifyBrowser(e);
    markAllDirty();
    requestRender();
  }

  function scheduleScore(): void {
    if (scoreTimer !== undefined || destroyed) return;
    const wait = Math.max(0, SCORE_INTERVAL_MS - (Date.now() - lastScoreAt));
    scoreTimer = setTimeout(runScore, wait);
  }

  const unsub = hub.subscribe((s) => {
    const st = store.get();
    if (!loaded || s.asset !== st.asset || s.tf !== st.tf) return;
    latest = s;
    scheduleScore();
  });

  function patchConfig(patch: (cfg: Config) => void): void {
    const next = structuredClone(store.get().cfg);
    patch(next);
    store.set({ cfg: next });
    if (latest) {
      clearTimeout(scoreTimer);
      scoreTimer = undefined;
      runScore();
    }
  }

  // ── Notifications navigateur ─────────────────────────────────────────────────────────────────
  function notifyBrowser(e: AlertEvent): void {
    if (!store.get().notify || typeof Notification === 'undefined' || Notification.permission !== 'granted')
      return;
    try {
      new Notification(`${e.asset} · ${e.tf} · ${CARD_NAMES[e.card]}`, { body: e.text });
    } catch {
      /* notification indisponible : sans gravité */
    }
  }

  function onNotifyChange(on: boolean): void {
    if (!on || typeof Notification === 'undefined') {
      store.set({ notify: false });
      markHeaderDirty();
      return;
    }
    store.set({ notify: true });
    if (Notification.permission === 'default') {
      void Notification.requestPermission().then((p) => {
        if (p !== 'granted') store.set({ notify: false });
        markHeaderDirty();
      });
    } else if (Notification.permission === 'denied') {
      store.set({ notify: false });
    }
    markHeaderDirty();
  }

  // ── Rendu (rAF, suspendu onglet masqué) ───────────────────────────────────────────────────────
  const dirtyCards = new Set<CardId>();
  const visible = new Set<CardId>();
  let headerDirty = true;
  let rafId = 0;

  function markAllDirty(): void {
    headerDirty = true;
    frames.forEach((f) => dirtyCards.add(f.id));
  }
  function markHeaderDirty(): void {
    headerDirty = true;
    requestRender();
  }
  function requestRender(): void {
    if (destroyed || rafId || document.hidden) return;
    rafId = requestAnimationFrame(flush);
  }

  function flush(): void {
    rafId = 0;
    if (destroyed || document.hidden) return;
    const st = store.get();
    const snap = st.snapshot;
    if (headerDirty) {
      headerDirty = false;
      const active = (Object.keys(CARD_NAMES) as CardId[])
        .filter((id) => st.alerts[id])
        .map((id) => ({ card: id, tf: st.tf, text: lastOut?.alertTexts[id] ?? 'Alerte' }));
      header.update({
        asset: st.asset,
        tf: st.tf,
        last: snap ? snap.last : null,
        open24: snap ? snap.open24 : null,
        bias: st.bias,
        sources: snap?.sources ?? [],
        alerts: { active, log: st.alertLog, notify: st.notify },
      });
      biasbar.update({ tf: st.tf, bias: st.bias, scores: st.scores });
      reading.update(lastOut ? lastOut.reading : null);
    }
    const fsCard = fs.current();
    for (const f of frames) {
      if (!dirtyCards.has(f.id)) continue;
      if (!visible.has(f.id) && f.el !== fsCard) continue;
      dirtyCards.delete(f.id);
      renderCard(f, st, snap);
    }
  }

  function renderCard(f: CardFrame, st: AppState, snap: Snapshot | null): void {
    if (!snap) {
      f.setState(errBox.hidden ? 'loading' : 'down');
      f.setScore(null);
      f.setAlert(false);
      return;
    }
    const status = cardStatus(f.id, snap.sources);
    if (status.state === 'down') {
      f.setState('down', status.since);
      f.setScore(null, 'Source indisponible : carte exclue de la note.');
      f.setAlert(false);
      f.setFresh(false);
      return;
    }
    f.setState('ready');
    f.setFresh(status.state === 'degraded');
    const result = st.scores[f.id] ?? null;
    const alert = !!st.alerts[f.id];
    f.setScore(result);
    f.setAlert(alert, lastOut?.alertTexts[f.id]);
    try {
      f.card.update({ snapshot: snap, cfg: st.cfg, asset: st.asset, tf: st.tf, result, alert, patchConfig });
    } catch (e) {
      console.error(`carte ${f.id}`, e);
    }
  }

  const io =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (entries) => {
            let need = false;
            for (const e of entries) {
              const id = (e.target as HTMLElement).dataset.card as CardId;
              if (e.isIntersecting) {
                visible.add(id);
                if (dirtyCards.has(id)) need = true;
              } else visible.delete(id);
            }
            if (need) requestRender();
          },
          { rootMargin: '200px' },
        )
      : null;
  if (io) frames.forEach((f) => io.observe(f.el));
  else frames.forEach((f) => visible.add(f.id)); // pas d'IntersectionObserver : tout est visible

  // ── Persistance, hash, connectivité, visibilité, redimensionnement ───────────────────────────
  let saved: { asset: Asset; tf: TF; cfg: Config; notify: boolean } | null = null;
  const unsubStore = store.subscribe((s) => {
    if (
      saved &&
      saved.asset === s.asset &&
      saved.tf === s.tf &&
      saved.cfg === s.cfg &&
      saved.notify === s.notify
    )
      return;
    saved = { asset: s.asset, tf: s.tf, cfg: s.cfg, notify: s.notify };
    savePersisted({ v: PERSIST_VERSION, asset: s.asset, tf: s.tf, notify: s.notify, cfg: s.cfg });
  });

  function syncHash(asset: Asset, tf: TF): void {
    const h = formatHash(asset, tf);
    if (location.hash !== h) history.replaceState(null, '', h);
  }
  const onHash = () => {
    const h = parseHash(location.hash);
    const st = store.get();
    if (h && isAsset(h.asset) && isTf(h.tf) && (h.asset !== st.asset || h.tf !== st.tf))
      loadView(h.asset, h.tf);
  };
  const onOnline = () => {
    store.set({ online: true });
    offline.hidden = true;
    loadView(store.get().asset, store.get().tf, true);
  };
  const onOffline = () => {
    store.set({ online: false });
    offline.hidden = false;
  };
  const onVisibility = () => {
    if (!document.hidden) {
      headerDirty = true;
      markAllDirty();
      requestRender();
    }
  };
  let rz: ReturnType<typeof setTimeout> | undefined;
  const onResize = () => {
    clearTimeout(rz);
    rz = setTimeout(() => frames.forEach((f) => f.card.resize()), 100);
  };
  const onRetry = () => loadView(store.get().asset, store.get().tf);
  window.addEventListener('hashchange', onHash);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVisibility);
  retry.addEventListener('click', onRetry);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) onOffline();

  // Premier chargement
  const first = store.get();
  loadView(first.asset, first.tf);

  return {
    destroy() {
      destroyed = true;
      abort?.abort();
      clearTimeout(scoreTimer);
      clearTimeout(rz);
      if (rafId) cancelAnimationFrame(rafId);
      unsub();
      unsubStore();
      io?.disconnect();
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      retry.removeEventListener('click', onRetry);
      closeAllPopovers();
      fs.destroy();
      header.destroy();
      frames.forEach((f) => f.destroy());
      hub.dispose();
      root.textContent = '';
    },
  };
}
