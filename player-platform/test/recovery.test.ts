import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { client, mockCredential, newGuest, startHarness } from './helpers';
import type { Api, Harness } from './helpers';

/** Guest recovery codes (decision RC7): the way back to a guest from another device, without a third-party sign-in. */
let h: Harness;
let api: Api;
beforeAll(async () => {
  h = await startHarness();
  api = client(h.base);
});
afterAll(() => h.close());

const make = async (access: string): Promise<string> => {
  const r = await api.post('/v1/auth/recovery-code', {}, access);
  expect(r.status).toBe(201);
  return r.body.code;
};
const use = (code: string) => api.post('/v1/auth/recover', { code, platform: 'web' });

describe('guest recovery codes', () => {
  it('brings the same player back on another device and signs the old device out', async () => {
    const g = await newGuest(api, 'Bukky R');
    const code = await make(g.access);
    expect(code).toMatch(/^[A-Z2-9]{20}$/);
    // typed by hand: lower case, spaces and dashes are fine
    const typed = code.toLowerCase().replace(/(.{5})(?=.)/g, '$1- ');
    const r = await use(typed);
    expect(r.status).toBe(200);
    expect(r.body.profile).toMatchObject({ id: g.id, displayName: 'Bukky R', kind: 'guest' });
    expect((await api.get('/v1/me', r.body.tokens.accessToken)).body.profile.id).toBe(g.id);
    expect((await api.get('/v1/me', g.access)).status).toBe(401);
    expect((await api.post('/v1/auth/refresh', { refreshToken: g.refresh })).status).toBe(401);
  });

  it('works once, and a new code replaces the old one; every refusal looks the same', async () => {
    const g = await newGuest(api);
    const old = await make(g.access);
    const fresh = await make(g.access);
    const answers = [await use(old), await use('A'.repeat(20)), await use('short')];
    expect((await use(fresh)).status).toBe(200);
    answers.push(await use(fresh));
    for (const a of answers) {
      expect(a.status).toBe(422);
      expect(a.body.error.code).toBe('recovery_rejected');
      expect(a.body.error.message).toBe(answers[0]!.body.error.message);
    }
  });

  it('two devices racing for one code: exactly one gets the account', async () => {
    const g = await newGuest(api);
    const code = await make(g.access);
    const both = await Promise.all([use(code), use(code)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 422]);
  });

  it('keeps only a hash, never the code, in the database and the audit trail', async () => {
    const g = await newGuest(api);
    const code = await make(g.access);
    const rows = await h.platform.db.query('SELECT * FROM recovery_codes WHERE player_id = $1', [g.id]);
    const log = await h.platform.db.query('SELECT * FROM audit_events WHERE subject_id = $1', [g.id]);
    expect(rows.rows).toHaveLength(1);
    expect(log.rows.length).toBeGreaterThan(0);
    expect(JSON.stringify([rows.rows, log.rows])).not.toContain(code);
  });

  it('a suspended or deleted account cannot be reopened, and a registered one uses its sign-in', async () => {
    const s = await newGuest(api);
    const sCode = await make(s.access);
    await h.platform.db.query("UPDATE players SET status = 'suspended' WHERE id = $1", [s.id]);
    expect((await use(sCode)).status).toBe(403);

    const d = await newGuest(api);
    const dCode = await make(d.access);
    expect((await api.post('/v1/me/delete', { confirm: 'DELETE' }, d.access)).status).toBe(204);
    expect((await use(dCode)).status).toBe(422);

    const u = await newGuest(api);
    const uCode = await make(u.access);
    const cred = await mockCredential(api, `recovery-${u.id}`);
    const up = await api.post('/v1/auth/upgrade', { provider: 'mock', credential: cred }, u.access);
    expect(up.status).toBe(200);
    expect((await use(uCode)).status).toBe(422);
    expect((await api.post('/v1/auth/recovery-code', {}, up.body.tokens.accessToken)).status).toBe(409);
  });

  it('needs a session to make one, and refuses unknown fields', async () => {
    expect((await api.post('/v1/auth/recovery-code', {})).status).toBe(401);
    expect((await api.post('/v1/auth/recover', { code: 'A'.repeat(20), playerId: 'x' })).status).toBe(400);
  });
});
