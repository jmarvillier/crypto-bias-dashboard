/** Formatage (nombres, heures), étoiles et couleurs de note. Pur, sans état ; texte uniquement (jamais d'innerHTML). */
import type { CardId } from '@/core/types';

export const CARD_NAMES: Record<CardId, string> = {
  price: 'Prix',
  book: 'Carnet',
  funding: 'Funding',
  oi: 'OI vs prix',
  ls: 'Ratio L/S',
  liq: 'Liquidations',
  basis: 'Basis',
  etf: 'Flux ETF',
};

export const FAMILY_NAMES = { trend: 'Tendance', pos: 'Positionnement', flow: 'Flux & liquidité' } as const;

export type Tone = 'up' | 'dn' | 'neu';

const MINUS = '\u2212';
const FR = 'fr-FR';

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/** « +26 », « −3 », « 0 » (vrai signe moins). */
export function fmtSigned(n: number, digits = 0): string {
  const r = Number(Math.abs(n).toFixed(digits));
  if (r === 0) return (0).toFixed(digits);
  return (n > 0 ? '+' : MINUS) + r.toFixed(digits);
}

export function fmtPrice(n: number): string {
  if (!Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  const d = a >= 1000 ? 1 : a >= 1 ? 2 : 4;
  return n.toLocaleString(FR, { minimumFractionDigits: d, maximumFractionDigits: d });
}

/** `signed` : préfixe + / −. */
export function fmtPct(n: number, digits = 2, signed = false): string {
  if (!Number.isFinite(n)) return '—';
  const r = Number(Math.abs(n).toFixed(digits));
  const body = signed ? fmtSigned(n, digits) : (n < 0 && r !== 0 ? MINUS : '') + r.toFixed(digits);
  return body.replace('.', ',') + '\u00a0%';
}

export function fmtMoney(usd: number): string {
  if (!Number.isFinite(usd)) return '—';
  const a = Math.abs(usd);
  // Arrondi d'abord, unité ensuite (999 960 $ devient « 1 M$ », pas « 1 000 k$ »).
  const units: [number, string][] = [
    [1e9, 'Md$'],
    [1e6, 'M$'],
    [1e3, 'k$'],
  ];
  const fmt = (v: number, d: number) => Number(v.toFixed(d));
  let idx = units.findIndex(([d]) => a >= d);
  if (idx < 0) return fmt(usd, 0).toLocaleString(FR) + '\u00a0$';
  let v = fmt(usd / units[idx]![0], 1);
  if (Math.abs(v) >= 1000 && idx > 0) {
    idx -= 1;
    v = fmt(usd / units[idx]![0], 1);
  }
  return v.toLocaleString(FR) + '\u00a0' + units[idx]![1];
}

/** Heure locale « HH:MM » (ou « HH:MM:SS »). */
export function fmtTime(ms: number, seconds = false): string {
  return new Date(ms).toLocaleTimeString(FR, {
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
  });
}

/** Nombre d'étoiles (0..5) pour une note −5..+5. */
export function starCount(s: number): number {
  return clamp(Math.round(Math.abs(s)), 0, 5);
}

export function toneOfScore(s: number | null): Tone {
  if (s === null || starCount(s) === 0) return 'neu';
  return s > 0 ? 'up' : 'dn';
}

export function scoreLabel(s: number): string {
  return Math.abs(s) < 0.5 ? 'neutre' : s > 0 ? 'haussier' : 'baissier';
}

/** Texte de l'infobulle d'une note (« pourquoi »). */
export function scoreTip(name: string, s: number, why: string): string {
  return `${name} : ${fmtSigned(s, 1).replace('.', ',')} / 5 (${scoreLabel(s)})\n${why}`;
}

export function toneOfNet(net: number): Tone {
  return net >= 15 ? 'up' : net <= -15 ? 'dn' : 'neu';
}

export const TONE_GLYPH: Record<Tone, string> = { up: '▲', dn: '▼', neu: '●' };

/** Rend « ▲ ★★★☆☆ » (couleur + glyphe + étoiles : l'info n'est pas portée par la seule couleur). */
export function renderStars(el: HTMLElement, s: number | null): void {
  el.replaceChildren();
  if (s === null) {
    const na = document.createElement('span');
    na.className = 'neu';
    na.textContent = 'n/a';
    el.append(na);
    return;
  }
  const n = starCount(s);
  const tone = toneOfScore(s);
  const on = document.createElement('span');
  on.className = 'tone-' + tone;
  if (n === 0) {
    on.textContent = '● ☆☆☆☆☆';
    el.append(on);
    return;
  }
  on.textContent = `${TONE_GLYPH[tone]} ${'★'.repeat(n)}`;
  const off = document.createElement('span');
  off.className = 'off';
  off.textContent = '★'.repeat(5 - n);
  el.append(on, off);
}

/** Libellé accessible d'une note. */
export function scoreAria(name: string, s: number | null): string {
  if (s === null) return `${name} : non applicable`;
  return `${name} : ${fmtSigned(s, 1)} sur 5, ${scoreLabel(s)}, ${starCount(s)} étoile${starCount(s) > 1 ? 's' : ''}`;
}

/** Couleur de note : du blanc cassé au vert (haussier) ou rouge (baissier). */
export function scoreRgb(s: number): [number, number, number] {
  const t = clamp(Math.abs(s) / 5, 0, 1);
  const w = [232, 237, 245];
  const g = s >= 0 ? [38, 166, 154] : [239, 83, 80];
  return [0, 1, 2].map((i) => Math.round(w[i]! + (g[i]! - w[i]!) * t)) as [number, number, number];
}

/** Fond dégradé diagonal rouge → blanc → vert selon la note ; bordure renforcée dès |note| ≥ 2,5. */
export function cardTint(s: number | null): { background: string; border: string } {
  if (s === null) return { background: '', border: '' };
  const c = scoreRgb(s).join(',');
  const a = (0.06 + (Math.abs(s) / 5) * 0.26).toFixed(3);
  return {
    background: `linear-gradient(135deg,rgba(${c},${a}) 0%,var(--card) 72%)`,
    border: Math.abs(s) >= 2.5 ? `rgba(${c},.55)` : '',
  };
}
