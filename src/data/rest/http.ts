// STUB (unité 4 « Infra réseau »).
export interface HttpOptions {
  signal?: AbortSignal;
  retries?: number;
  venue?: string;
  cacheMs?: number;
}
export async function getJson<T>(_url: string, _opts: HttpOptions = {}): Promise<T> {
  throw new Error('http.getJson: non implémenté');
}
