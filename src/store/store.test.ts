import { describe, expect, it, vi } from 'vitest';
import { createStore } from './store';

describe('store', () => {
  it('état par défaut et initial', () => {
    expect(createStore().get().asset).toBe('BTC');
    expect(createStore({ asset: 'ETH', tf: '4h' }).get()).toMatchObject({ asset: 'ETH', tf: '4h' });
  });
  it('notifie, ignore les patchs sans changement, désabonne', () => {
    const s = createStore();
    const f = vi.fn();
    const off = s.subscribe(f);
    s.set({ asset: 'ETH' });
    s.set({ asset: 'ETH' });
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]![0].asset).toBe('ETH');
    off();
    s.set({ asset: 'SOL' });
    expect(f).toHaveBeenCalledTimes(1);
    expect(s.get().asset).toBe('SOL');
  });
  it('un listener en erreur n’empêche pas les autres', () => {
    const s = createStore();
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const f = vi.fn();
    s.subscribe(() => {
      throw new Error('x');
    });
    s.subscribe(f);
    s.set({ notify: true });
    expect(f).toHaveBeenCalled();
    err.mockRestore();
  });
});
