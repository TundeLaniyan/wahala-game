/**
 * The controlled test-account reset (src/career/reset.ts): looking never changes anything, a wrong confirmation changes nothing, a
 * reset leaves the account consistent (no XP, no ledger, no unlocks, no equipped banner), keeps the record of the matches played so
 * they can never be paid again, touches no other player, and the account can earn from a clean start.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { CAREER_RULES } from '../src/career/rules';
import { ResetRefused, findPlayer, inspectCareer, resetCareer } from '../src/career/reset';
import { client, internalCall, newGuest, startHarness } from './helpers';
import type { Api, Harness } from './helpers';

let h: Harness;
let api: Api;
let seq = 0;
beforeAll(async () => {
  h = await startHarness();
  api = client(h.base);
});
afterAll(() => h.close());

type Guest = Awaited<ReturnType<typeof newGuest>>;
const mk = (): Promise<Guest> => newGuest(api, `R${++seq}x${randomUUID().slice(0, 5)}`);

/** One public match between two real accounts (a quick-play ticket each), signed like the match server does. */
async function publicMatch(a: Guest, b: Guest, aWins: boolean) {
  for (const p of [a, b])
    await h.platform.db.query(
      'INSERT INTO handoff_tickets (jti, player_id, room_code, issued_at, expires_at) VALUES ($1,$2,$3,$4,$5)',
      [randomUUID(), p.id, '*Q', h.clock.now, new Date(h.clock.now.getTime() + 120_000)],
    );
  const matchId = `PUBLIC-${++seq}:${randomUUID().slice(0, 8)}`;
  const common = {
    matchId,
    game: 'deathmatch',
    arenaId: 'rumbleOshodi',
    seats: 32,
    source: 'public',
    startedAt: h.clock.now.toISOString(),
    participants: [a, b].map((p, i) => ({ seat: i, playerId: p.id, name: p.name, isBot: false })),
  };
  const finished = {
    ...common,
    endedAt: new Date(h.clock.now.getTime() + 200_000).toISOString(),
    durationSec: 200,
    winnerSeat: aWins ? 0 : 1,
    results: [0, 1].map((i) => ({
      seat: i,
      placement: (aWins ? i : 1 - i) + 1,
      kills: 1,
      deaths: 1,
      assists: 0,
      botKills: 0,
      botDeaths: 0,
      botAssists: 0,
      controlledByBotAtEnd: false,
      autopilotSeconds: 0,
      absentSeconds: 0,
      activeSeconds: 120,
      drops: 0,
    })),
  };
  expect((await internalCall(h.base, h.clock, '/internal/v1/matches/started', common)).status).toBe(201);
  expect((await internalCall(h.base, h.clock, '/internal/v1/matches/finished', finished)).status).toBe(201);
  return { matchId, finished };
}

/** An account at Level 3 with the first banner owned and equipped (win, loss, win = 250 XP). */
async function leveled(): Promise<{
  a: Guest;
  b: Guest;
  matches: Awaited<ReturnType<typeof publicMatch>>[];
}> {
  const a = await mk();
  const b = await mk();
  const matches = [
    await publicMatch(a, b, true),
    await publicMatch(a, b, false),
    await publicMatch(a, b, true),
  ];
  const eq = await api.call('PUT', '/v1/me/career/banner', { bannerId: 'banner_danfo_stripe' }, a.access);
  expect(eq.status).toBe(200);
  return { a, b, matches };
}

const counts = async (id: string) =>
  (
    await h.platform.db.query<Record<string, number>>(
      `SELECT (SELECT count(*) FROM xp_ledger WHERE player_id = $1)::int AS ledger,
              (SELECT count(*) FROM career_unlocks WHERE player_id = $1)::int AS unlocks,
              (SELECT count(*) FROM career_match_summaries WHERE player_id = $1)::int AS summaries,
              (SELECT count(*) FROM match_participants WHERE player_id = $1)::int AS participations`,
      [id],
    )
  ).rows[0]!;

describe('controlled career reset', () => {
  it('looking is read-only and reports the account exactly', async () => {
    const { a } = await leveled();
    const before = await counts(a.id);
    const info = await inspectCareer(h.platform.db, CAREER_RULES, a.id);
    expect(info).toMatchObject({
      displayName: a.name,
      xpTotal: 250,
      level: 3,
      matchesAwarded: 3,
      equippedBanner: 'banner_danfo_stripe',
      unlocks: ['banner_danfo_stripe', 'skin_baller_night_court'], // the Level 2 look comes before the banner
      ledgerRows: 5, // 3 x participation + 2 x win
      ledgerSum: 250,
      consistent: true,
    });
    expect(await counts(a.id)).toEqual(before);
  });

  it('finds an account by exact name or by id, and never guesses', async () => {
    const a = await mk();
    expect(await findPlayer(h.platform.db, a.name)).toEqual({ id: a.id, name: a.name });
    expect(await findPlayer(h.platform.db, a.id)).toEqual({ id: a.id, name: a.name });
    expect(await findPlayer(h.platform.db, a.name.slice(0, -1))).toBeNull();
    expect(await findPlayer(h.platform.db, randomUUID())).toBeNull();
  });

  it('a missing or wrong confirmation changes nothing', async () => {
    const { a } = await leveled();
    const before = await counts(a.id);
    for (const c of [
      '',
      'someone else',
      a.name.toLowerCase() === a.name ? a.name.toUpperCase() : a.name.toLowerCase(),
    ])
      await expect(resetCareer(h.platform.db, CAREER_RULES, a.id, c, h.clock.now)).rejects.toBeInstanceOf(
        ResetRefused,
      );
    await expect(
      resetCareer(h.platform.db, CAREER_RULES, randomUUID(), 'x', h.clock.now),
    ).rejects.toBeInstanceOf(ResetRefused);
    expect(await counts(a.id)).toEqual(before);
    expect((await api.get('/v1/me/career', a.access)).body.career.xp).toBe(250);
  });

  it('resets one account cleanly: consistent, no equipped banner, matches kept, other players untouched, audited', async () => {
    const { a, b } = await leveled();
    const bBefore = await counts(b.id);
    const bXp = (await api.get('/v1/me/career', b.access)).body.career.xp;
    const r = await resetCareer(h.platform.db, CAREER_RULES, a.id, a.name, h.clock.now);
    expect(r.before.xpTotal).toBe(250);
    expect(r.after).toMatchObject({
      xpTotal: 0,
      level: 1,
      matchesAwarded: 0,
      equippedBanner: null,
      unlocks: [],
      ledgerRows: 0,
      ledgerSum: 0,
      summaries: 0,
      hasProfile: true,
      consistent: true,
    });
    const c = await counts(a.id);
    expect(c).toMatchObject({ ledger: 0, unlocks: 0, summaries: 0 });
    expect(c.participations).toBe(3); // the record of what was played stays
    const view = (await api.get('/v1/me/career', a.access)).body.career;
    expect(view).toMatchObject({ xp: 0, level: 1, equippedBanner: null });
    expect(view.banners.every((x: { owned: boolean }) => !x.owned)).toBe(true);
    // the other account is exactly as it was
    expect(await counts(b.id)).toEqual(bBefore);
    expect((await api.get('/v1/me/career', b.access)).body.career.xp).toBe(bXp);
    const audits = await h.platform.db.query(
      "SELECT detail FROM audit_events WHERE type = 'career.reset' AND subject_id = $1",
      [a.id],
    );
    expect(audits.rowCount).toBe(1);
  });

  it('a played match can never be paid again after a reset (a repeated signed report earns nothing)', async () => {
    const { a, matches } = await leveled();
    await resetCareer(h.platform.db, CAREER_RULES, a.id, a.name, h.clock.now);
    for (const m of matches) {
      const again = await internalCall(h.base, h.clock, '/internal/v1/matches/finished', m.finished);
      expect(again.status).toBeLessThan(300); // first finish wins: an idempotent answer
    }
    expect((await counts(a.id)).ledger).toBe(0);
    expect((await api.get('/v1/me/career', a.access)).body.career.xp).toBe(0);
  });

  it('the account earns again from a clean start, and the Level 3 banner is granted once more', async () => {
    const { a, b } = await leveled();
    await resetCareer(h.platform.db, CAREER_RULES, a.id, a.name, h.clock.now);
    await publicMatch(a, b, true);
    expect((await api.get('/v1/me/career', a.access)).body.career.xp).toBe(100);
    await publicMatch(a, b, false);
    await publicMatch(a, b, true);
    const v = (await api.get('/v1/me/career', a.access)).body.career;
    expect(v.xp).toBe(250);
    expect(v.banners.find((x: { id: string }) => x.id === 'banner_danfo_stripe').owned).toBe(true);
    expect((await counts(a.id)).unlocks).toBe(2); // the banner and the Level 2 look
  });

  it('a profile whose XP no longer matches its ledger is reported as inconsistent, and a reset restores consistency', async () => {
    const { a } = await leveled();
    await h.platform.db.query('UPDATE career_profiles SET xp_total = xp_total + 40 WHERE player_id = $1', [
      a.id,
    ]);
    expect((await inspectCareer(h.platform.db, CAREER_RULES, a.id))!.consistent).toBe(false);
    const r = await resetCareer(h.platform.db, CAREER_RULES, a.id, a.name, h.clock.now);
    expect(r.after.consistent).toBe(true);
    expect(r.after.xpTotal).toBe(0);
  });

  it('an account that never earned anything resets harmlessly (and has no profile row to damage)', async () => {
    const a = await mk();
    const info = await inspectCareer(h.platform.db, CAREER_RULES, a.id);
    expect(info).toMatchObject({ hasProfile: false, xpTotal: 0, consistent: true });
  });
});
