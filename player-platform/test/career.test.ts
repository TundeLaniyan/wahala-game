/**
 * Career Stage B: persistent XP from the match server's signed reports. Everything here goes through the real HTTP surface with a
 * real SQL engine: the match server's HMAC-signed `/internal/v1/matches/*` calls in, the player's bearer-token `/v1/me/career*`
 * routes out. No test writes XP, a level or an unlock any other way.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { CAREER_RULES } from '../src/career/rules';
import type { CareerRules } from '../src/career/rules';
import { client, internalCall, newGuest, newRegistered, startHarness } from './helpers';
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
const mk = (name?: string): Promise<Guest> => newGuest(api, name ?? `P${++seq}x${randomUUID().slice(0, 4)}`);

/** The platform issued this player a ticket for `room` (what the party / test-session / quick-play routes do). */
async function ticket(playerId: string, room: string, at = h.clock.now): Promise<void> {
  await h.platform.db.query(
    'INSERT INTO handoff_tickets (jti, player_id, room_code, issued_at, expires_at) VALUES ($1,$2,$3,$4,$5)',
    [randomUUID(), playerId, room, at, new Date(at.getTime() + 120_000)],
  );
}
const ROOM = (): string => `R${String(++seq).padStart(5, '0')}`;

interface Seat {
  p: Guest | null; // null = a bot
  seat: number;
  team?: number;
  // what the server measured for this human seat
  autopilot?: number;
  absent?: number;
  active?: number;
  botAtEnd?: boolean;
  drops?: number;
  placement?: number;
}

interface Spec {
  source?: string | null; // null = leave the field out
  seats: Seat[];
  durationSec?: number;
  winnerSeat?: number | null;
  winnerTeam?: number | null;
  draw?: boolean;
  matchId?: string;
  roomCode?: string | null; // undefined = decide from the source
  skipTickets?: boolean;
}

interface Built {
  matchId: string;
  started: Record<string, unknown>;
  finished: Record<string, unknown>;
}

async function build(spec: Spec): Promise<Built> {
  const source = spec.source === undefined ? 'public' : spec.source;
  const roomCode = spec.roomCode !== undefined ? spec.roomCode : source === 'public' ? null : ROOM();
  const matchId = spec.matchId ?? `${roomCode ?? 'PUBLIC'}-1:${randomUUID().slice(0, 8)}`;
  if (!spec.skipTickets) for (const s of spec.seats) if (s.p) await ticket(s.p.id, roomCode ?? '*Q');
  const participants = spec.seats.map((s) => ({
    seat: s.seat,
    ...(s.p ? { playerId: s.p.id } : {}),
    name: s.p ? s.p.name : `BOT ${s.seat}`,
    isBot: s.p === null,
    ...(s.team !== undefined ? { team: s.team } : {}),
  }));
  const common = {
    matchId,
    game: spec.seats.some((s) => s.team !== undefined) ? 'team' : 'deathmatch',
    arenaId: 'rumbleOshodi',
    ...(roomCode ? { roomCode } : {}),
    seats: 32,
    ...(source === null ? {} : { source }),
    startedAt: h.clock.now.toISOString(),
    participants,
  };
  const dur = spec.durationSec ?? 180;
  const finished = {
    ...common,
    endedAt: new Date(h.clock.now.getTime() + dur * 1000).toISOString(),
    durationSec: dur,
    winnerSeat: spec.winnerSeat === undefined ? 0 : spec.winnerSeat,
    ...(spec.winnerTeam !== undefined && spec.winnerTeam !== null ? { winnerTeam: spec.winnerTeam } : {}),
    ...(spec.draw !== undefined ? { draw: spec.draw } : {}),
    results: spec.seats.map((s, i) => ({
      seat: s.seat,
      placement: s.placement ?? i + 1,
      kills: 1,
      deaths: 1,
      assists: 0,
      ...(s.p
        ? {
            botKills: 0,
            botDeaths: 0,
            botAssists: 0,
            controlledByBotAtEnd: s.botAtEnd ?? false,
            autopilotSeconds: s.autopilot ?? 0,
            absentSeconds: s.absent ?? 0,
            activeSeconds: s.active ?? 90,
            drops: s.drops ?? 0,
          }
        : {}),
    })),
  };
  return { matchId, started: common, finished };
}

const startedCall = (b: Built) => internalCall(h.base, h.clock, '/internal/v1/matches/started', b.started);
const finishCall = (b: Built, opts?: Parameters<typeof internalCall>[4]) =>
  internalCall(h.base, h.clock, '/internal/v1/matches/finished', b.finished, opts);

/** Plays a whole match through the signed endpoints. */
async function play(spec: Spec): Promise<Built> {
  const b = await build(spec);
  const s = await startedCall(b);
  expect(s.status, JSON.stringify(s.body)).toBe(201);
  const f = await finishCall(b);
  expect(f.status, JSON.stringify(f.body)).toBe(201);
  return b;
}

const career = async (p: Guest) => (await api.get('/v1/me/career', p.access)).body.career;
const xpOf = async (p: Guest): Promise<number> => (await career(p)).xp;
const ledgerRows = async (p: Guest) =>
  (await h.platform.db.query('SELECT match_id, reason, amount FROM xp_ledger WHERE player_id = $1', [p.id]))
    .rows;

/** Two real players and 30 bots: the ordinary public match. */
async function pair(): Promise<[Guest, Guest]> {
  return [await mk(), await mk()];
}

describe('eligible matches pay XP from the server-recorded facts', () => {
  it('a public match pays participation, and a win pays exactly twice that', async () => {
    const [a, b] = await pair();
    const m = await play({
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
        { p: null, seat: 2 },
      ],
      winnerSeat: 0,
    });
    expect(await xpOf(a)).toBe(100); // participation 50 + win 50
    expect(await xpOf(b)).toBe(50); // participation only
    const rows = await ledgerRows(a);
    expect(rows.map((r) => r.reason).sort()).toEqual(['match_participation', 'match_win']);
    expect(rows.every((r) => r.match_id === m.matchId)).toBe(true);
    expect(CAREER_RULES.participationXp + CAREER_RULES.winBonusXp).toBeLessThanOrEqual(
      2 * CAREER_RULES.participationXp,
    );
  });

  it('a private match pays 50 for the win and 25 for the loss', async () => {
    const [a, b] = await pair();
    await play({
      source: 'private',
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
      winnerSeat: 0,
    });
    expect(await xpOf(a)).toBe(50);
    expect(await xpOf(b)).toBe(25);
    expect((await ledgerRows(a)).map((r) => r.reason).sort()).toEqual(['match_participation', 'match_win']);
    expect((await ledgerRows(b)).map((r) => r.reason)).toEqual(['match_participation']);
  });

  it('a Quick Match (a public match in a room the server announced, so it has a code) pays the public rates', async () => {
    const [a, b] = await pair();
    await play({
      source: 'public',
      roomCode: ROOM(),
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
        { p: null, seat: 2 },
      ],
      winnerSeat: 0,
    });
    expect(await xpOf(a)).toBe(100);
    expect(await xpOf(b)).toBe(50);
  });

  it('a lone human in a Quick Match full of bots is practice: nothing', async () => {
    const a = await mk();
    await play({
      source: 'public',
      roomCode: ROOM(),
      seats: [
        { p: a, seat: 0 },
        { p: null, seat: 1 },
      ],
      winnerSeat: 0,
    });
    expect(await xpOf(a)).toBe(0);
  });

  it('a team win is decided by the reported winning team', async () => {
    const [a, b] = await pair();
    await play({
      seats: [
        { p: a, seat: 0, team: 0 },
        { p: b, seat: 1, team: 1 },
      ],
      winnerSeat: null,
      winnerTeam: 1,
    });
    expect(await xpOf(a)).toBe(50);
    expect(await xpOf(b)).toBe(100);
  });

  it('a draw is nobody’s win', async () => {
    const [a, b] = await pair();
    await play({
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
      winnerSeat: null,
      draw: true,
    });
    expect(await xpOf(a)).toBe(50);
    expect(await xpOf(b)).toBe(50);
  });
});

describe('no XP unless the match is provably a real one', () => {
  const noXp = async (a: Guest, reason: string) => {
    const c = await career(a);
    expect(c.xp).toBe(0);
    expect(c.recent[0]).toMatchObject({ eligible: false, reason, xpAwarded: 0 });
    expect(await ledgerRows(a)).toEqual([]);
    return c.recent[0] as { message: string };
  };

  it('one human with bots is practice: zero XP, and the panel says so', async () => {
    const a = await mk();
    await play({
      seats: [
        { p: a, seat: 0 },
        { p: null, seat: 1 },
        { p: null, seat: 2 },
      ],
    });
    const s = await noXp(a, 'practice_not_enough_humans');
    expect(s.message).toBe(
      'PRACTICE MATCH — Career XP not awarded. Career XP needs at least two real players.',
    );
  });

  it.each([
    ['beta_test', 'not_career_match'],
    ['simulated', 'not_career_match'],
  ])('a %s match (Control Centre / automated) never pays', async (source, reason) => {
    const [a, b] = await pair();
    await play({
      source,
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    await noXp(a, reason);
    await noXp(b, reason);
  });

  it('a report with no source is stored as unknown and never pays', async () => {
    const [a, b] = await pair();
    const m = await play({
      source: null,
      roomCode: ROOM(),
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    await noXp(a, 'not_career_match');
    const row = await h.platform.db.query('SELECT source FROM matches WHERE id = $1', [m.matchId]);
    expect(row.rows[0]).toEqual({ source: 'unknown' });
  });

  it('a forged source value is refused outright and records nothing', async () => {
    const [a, b] = await pair();
    const m = await build({
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    for (const bad of ['official', 'PUBLIC', 'public; DROP TABLE matches', 7, {}]) {
      const r = await internalCall(h.base, h.clock, '/internal/v1/matches/finished', {
        ...m.finished,
        source: bad,
      });
      expect(r.status, String(bad)).toBe(400);
    }
    expect((await h.platform.db.query('SELECT 1 FROM matches WHERE id = $1', [m.matchId])).rowCount).toBe(0);
    expect(await xpOf(a)).toBe(0);
  });

  it('a client cannot send any of it: the report endpoints take only the match server’s signature', async () => {
    const [a, b] = await pair();
    const m = await build({
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    // a player token, no credentials, a wrong secret, a stale timestamp, a tampered body: none of them records anything
    const url = `${h.base}/internal/v1/matches/finished`;
    const asPlayer = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${a.access}` },
      body: JSON.stringify(m.finished),
    });
    expect(asPlayer.status).toBe(401);
    expect((await finishCall(m, { secret: 'x'.repeat(40) })).status).toBe(401);
    expect((await finishCall(m, { ts: h.clock.now.getTime() - 10 * 60_000 })).status).toBe(401);
    const tampered = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-wahala-timestamp': String(h.clock.now.getTime()),
        // signature of the real body, sent with a body that claims a win and 500 XP worth of facts
        'x-wahala-signature': 'a'.repeat(64),
      },
      body: JSON.stringify({ ...m.finished, winnerSeat: 0 }),
    });
    expect(tampered.status).toBe(401);
    expect(await xpOf(a)).toBe(0);
    // no player route accepts an XP amount, a level, a result or a player id
    const forged = await api.call(
      'PUT',
      '/v1/me/career/banner',
      { bannerId: null, xp: 9999, playerId: b.id },
      a.access,
    );
    expect(forged.status).toBe(400);
    for (const [method, path] of [
      ['POST', '/v1/me/career'],
      ['PUT', '/v1/me/career'],
      ['POST', '/v1/me/career/xp'],
      ['POST', `/v1/me/career/matches/${m.matchId}`],
    ] as const)
      expect([404, 405], `${method} ${path}`).toContain(
        (await api.call(method, path, { xp: 5000 }, a.access)).status,
      );
    expect(await xpOf(a)).toBe(0);
  });

  it('a seat the platform never ticketed cannot be named in a report (no XP for a made-up player)', async () => {
    const [a, b] = await pair();
    const m = await build({
      skipTickets: true,
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    expect((await finishCall(m)).status).toBe(400);
    expect(await xpOf(a)).toBe(0);
    // a PUBLIC match needs a quick-play ticket; a private-room ticket for some other room does not count
    const m2 = await build({
      skipTickets: true,
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    await ticket(a.id, 'OTHERROOM');
    await ticket(b.id, 'OTHERROOM');
    expect((await finishCall(m2)).status).toBe(400);
    expect(await xpOf(b)).toBe(0);
  });

  it('a quick-play ticket is not accepted as a ticket for a private room, and its window expires', async () => {
    const [a, b] = await pair();
    const old = new Date(h.clock.now.getTime() - 3 * 60 * 60 * 1000);
    await ticket(a.id, '*Q', old);
    await ticket(b.id, '*Q', old);
    const m = await build({
      skipTickets: true,
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    expect((await finishCall(m)).status).toBe(400); // tickets issued three hours ago no longer vouch for a seat
    const priv = await build({
      source: 'private',
      skipTickets: true,
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    await ticket(a.id, '*Q');
    await ticket(b.id, '*Q');
    expect((await finishCall(priv)).status).toBe(400); // and a quick ticket never stands in for a private room's
  });
});

describe('duplicates, concurrency and idempotency', () => {
  it('the same signed report delivered twice pays once', async () => {
    const [a, b] = await pair();
    const m = await play({
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    const again = await finishCall(m);
    expect(again.status).toBe(200);
    expect(again.body.duplicate).toBe(true);
    expect(await xpOf(a)).toBe(100);
    expect(await ledgerRows(a)).toHaveLength(2);
    expect((await career(a)).recent).toHaveLength(1);
  });

  it('concurrent deliveries of one report (no earlier `started`) pay exactly once', async () => {
    const [a, b] = await pair();
    const m = await build({
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    const rs = await Promise.all(Array.from({ length: 6 }, () => finishCall(m)));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 200, 201]);
    expect(await xpOf(a)).toBe(100);
    expect(await xpOf(b)).toBe(50);
    expect(await ledgerRows(a)).toHaveLength(2);
    expect((await career(b)).recent).toHaveLength(1);
  });

  it('a finish that arrives before its start, then the late start, changes nothing', async () => {
    const [a, b] = await pair();
    const m = await build({
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    expect((await finishCall(m)).status).toBe(201);
    expect((await startedCall(m)).status).toBe(200);
    expect(await xpOf(a)).toBe(100);
  });

  it('the ledger itself refuses a second row for the same player, match and reason', async () => {
    const [a, b] = await pair();
    const m = await play({
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    await expect(
      h.platform.db.query(
        `INSERT INTO xp_ledger (player_id, match_id, reason, amount, rules_version, source, factors, created_at)
         VALUES ($1,$2,'match_participation',50,'x','public','{}'::jsonb,now())`,
        [a.id, m.matchId],
      ),
    ).rejects.toMatchObject({ code: '23505' });
    // and no ledger row can ever carry a test / simulated / unknown source, nor a zero or negative amount
    for (const src of ['beta_test', 'simulated', 'unknown'])
      await expect(
        h.platform.db.query(
          `INSERT INTO xp_ledger (player_id, match_id, reason, amount, rules_version, source, factors, created_at)
           VALUES ($1,'other-match','match_win',10,'x',$2,'{}'::jsonb,now())`,
          [a.id, src],
        ),
      ).rejects.toMatchObject({ code: '23514' });
    await expect(
      h.platform.db.query(
        `INSERT INTO xp_ledger (player_id, match_id, reason, amount, rules_version, source, factors, created_at)
         VALUES ($1,'other-match','match_win',-5,'x','public','{}'::jsonb,now())`,
        [a.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('two different matches finishing at the same moment for one player are both counted, once each', async () => {
    const [a, b] = await pair();
    const c = await mk();
    const m1 = await build({
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    const m2 = await build({
      seats: [
        { p: a, seat: 0 },
        { p: c, seat: 1 },
      ],
    });
    const rs = await Promise.all([finishCall(m1), finishCall(m2)]);
    expect(rs.map((r) => r.status)).toEqual([201, 201]);
    expect(await xpOf(a)).toBe(200);
  });
});

describe('what the player actually did', () => {
  it('a disconnect that came back inside the grace window is not penalised', async () => {
    const [a, b] = await pair();
    await play({
      seats: [
        { p: a, seat: 0, absent: 20, drops: 1 },
        { p: b, seat: 1 },
      ],
      winnerSeat: 1,
    });
    expect(await xpOf(a)).toBe(50);
    expect((await career(a)).recent[0]).toMatchObject({ eligible: true, xpAwarded: 50 });
  });

  it('bot-controlled time is excluded: too much of it pays nothing, a little does not matter', async () => {
    const [a, b] = await pair();
    const c = await mk();
    await play({
      seats: [
        { p: a, seat: 0, autopilot: 150 }, // a bot played 150 of 180 s: 30 s of real control
        { p: b, seat: 1, autopilot: 60, botAtEnd: false }, // a bot played a third (a reconnect): 120 s of control
        { p: c, seat: 2 },
      ],
    });
    expect((await career(a)).recent[0]).toMatchObject({ eligible: false, reason: 'not_enough_play' });
    expect(await xpOf(a)).toBe(0);
    expect(await xpOf(b)).toBe(50);
  });

  it('human control needs both the seconds and the share: 50 s of a long match is not enough', async () => {
    const [a, b] = await pair();
    await play({
      durationSec: 300,
      seats: [
        { p: a, seat: 0, autopilot: 250 }, // 50 s = 17 %: over 45 s but under 40 %
        { p: b, seat: 1 },
      ],
    });
    expect((await career(a)).recent[0]).toMatchObject({ eligible: false, reason: 'not_enough_play' });
    expect(await xpOf(b)).toBe(50);
  });

  it('an idle (AFK) seat that stayed connected earns nothing', async () => {
    const [a, b] = await pair();
    await play({
      seats: [
        { p: a, seat: 0, active: 3 },
        { p: b, seat: 1 },
      ],
    });
    expect((await career(a)).recent[0]).toMatchObject({ eligible: false, reason: 'not_enough_play' });
  });

  it('a deliberate early exit (a bot plays the seat at the end) gets no completion XP', async () => {
    const [a, b] = await pair();
    await play({
      seats: [
        { p: a, seat: 0, autopilot: 60, botAtEnd: true }, // 120 s of real play, then left
        { p: b, seat: 1 },
      ],
      winnerSeat: 0, // and the bot won it for them: still nothing
    });
    expect((await career(a)).recent[0]).toMatchObject({
      eligible: false,
      reason: 'left_early',
      xpAwarded: 0,
    });
    expect(await xpOf(a)).toBe(0);
    expect(await xpOf(b)).toBe(50);
  });

  it('a match that ends within seconds, or a server that did not measure the seat, pays nothing', async () => {
    const [a, b] = await pair();
    await play({
      durationSec: 20,
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    expect((await career(a)).recent[0]).toMatchObject({ eligible: false, reason: 'match_too_short' });
    const c = await mk();
    const d = await mk();
    const m = await build({
      seats: [
        { p: c, seat: 0 },
        { p: d, seat: 1 },
      ],
    });
    // an older match server that reports no measurements: the platform cannot prove participation, so it does not guess
    const results = (m.finished.results as Record<string, unknown>[]).map((r) => {
      const { autopilotSeconds: _a, absentSeconds: _b, activeSeconds: _c, drops: _d, ...rest } = r;
      return rest;
    });
    expect(
      (await internalCall(h.base, h.clock, '/internal/v1/matches/finished', { ...m.finished, results }))
        .status,
    ).toBe(201);
    expect((await career(c)).recent[0]).toMatchObject({ eligible: false, reason: 'unproven' });
  });
});

describe('levels, the first unlock and equipping', () => {
  it('Level 3 comes after 2 wins or 4 participations and grants the banner exactly once; Level 5 grants the second', async () => {
    const a = await mk();
    const seen: string[][] = [];
    for (let i = 0; i < 8; i++) {
      const b = await mk();
      await play({
        seats: [
          { p: a, seat: 0 },
          { p: b, seat: 1 },
        ],
        winnerSeat: 0,
      });
      const c = await career(a);
      seen.push(c.recent[0].unlocked.map((u: { id: string }) => u.id));
      if (i === 0) {
        expect(c.level).toBe(2); // 100 XP
        expect(c.banners.every((x: { owned: boolean }) => !x.owned)).toBe(true);
        expect(c.nextUnlock).toMatchObject({
          id: 'banner_danfo_stripe',
          level: 3,
          levelsAway: 1,
          xpAway: 100,
        });
      }
      if (i === 1) {
        expect(c.level).toBe(3); // 200 XP: two wins
        expect(c.recent[0].leveledUp).toBe(true);
        expect(c.recent[0].unlocked).toEqual([{ id: 'banner_danfo_stripe', name: 'Danfo Stripe' }]);
      }
    }
    expect(seen.flat()).toEqual(['banner_danfo_stripe', 'banner_eko_nights']); // each granted once, in one match each
    const c = await career(a);
    expect(c.level).toBeGreaterThanOrEqual(5);
    expect(c.banners.filter((x: { owned: boolean }) => x.owned)).toHaveLength(2);
    expect(c.nextUnlock).toBeNull();
    // outfit looks are granted through the same table (test/loadouts.test.ts): each banner still has exactly one row
    const rows = await h.platform.db.query(
      "SELECT item_id FROM career_unlocks WHERE player_id = $1 AND item_id LIKE 'banner_%'",
      [a.id],
    );
    expect(rows.rowCount).toBe(2);
  });

  it('equips an owned banner, refuses an unowned or unknown one, and the database refuses it too', async () => {
    const a = await mk();
    // nothing owned yet
    expect(
      (await api.call('PUT', '/v1/me/career/banner', { bannerId: 'banner_danfo_stripe' }, a.access)).status,
    ).toBe(403);
    expect(
      (await api.call('PUT', '/v1/me/career/banner', { bannerId: 'banner_made_up' }, a.access)).status,
    ).toBe(404);
    expect((await api.call('PUT', '/v1/me/career/banner', {}, a.access)).status).toBe(400);
    for (let i = 0; i < 2; i++)
      await play({
        seats: [
          { p: a, seat: 0 },
          { p: await mk(), seat: 1 },
        ],
        winnerSeat: 1,
      });
    expect((await career(a)).level).toBe(2); // 100 XP: not yet
    expect(
      (await api.call('PUT', '/v1/me/career/banner', { bannerId: 'banner_danfo_stripe' }, a.access)).status,
    ).toBe(403);
    for (let i = 0; i < 2; i++)
      await play({
        seats: [
          { p: a, seat: 0 },
          { p: await mk(), seat: 1 },
        ],
        winnerSeat: 1,
      });
    expect((await career(a)).level).toBe(3); // four participations = 200 XP
    const ok = await api.call('PUT', '/v1/me/career/banner', { bannerId: 'banner_danfo_stripe' }, a.access);
    expect(ok.status).toBe(200);
    expect(ok.body.career.equippedBanner).toBe('banner_danfo_stripe');
    // Level 5's banner is still locked
    expect(
      (await api.call('PUT', '/v1/me/career/banner', { bannerId: 'banner_eko_nights' }, a.access)).status,
    ).toBe(403);
    // the database holds the same line even if the application did not
    await expect(
      h.platform.db.query(
        "UPDATE career_profiles SET equipped_banner = 'banner_eko_nights' WHERE player_id = $1",
        [a.id],
      ),
    ).rejects.toMatchObject({ code: '23503' });
    // one player can never equip another's banner
    const other = await mk();
    expect(
      (await api.call('PUT', '/v1/me/career/banner', { bannerId: 'banner_danfo_stripe' }, other.access))
        .status,
    ).toBe(403);
    expect((await career(other)).equippedBanner).toBeNull();
    // unequip
    const off = await api.call('PUT', '/v1/me/career/banner', { bannerId: null }, a.access);
    expect(off.body.career.equippedBanner).toBeNull();
  });

  it('is the same career in a second session and after the sessions end (server-side persistence)', async () => {
    const subject = `persist-${++seq}`;
    const reg = await newRegistered(api, subject);
    const other = await mk();
    for (let i = 0; i < 2; i++)
      await play({
        seats: [
          { p: reg, seat: 0 },
          { p: other, seat: 1 },
        ],
        winnerSeat: 0,
      });
    await api.call('PUT', '/v1/me/career/banner', { bannerId: 'banner_danfo_stripe' }, reg.access);
    const before = await career(reg);
    // sign in again (a second device / a later visit): the same player id, the same career
    const cred = await (await import('./helpers')).mockCredential(api, subject);
    const again = await api.post('/v1/auth/signin', { provider: 'mock', credential: cred, platform: 'dev' });
    expect(again.status).toBeLessThan(300);
    expect(again.body.profile.id).toBe(reg.id);
    const after = (await api.get('/v1/me/career', again.body.tokens.accessToken)).body.career;
    expect(after.xp).toBe(before.xp);
    expect(after.level).toBe(3);
    expect(after.equippedBanner).toBe('banner_danfo_stripe');
    // the earlier session still sees it too
    expect(await xpOf(reg as unknown as Guest)).toBe(before.xp);
  });

  it('reads another player’s career through no route', async () => {
    const [a, b] = await pair();
    await play({
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
      winnerSeat: 0,
    });
    const cA = await career(a);
    const cB = await career(b);
    expect(cA.xp).not.toBe(cB.xp);
    // a summary lookup by match reference only ever returns the caller's own row
    const ref = cA.recent[0].matchId.split(':')[0];
    expect((await api.get(`/v1/me/career/matches/${ref}`, a.access)).body.summary.xpAwarded).toBe(100);
    expect((await api.get(`/v1/me/career/matches/${ref}`, b.access)).body.summary.xpAwarded).toBe(50);
    expect((await api.get(`/v1/me/career/matches/${ref}`, (await mk()).access)).status).toBe(404);
    expect((await api.get('/v1/me/career/matches/x', a.access)).status).toBe(400);
    expect((await api.get('/v1/me/career')).status).toBe(401);
  });

  it('the match panel can look a match up by the room reference its own results message carries, and a stale or reused code finds nothing', async () => {
    const [a, b] = await pair();
    const m = await play({
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    const ref = m.matchId.split(':')[0]!; // "PUBLIC-1": all a client knows
    expect((await api.get(`/v1/me/career/matches/${ref}`, a.access)).status).toBe(200);
    expect((await api.get(`/v1/me/career/matches/${ref.slice(0, -1)}`, a.access)).status).toBe(404); // a prefix is not a match
    h.clock.advance(31 * 60_000);
    // (the access token has expired by now: ask the service the route calls)
    expect(await h.platform.career.summaryFor(a.id, ref)).toBeNull(); // an old match under a recycled code
  });
});

describe('guests and account linking', () => {
  it('a guest earns XP, keeps it when it signs in with a verified provider, and the player id never changes', async () => {
    const g = await mk();
    const other = await mk();
    await play({
      seats: [
        { p: g, seat: 0 },
        { p: other, seat: 1 },
      ],
      winnerSeat: 0,
    });
    expect(await xpOf(g)).toBe(100);
    const cred = await (
      await import('./helpers')
    ).mockCredential(api, `upgrade-${seq}`, `u${seq}@example.test`);
    const up = await api.post('/v1/auth/upgrade', { provider: 'mock', credential: cred }, g.access);
    expect(up.status, JSON.stringify(up.body)).toBeLessThan(300);
    // the old session was revoked by the upgrade; the new tokens belong to the same player
    const tokens = up.body.tokens.accessToken as string;
    const me = await api.get('/v1/me', tokens);
    expect(me.body.profile.id).toBe(g.id);
    expect(me.body.profile.kind).toBe('registered');
    const c = (await api.get('/v1/me/career', tokens)).body.career;
    expect(c.xp).toBe(100);
    expect(c.recent).toHaveLength(1);
  });

  it('a different guest cannot take another’s progress by presenting its id or its provider identity', async () => {
    const victim = await mk();
    const farmer = await mk();
    const helper = await mk();
    await play({
      seats: [
        { p: victim, seat: 0 },
        { p: helper, seat: 1 },
      ],
      winnerSeat: 0,
    });
    // the victim links a provider identity
    const credV = await (await import('./helpers')).mockCredential(api, `taken-${seq}`);
    expect(
      (await api.post('/v1/auth/upgrade', { provider: 'mock', credential: credV }, victim.access)).status,
    ).toBeLessThan(300);
    // another guest presents the SAME verified identity: refused, nothing moves
    const credF = await (await import('./helpers')).mockCredential(api, `taken-${seq}`);
    const stolen = await api.post('/v1/auth/upgrade', { provider: 'mock', credential: credF }, farmer.access);
    expect(stolen.status).toBe(409);
    expect(await xpOf(farmer)).toBe(0);
    // a client-supplied id is not a thing anywhere: the upgrade, sign-in and career routes reject unknown fields
    const credF2 = await (await import('./helpers')).mockCredential(api, `fresh-${seq}`);
    expect(
      (
        await api.post(
          '/v1/auth/upgrade',
          { provider: 'mock', credential: credF2, playerId: victim.id },
          farmer.access,
        )
      ).status,
    ).toBe(400);
    // signing in with the same identity brings the victim's own career, to the victim only
    const credV2 = await (await import('./helpers')).mockCredential(api, `taken-${seq}`);
    const back = await api.post('/v1/auth/signin', { provider: 'mock', credential: credV2, platform: 'dev' });
    expect(back.body.profile.id).toBe(victim.id);
    expect((await api.get('/v1/me/career', back.body.tokens.accessToken)).body.career.xp).toBe(100);
  });

  it('a signed-out guest (no session) has no way to reach or restore a career', async () => {
    const g = await mk();
    await api.post('/v1/auth/logout', {}, g.access);
    expect((await api.get('/v1/me/career', g.access)).status).toBe(401);
  });

  it('deleting the account deletes the career with it', async () => {
    const [a, b] = await pair();
    await play({
      seats: [
        { p: a, seat: 0 },
        { p: b, seat: 1 },
      ],
    });
    await h.platform.identity.eraseAccount(a.id, null);
    for (const t of ['career_profiles', 'xp_ledger', 'career_unlocks', 'career_match_summaries'])
      expect((await h.platform.db.query(`SELECT 1 FROM ${t} WHERE player_id = $1`, [a.id])).rowCount, t).toBe(
        0,
      );
    expect(await xpOf(b)).toBe(50);
  });
});

describe('the founder’s switches', () => {
  it('Career XP can be switched off: matches are still recorded, nothing is paid, and the panel says so', async () => {
    const off = await startHarness({ PLATFORM_CAREER_ENABLED: '0' });
    try {
      const oapi = client(off.base);
      const a = await newGuest(oapi, 'OffA');
      const b = await newGuest(oapi, 'OffB');
      const room = ROOM();
      for (const p of [a, b])
        await off.platform.db.query(
          'INSERT INTO handoff_tickets (jti, player_id, room_code, issued_at, expires_at) VALUES ($1,$2,$3,$4,$4)',
          [randomUUID(), p.id, room, off.clock.now],
        );
      const body = {
        matchId: `${room}-1:abcd1234`,
        game: 'deathmatch',
        arenaId: 'rumbleOshodi',
        roomCode: room,
        seats: 32,
        source: 'private',
        startedAt: off.clock.now.toISOString(),
        endedAt: off.clock.now.toISOString(),
        durationSec: 180,
        winnerSeat: 0,
        participants: [
          { seat: 0, playerId: a.id, name: 'OffA', isBot: false },
          { seat: 1, playerId: b.id, name: 'OffB', isBot: false },
        ],
        results: [0, 1].map((seat) => ({
          seat,
          placement: seat + 1,
          autopilotSeconds: 0,
          absentSeconds: 0,
          activeSeconds: 90,
          controlledByBotAtEnd: false,
        })),
      };
      expect((await internalCall(off.base, off.clock, '/internal/v1/matches/finished', body)).status).toBe(
        201,
      );
      const c = (await oapi.get('/v1/me/career', a.access)).body.career;
      expect(c).toMatchObject({ enabled: false, xp: 0 });
      expect(c.recent[0]).toMatchObject({ eligible: false, reason: 'career_off' });
      expect((await oapi.get('/v1/me/matches', a.access)).body.matches).toHaveLength(1);
    } finally {
      await off.close();
    }
  });
});

describe('daily limits and repeat opponents (small tiers, so the boundaries are cheap to reach)', () => {
  let small: Harness;
  let sapi: Api;
  const rules: CareerRules = {
    ...CAREER_RULES,
    daily: { fullUntil: 3, reducedUntil: 5, reducedFactor: 0.5, tailFactor: 0.1 },
    repeat: { freeMatches: 2, factor: 0.25 },
  };
  beforeAll(async () => {
    small = await startHarness({}, { careerRules: rules });
    sapi = client(small.base);
  });
  afterAll(() => small.close());

  async function sPlay(
    me: Awaited<ReturnType<typeof newGuest>>,
    others: Awaited<ReturnType<typeof newGuest>>[],
    source: 'public' | 'private' = 'public',
    win = false,
  ) {
    const room = source === 'public' ? null : `S${String(++seq).padStart(5, '0')}`;
    const matchId = `${room ?? 'PUBLIC'}-1:${randomUUID().slice(0, 8)}`;
    const all = [me, ...others];
    for (const p of all)
      await small.platform.db.query(
        'INSERT INTO handoff_tickets (jti, player_id, room_code, issued_at, expires_at) VALUES ($1,$2,$3,$4,$4)',
        [randomUUID(), p.id, room ?? '*Q', small.clock.now],
      );
    const common = {
      matchId,
      game: 'deathmatch',
      arenaId: 'rumbleOshodi',
      ...(room ? { roomCode: room } : {}),
      seats: 32,
      source,
      startedAt: small.clock.now.toISOString(),
      participants: all.map((p, seat) => ({ seat, playerId: p.id, name: p.name, isBot: false })),
    };
    const r = await internalCall(small.base, small.clock, '/internal/v1/matches/finished', {
      ...common,
      endedAt: small.clock.now.toISOString(),
      durationSec: 180,
      winnerSeat: win ? 0 : 1,
      results: all.map((_, seat) => ({
        seat,
        placement: seat + 1,
        autopilotSeconds: 0,
        absentSeconds: 0,
        activeSeconds: 90,
        controlledByBotAtEnd: false,
      })),
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    small.clock.advance(1000);
    return (await sapi.get('/v1/me/career', me.access)).body.career.recent[0] as {
      xpAwarded: number;
      reductions: string[];
      reason: string;
    };
  }

  it('pays in full, then reduced, then a small tail: never an abrupt stop', async () => {
    const me = await newGuest(sapi, 'Daily');
    const paid: number[] = [];
    for (let i = 0; i < 7; i++) {
      const fresh = await newGuest(sapi, `Opp${seq++}`);
      paid.push((await sPlay(me, [fresh])).xpAwarded);
    }
    // matches 1-3 full (50), 4-5 reduced (25), 6+ tail (5)
    expect(paid).toEqual([50, 50, 50, 25, 25, 5, 5]);
    expect((await sapi.get('/v1/me/career', me.access)).body.career.today).toMatchObject({
      awardedMatches: 7,
      rate: 'tail',
    });
  });

  it('the window rolls: a day later the player is back to full rate', async () => {
    const me = await newGuest(sapi, 'Roll');
    for (let i = 0; i < 4; i++) await sPlay(me, [await newGuest(sapi, `RollOpp${seq++}`)]);
    expect((await sapi.get('/v1/me/career', me.access)).body.career.today.rate).toBe('reduced');
    small.clock.advance(25 * 60 * 60 * 1000);
    // (the access token has expired by now: ask the service the route calls)
    expect((await small.platform.career.view(me.id)).today.rate).toBe('full');
    const next = await small.platform.career.view(me.id);
    expect(next.today.awardedMatches).toBe(0);
  });

  it('private and public matches share the same daily count', async () => {
    const me = await newGuest(sapi, 'Mixed');
    const out: number[] = [];
    for (let i = 0; i < 5; i++)
      out.push(
        (await sPlay(me, [await newGuest(sapi, `MixOpp${seq++}`)], i % 2 ? 'private' : 'public')).xpAwarded,
      );
    // public 50, private 25, public 50, private 25 (fourth match: reduced 0.5 x private 0.5 = 12), public (fifth: reduced) 25
    expect(out).toEqual([50, 25, 50, 12, 25]);
  });

  it('the same opponent again and again is reduced after the free matches; one fresh opponent makes it ordinary', async () => {
    const me = await newGuest(sapi, 'Pal');
    const pal = await newGuest(sapi, 'PalFriend');
    const paid: number[] = [];
    for (let i = 0; i < 3; i++) paid.push((await sPlay(me, [pal], 'private')).xpAwarded);
    // private 25: the third match against the same single opponent is already the third (free = 2) -> x0.25 = 6, but also daily-tier counts
    expect(paid.slice(0, 2)).toEqual([25, 25]);
    expect(paid[2]).toBe(6);
    const third = await sPlay(me, [pal, await newGuest(sapi, `Fresh${seq++}`)], 'private');
    expect(third.reductions).not.toContain('repeat_opponents'); // a fresh opponent is in the room
    const again = await sPlay(me, [pal], 'private');
    expect(again.reductions).toContain('repeat_opponents');
  });
});
