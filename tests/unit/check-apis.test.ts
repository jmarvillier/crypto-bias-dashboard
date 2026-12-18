import { describe, expect, it } from 'vitest';
// @ts-expect-error module .mjs sans types
import { run } from '../../collector/check-apis.mjs';

const res = (status: number, body: unknown = {}) => ({ status, ok: status < 400, json: async () => body });

describe('contrôle des API', () => {
  const checks = [['x', 'u', (j: { a?: number }) => j.a === 1]];
  it('ok / format inattendu / HTTP / blocage géographique / réseau', async () => {
    expect((await run(checks, async () => res(200, { a: 1 })))[0].status).toBe('ok');
    expect((await run(checks, async () => res(200, { a: 2 })))[0]).toMatchObject({ status: 'fail', msg: 'format inattendu' });
    expect((await run(checks, async () => res(500)))[0].status).toBe('fail');
    expect((await run(checks, async () => res(451)))[0].status).toBe('skip');
    expect((await run(checks, async () => { throw new Error('boom'); }))[0]).toMatchObject({ status: 'fail', msg: 'boom' });
  });
});
