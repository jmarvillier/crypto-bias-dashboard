// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { defaultConfig } from '@/config/defaults';
import { simSnapshot } from '@/data/sim';
import { createPriceCard } from './price';
import type { CardContext } from './card';

function ctxOf(patch = vi.fn()): CardContext {
  return {
    snapshot: simSnapshot('BTC', '1h', 1_700_000_000_000),
    cfg: defaultConfig(),
    asset: 'BTC',
    tf: '1h',
    result: null,
    alert: false,
    patchConfig: patch,
  };
}

describe('carte Prix', () => {
  it('monte, panneau fermé par défaut, update/resize sans erreur', () => {
    const body = document.createElement('div');
    document.body.append(body);
    const card = createPriceCard();
    card.mount(body);
    expect(body.querySelectorAll('canvas')).toHaveLength(3);
    const cfgBody = body.querySelector<HTMLElement>('.pc-cfgbody')!;
    expect(cfgBody.hidden).toBe(true);
    card.update(ctxOf());
    card.resize();
    card.destroy?.();
  });
  it('les contrôles appellent patchConfig', () => {
    const body = document.createElement('div');
    document.body.append(body);
    const patch = vi.fn();
    const card = createPriceCard();
    card.mount(body);
    const ctx = ctxOf(patch);
    card.update(ctx);
    body.querySelector<HTMLButtonElement>('.pc-head')!.click();
    expect(body.querySelector<HTMLElement>('.pc-cfgbody')!.hidden).toBe(false);
    body.querySelector<HTMLButtonElement>('.pc-tgs .pc-tg')!.click();
    expect(patch).toHaveBeenCalledTimes(1);
    const cfg = defaultConfig();
    patch.mock.calls[0]![0](cfg);
    expect(cfg.tun[0]!.on).toBe(false);
    const sel = body.querySelectorAll<HTMLSelectElement>('.pc-cfgp select')[0]!;
    expect([...sel.options].map((o) => o.value)).toEqual([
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
    ]);
    sel.value = '4h';
    sel.dispatchEvent(new Event('change'));
    patch.mock.calls[1]![0](cfg);
    expect(cfg.tun[0]!.tf).toBe('4h');
  });
});
