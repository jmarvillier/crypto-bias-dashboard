// STUB (unité 4).
export type WsState = 'connecting' | 'live' | 'stale' | 'down';
export interface WsManagerOptions {
  url: string;
  heartbeat?: () => string | null;
  staleMs?: number;
  onState?: (s: WsState) => void;
}
export interface WsManager {
  subscribe(channel: unknown, onMessage: (data: unknown) => void): () => void;
  state(): WsState;
  close(): void;
}
export function createWsManager(_opts: WsManagerOptions): WsManager {
  throw new Error('ws.createWsManager: non implémenté');
}
