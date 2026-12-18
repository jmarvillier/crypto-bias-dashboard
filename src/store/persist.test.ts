import { beforeEach, describe, expect, it } from 'vitest';
import { defaultConfig } from '@/config/defaults';
import { CURRENT_VERSION, deepMerge, loadPersisted, migrate, savePersisted } from './persist';

/** Storage en mémoire (le localStorage global varie selon Node / jsdom). */
function memStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}
let localStorage: Storage;
beforeEach(() => {
  localStorage = memStorage();
});

describe('persist', () => {
  it('rien en stockage -> null', () => {
    expect(loadPersisted(localStorage)).toBeNull();
  });
  it('aller-retour save/load', () => {
    const cfg = defaultConfig();
    cfg.width = 5;
    savePersisted({ v: CURRENT_VERSION, asset: 'ETH', tf: '4h', notify: true, cfg }, localStorage);
    expect(JSON.parse(localStorage.getItem('cd')!).v).toBe(CURRENT_VERSION);
    expect(loadPersisted(localStorage)).toEqual({
      v: CURRENT_VERSION,
      asset: 'ETH',
      tf: '4h',
      notify: true,
      cfg,
    });
  });
  it('migre l’ancienne clé cd2 (config seule) et conserve les réglages', () => {
    const old = {
      tunOn: false,
      tun: [{ on: false, tf: '5m', c: '#123456', op: 0.5 }],
      piv: { W: { on: false } },
      width: 2,
    };
    localStorage.setItem('cd2', JSON.stringify(old));
    const p = loadPersisted(localStorage)!;
    expect(p.v).toBe(CURRENT_VERSION);
    expect(p.asset).toBe('BTC');
    expect(p.notify).toBe(false);
    expect(p.cfg.tunOn).toBe(false);
    expect(p.cfg.width).toBe(2);
    expect(p.cfg.tun[0]).toEqual({ on: false, tf: '5m', c: '#123456', op: 0.5 });
    expect(p.cfg.tun).toHaveLength(6);
    expect(p.cfg.tun[1]).toEqual(defaultConfig().tun[1]);
    expect(p.cfg.piv.W).toEqual({ ...defaultConfig().piv.W, on: false });
    expect(localStorage.getItem('cd2')).not.toBeNull(); // jamais supprimée
  });
  it('`cd` prime sur `cd2`', () => {
    localStorage.setItem('cd2', JSON.stringify({ width: 2 }));
    localStorage.setItem(
      'cd',
      JSON.stringify({ v: 2, asset: 'SOL', tf: '1D', notify: false, cfg: { width: 4 } }),
    );
    expect(loadPersisted(localStorage)).toMatchObject({ asset: 'SOL', tf: '1D', cfg: { width: 4 } });
  });
  it('migration v1 -> v2 ajoute notify', () => {
    expect(migrate({ v: 1, asset: 'BTC' })).toMatchObject({ v: 2, notify: false });
    expect(migrate({ v: 1, notify: true })).toMatchObject({ v: 2, notify: true });
    expect(migrate({ v: 2, notify: true })).toEqual({ v: 2, notify: true });
    expect(migrate({})).toMatchObject({ v: 2 });
  });
  it('valeurs corrompues : repli sur les défauts', () => {
    localStorage.setItem(
      'cd',
      JSON.stringify({
        v: 2,
        asset: 'DOGE',
        tf: '9m',
        notify: 'oui',
        cfg: { max: 99, pos: 'top', width: -1, tun: [{ tf: 'zz' }] },
      }),
    );
    const p = loadPersisted(localStorage)!;
    const d = defaultConfig();
    expect(p).toMatchObject({ asset: 'BTC', tf: '1h', notify: false });
    expect(p.cfg.max).toBe(5);
    expect(p.cfg.pos).toBe(d.pos);
    expect(p.cfg.width).toBe(d.width);
    expect(p.cfg.tun[0]!.tf).toBe(d.tun[0]!.tf);
  });
  it('JSON invalide ou version future : ne plante pas', () => {
    localStorage.setItem('cd', '{pas du json');
    expect(loadPersisted(localStorage)).toBeNull();
    localStorage.setItem('cd', JSON.stringify({ v: 99, asset: 'ETH', tf: '1h', cfg: {} }));
    expect(loadPersisted(localStorage)!.asset).toBe('ETH');
  });
  it('stockage absent ou en échec : no-op', () => {
    expect(loadPersisted(null)).toBeNull();
    expect(() =>
      savePersisted({ v: 2, asset: 'BTC', tf: '1h', notify: false, cfg: defaultConfig() }, null),
    ).not.toThrow();
    const bad = {
      setItem: () => {
        throw new Error('quota');
      },
    } as unknown as Storage;
    expect(() =>
      savePersisted({ v: 2, asset: 'BTC', tf: '1h', notify: false, cfg: defaultConfig() }, bad),
    ).not.toThrow();
  });
  it('deepMerge : types, tableaux, valeurs inconnues ignorées', () => {
    expect(
      deepMerge({ a: 1, b: { c: 'x' }, l: [1, 2] }, { a: 'no', b: { c: 'y', z: 1 }, l: [9], q: 1 }),
    ).toEqual({
      a: 1,
      b: { c: 'y' },
      l: [9, 2],
    });
  });
});
