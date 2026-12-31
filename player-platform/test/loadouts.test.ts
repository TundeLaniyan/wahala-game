/**
 * Saved loadouts and outfit looks over the real HTTP surface with a real SQL engine. Looks are earned only through the match
 * server's signed reports (the career award path); nothing here writes XP or an unlock any other way.
 */
import { randomUUID } from 'node:crypto';
import { createLocalJWKSet } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIGHTER_LOOKS, LOOK_UNLOCK_LEVEL } from '../../src/assets/fighterLooks';
import { CAREER_RULES } from '../src/career/rules';
import { verifyHandoffTicket } from '../src/handoff/verify';
import {
  client,
  internalCall,
  mockCredential,
  newGuest,
  newRegistered,
  startHarness,
  TEST_ADMIN,
} from './helpers';
import type { Api, Harness } from './helpers';

let h: Harness;
let api: Api;
let seq = 0;

beforeAll(async () => {
  // a test-only table: every participation is one level, so a level is reached by playing level - 1 matches
  h = await startHarness({}, { careerRules: { ...CAREER_RULES, levelGaps: Array<number>(15).fill(50) } });
  api = client(h.base);
});
afterAll(() => h.close());

type Player = { id: string; name: string; access: string };
const mk = (): Promise<Player> => newGuest(api, `L${++seq}x${randomUUID().slice(0, 4)}`);

/** One public match through the signed endpoints; `p` loses, so each match pays exactly the participation XP. */
async function playOne(p: Player): Promise<void> {
  const rival = await mk();
  const matchId = `PUBLIC-1:${randomUUID().slice(0, 8)}`;
  const seats = [rival, p];
  for (const s of seats)
    await h.platform.db.query(
      "INSERT INTO handoff_tickets (jti, player_id, room_code, issued_at, expires_at) VALUES ($1,$2,'*Q',$3,$4)",
      [randomUUID(), s.id, h.clock.now, new Date(h.clock.now.getTime() + 120_000)],
    );
  const started = {
    matchId,
    game: 'deathmatch',
    arenaId: 'rumbleOshodi',
    seats: 32,
    source: 'public',
    startedAt: h.clock.now.toISOString(),
    participants: seats.map((s, seat) => ({ seat, playerId: s.id, name: s.name, isBot: false })),
  };
  expect((await internalCall(h.base, h.clock, '/internal/v1/matches/started', started)).status).toBe(201);
  const finished = {
    ...started,
    endedAt: new Date(h.clock.now.getTime() + 180_000).toISOString(),
    durationSec: 180,
    winnerSeat: 0,
    results: seats.map((_, seat) => ({
      seat,
      placement: seat + 1,
      controlledByBotAtEnd: false,
      autopilotSeconds: 0,
      absentSeconds: 0,
      activeSeconds: 90,
    })),
  };
  expect((await internalCall(h.base, h.clock, '/internal/v1/matches/finished', finished)).status).toBe(201);
}

const slot = (i: number, over: Record<string, unknown> = {}) => ({
  slot: i,
  name: `Slot ${i + 1}`,
  fighter: 'streetBaller',
  generator: 'standard',
  secondary: 'fighterMelee',
  look: 'default',
  ...over,
});
const book = (revision: number, first: Record<string, unknown> = {}, active = 0) => ({
  revision,
  active,
  slots: [slot(0, first), slot(1), slot(2), slot(3)],
});
const get = async (p: Player) => (await api.get('/v1/me/loadouts', p.access)).body;
const put = (p: Player, body: unknown) => api.call('PUT', '/v1/me/loadouts', body, p.access);

async function claimsOf(p: Player, character: string) {
  await api.patch('/v1/me', { selectedCharacter: character }, p.access);
  const t = await api.post('/v1/quick-play/ticket', {}, p.access);
  const jwks = (await api.get('/.well-known/jwks.json')).body;
  const v = await verifyHandoffTicket(t.body.ticket, {
    keys: createLocalJWKSet(jwks),
    audience: t.body.audience,
    roomCode: '*Q',
    now: h.clock.now,
  });
  if (!v.ok) throw new Error(v.reason);
  return v.claims;
}

describe('saving and reading', () => {
  it('a guest starts with no book, saves one, and names are cleaned by the game’s rule', async () => {
    const p = await mk();
    expect(await get(p)).toEqual({ book: null, ownedLooks: [] });
    const r = await put(p, book(0, { name: '  <Corner>\u0001   Boy with a very long name ' }, 2));
    expect(r.status).toBe(200);
    expect(r.body.book).toMatchObject({ revision: 1, active: 2 });
    expect(r.body.book.slots[0].name).toBe('Corner Boy with');
    expect(await get(p)).toEqual(r.body);
    expect((await api.get('/v1/me/loadouts')).status).toBe(401);
  });

  it('refuses experimental generators, unknown fields, wrong shapes and looks that do not fit', async () => {
    const p = await mk();
    for (const generator of ['quickFuse', 'wideArea', 'nuke']) {
      const r = await put(p, book(0, { generator }));
      expect(r.status).toBe(400);
      expect(r.body.error.message).toContain('standard');
    }
    const bad = [
      book(0, { fighter: 'areaBoss' }),
      book(0, { secondary: 'laser' }),
      book(0, { damage: 9 }),
      book(0, { slot: 3 }),
      book(0, { name: 7 }),
      book(0, { look: 'skin_lekki_lagoon' }), // another fighter's look
      book(0, { look: 'skin-ankara-festive' }), // a placeholder that renders nothing
      { ...book(0), slots: book(0).slots.slice(0, 3) },
      { ...book(0), active: 4 },
      { ...book(0), playerId: p.id },
    ];
    for (const body of bad) expect((await put(p, body)).status, JSON.stringify(body)).toBe(400);
    expect((await get(p)).book).toBeNull();
  });

  it('refuses a look the player has not unlocked', async () => {
    const p = await mk();
    const r = await put(p, book(0, { look: 'skin_baller_night_court' }));
    expect(r.status).toBe(403);
    expect((await get(p)).book).toBeNull();
  });

  it('answers 409 with the current book when the revision is out of date, and changes nothing', async () => {
    const p = await mk();
    expect((await put(p, book(0, { name: 'First' }))).status).toBe(200);
    for (const stale of [0, 7]) {
      const r = await put(p, book(stale, { name: 'Lost' }));
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('conflict');
      expect(r.body.error.details.book).toMatchObject({ revision: 1 });
      expect(r.body.error.details.book.slots[0].name).toBe('First');
    }
    expect((await put(p, book(1, { name: 'Second' }))).body.book.revision).toBe(2);
    expect((await get(p)).book.slots[0].name).toBe('Second');
  });
});

describe('outfit looks unlock by Career level', () => {
  it('grants each look at its level (with the banners), lets it be equipped, and never before', async () => {
    const p = await mk();
    const seen: { level: number; looks: string[] }[] = [];
    for (let level = 2; level <= 12; level++) {
      await playOne(p);
      const career = (await api.get('/v1/me/career', p.access)).body.career;
      expect(career.level).toBe(level);
      const { ownedLooks } = await get(p);
      const due = FIGHTER_LOOKS.filter((l) => LOOK_UNLOCK_LEVEL[l.id] <= level).map((l) => l.id);
      expect([...ownedLooks].sort()).toEqual(due.sort());
      seen.push({ level, looks: career.recent[0].unlockedLooks.map((x: { id: string }) => x.id) });
    }
    expect(seen.filter((s) => s.looks.length).map((s) => [s.level, s.looks[0]])).toEqual(
      Object.entries(LOOK_UNLOCK_LEVEL).map(([id, level]) => [level, id]),
    );
    const career = (await api.get('/v1/me/career', p.access)).body.career;
    expect(career.banners.filter((b: { owned: boolean }) => b.owned)).toHaveLength(2);
    expect((await put(p, book(0, { look: 'skin_baller_harmattan_run' }))).status).toBe(200);
  });

  it('grants looks for XP earned before the grant existed, when the loadouts are next read', async () => {
    const p = await mk();
    await playOne(p);
    await h.platform.db.query("DELETE FROM career_unlocks WHERE player_id = $1 AND item_id LIKE 'skin_%'", [
      p.id,
    ]);
    expect((await get(p)).ownedLooks).toEqual(['skin_baller_night_court']);
  });

  it('an operator grant owns a look too, through the existing entitlements', async () => {
    const p = await mk();
    const r = await api.call(
      'POST',
      `/admin/v1/players/${p.id}/grants`,
      { itemId: 'skin_lekki_midnight', operator: 'support' },
      TEST_ADMIN,
    );
    expect(r.status).toBeLessThan(300);
    expect((await get(p)).ownedLooks).toEqual(['skin_lekki_midnight']);
  });

  it('a look that is no longer owned reads back as the default', async () => {
    const p = await mk();
    await playOne(p);
    await put(p, book(0, { look: 'skin_baller_night_court' }));
    await h.platform.db.query('DELETE FROM career_unlocks WHERE player_id = $1', [p.id]);
    await h.platform.db.query('UPDATE career_profiles SET xp_total = 0 WHERE player_id = $1', [p.id]);
    expect((await get(p)).book.slots[0].look).toBe('default');
  });

  it('sells nothing: no provider, no price, and the looks are not for sale', async () => {
    const p = await mk();
    expect((await api.get('/v1/shop/status')).body).toMatchObject({ purchasesEnabled: false });
    const items = (await api.get('/v1/shop/catalog?category=outfit', p.access)).body.items;
    for (const l of FIGHTER_LOOKS)
      expect(items.find((i: { id: string }) => i.id === l.id)).toMatchObject({
        owned: false,
        forSale: false,
        prices: [],
      });
  });
});

describe('the account keeps and loses its loadouts with itself', () => {
  it('a guest upgrade keeps the player id, the loadouts and the looks', async () => {
    const p = await mk();
    await playOne(p);
    await put(p, book(0, { name: 'Mine', look: 'skin_baller_night_court' }));
    const before = await get(p);
    const credential = await mockCredential(api, `up-${++seq}`);
    const up = await api.post('/v1/auth/upgrade', { provider: 'mock', credential }, p.access);
    expect(up.status, JSON.stringify(up.body)).toBeLessThan(300);
    expect(up.body.profile.id).toBe(p.id);
    expect(await get({ ...p, access: up.body.tokens.accessToken })).toEqual(before);
  });

  it('account deletion erases the book', async () => {
    const p = await newRegistered(api, `del-${++seq}`);
    await put(p, book(0));
    await h.platform.identity.eraseAccount(p.id, p.id);
    const rows = await h.platform.db.query('SELECT 1 FROM loadout_books WHERE player_id = $1', [p.id]);
    expect(rows.rowCount).toBe(0);
  });
});

describe('the look on the match ticket', () => {
  it('carries the loadout in use for the fighter being played, and nothing otherwise', async () => {
    const p = await mk();
    await playOne(p);
    expect((await claimsOf(p, 'streetBaller')).look).toBeUndefined(); // no book yet
    await put(p, book(0, { look: 'skin_baller_night_court' }));
    expect(await claimsOf(p, 'streetBaller')).toMatchObject({
      char: 'streetBaller',
      look: 'skin_baller_night_court',
    });
    expect((await claimsOf(p, 'lekkiBoy')).look).toBeUndefined(); // another fighter
    await put(p, book(1, { look: 'skin_baller_night_court' }, 1)); // slot 2 (default look) is now in use
    expect((await claimsOf(p, 'streetBaller')).look).toBeUndefined();
  });

  it('a look that is not a plain id is dropped, the ticket still verifies', async () => {
    const signed = await h.platform.signer.sign({
      sub: randomUUID(),
      name: 'x',
      char: 'streetBaller',
      room: '*Q',
      party: null,
      restricted: true,
      look: '<script>',
    });
    const v = await verifyHandoffTicket(signed.token, {
      keys: h.platform.signer.keys(),
      audience: h.platform.signer.audience,
      roomCode: '*Q',
      now: h.clock.now,
    });
    expect(v.ok && v.claims.look).toBeFalsy();
    expect(v.ok).toBe(true);
  });
});
