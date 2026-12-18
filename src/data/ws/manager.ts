// Gestionnaire WebSocket : une connexion par bourse, canaux multiplexés,
// reconnexion backoff+jitter, heartbeat, watchdog de silence.

export type WsState = 'connecting' | 'live' | 'stale' | 'down';

/** Sous-ensemble de l'API WebSocket utilisé (injectable pour les tests). */
export interface WsLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}
export type WsFactory = (url: string) => WsLike;

export interface WsManagerOptions {
  url: string;
  /** Message de ping applicatif (null = rien à envoyer). */
  heartbeat?: () => string | null;
  /** Période du heartbeat en ms (défaut 20 s). */
  heartbeatMs?: number;
  /** Silence maximal avant état `stale` + reconnexion (défaut 30 s). */
  staleMs?: number;
  onState?: (s: WsState) => void;
  wsFactory?: WsFactory;
  /** Message d'abonnement envoyé à l'ouverture / au 1er abonné d'un canal. */
  subscribeMsg?: (channel: unknown) => string | null;
  unsubscribeMsg?: (channel: unknown) => string | null;
  /** Clé de multiplexage d'un canal (défaut JSON.stringify). */
  channelKey?: (channel: unknown) => string;
  /** Décode un message brut ; undefined = ignoré (pong, ack…). Défaut JSON.parse. */
  parse?: (raw: string) => unknown;
  /** Clé du canal visé par un message décodé ; null/absent = diffusé à tous. */
  route?: (data: unknown) => string | null;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  random?: () => number;
}

export interface WsManager {
  subscribe(channel: unknown, onMessage: (data: unknown) => void): () => void;
  state(): WsState;
  close(): void;
}

interface Sub {
  channel: unknown;
  handlers: Set<(d: unknown) => void>;
}

const OPEN = 1;

export function createWsManager(opts: WsManagerOptions): WsManager {
  const staleMs = opts.staleMs ?? 30_000;
  const heartbeatMs = opts.heartbeatMs ?? 20_000;
  const baseMs = opts.backoffBaseMs ?? 1000;
  const maxMs = opts.backoffMaxMs ?? 30_000;
  const rnd = opts.random ?? Math.random;
  const keyOf = opts.channelKey ?? ((c: unknown) => JSON.stringify(c));
  const parse =
    opts.parse ??
    ((raw: string): unknown => {
      try {
        return JSON.parse(raw);
      } catch {
        return undefined;
      }
    });
  const factory: WsFactory = opts.wsFactory ?? ((u) => new WebSocket(u) as unknown as WsLike);

  const subs = new Map<string, Sub>();
  let ws: WsLike | null = null;
  let st: WsState = 'down';
  let closed = false;
  let attempts = 0;
  let lastMsg = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let hbTimer: ReturnType<typeof setInterval> | undefined;
  let watchdog: ReturnType<typeof setInterval> | undefined;

  const setState = (s: WsState): void => {
    if (st === s) return;
    st = s;
    opts.onState?.(s);
  };

  const safeSend = (msg: string | null | undefined): void => {
    if (msg && ws && ws.readyState === OPEN) {
      try {
        ws.send(msg);
      } catch {
        /* la fermeture déclenchera la reconnexion */
      }
    }
  };

  const stopTimers = (): void => {
    clearInterval(hbTimer);
    clearInterval(watchdog);
    hbTimer = undefined;
    watchdog = undefined;
  };

  const detach = (): void => {
    stopTimers();
    if (ws) {
      const old = ws;
      ws = null;
      old.onopen = old.onmessage = old.onclose = old.onerror = null;
      try {
        old.close();
      } catch {
        /* ignoré */
      }
    }
  };

  const scheduleReconnect = (): void => {
    if (closed || reconnectTimer !== undefined) return;
    const exp = Math.min(maxMs, baseMs * 2 ** attempts);
    attempts++;
    const delay = exp / 2 + rnd() * (exp / 2);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined;
      connect();
    }, delay);
  };

  const onLost = (stale: boolean): void => {
    detach();
    if (closed) return;
    setState(stale ? 'stale' : 'down');
    scheduleReconnect();
  };

  function connect(): void {
    if (closed || ws) return;
    setState('connecting');
    let sock: WsLike;
    try {
      sock = factory(opts.url);
    } catch {
      setState('down');
      scheduleReconnect();
      return;
    }
    ws = sock;
    sock.onopen = () => {
      if (ws !== sock) return;

      lastMsg = Date.now();
      setState('live');
      for (const s of subs.values()) safeSend(opts.subscribeMsg?.(s.channel));
      hbTimer = setInterval(() => safeSend(opts.heartbeat?.()), heartbeatMs);
      watchdog = setInterval(
        () => {
          if (subs.size > 0 && Date.now() - lastMsg >= staleMs) onLost(true);
        },
        Math.max(10, Math.min(staleMs / 2, 5000)),
      );
    };
    sock.onmessage = (ev) => {
      if (ws !== sock) return;
      lastMsg = Date.now();
      attempts = 0;
      if (typeof ev.data !== 'string') return;
      const data = parse(ev.data);
      if (data === undefined) return;
      const key = opts.route?.(data) ?? null;
      const targets = key !== null ? [subs.get(key)] : [...subs.values()];
      for (const s of targets) {
        if (!s) continue;
        for (const h of [...s.handlers]) {
          try {
            h(data);
          } catch {
            /* un abonné défaillant ne doit pas casser les autres */
          }
        }
      }
    };
    sock.onerror = () => {
      /* onclose suit */
    };
    sock.onclose = () => {
      if (ws === sock) onLost(false);
    };
  }

  return {
    subscribe(channel, onMessage) {
      if (closed) return () => {};
      const key = keyOf(channel);
      let sub = subs.get(key);
      const isNew = !sub;
      if (!sub) {
        sub = { channel, handlers: new Set() };
        subs.set(key, sub);
      }
      sub.handlers.add(onMessage);
      if (isNew) safeSend(opts.subscribeMsg?.(channel));
      if (!ws && reconnectTimer === undefined) connect();
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        const cur = subs.get(key);
        if (!cur) return;
        cur.handlers.delete(onMessage);
        if (cur.handlers.size === 0) {
          subs.delete(key);
          safeSend(opts.unsubscribeMsg?.(channel));
        }
      };
    },
    state: () => st,
    close() {
      if (closed) return;
      closed = true;
      clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
      detach();
      subs.clear();
      setState('down');
    },
  };
}
