/**
 * SQUAD SKIRMISH and HOLD THE JUNCTION over real WebSockets (decisions RC2, RC3): the host picks the mode in a private room, the server
 * builds it with its own lockout, every client rebuilds the same rules, and the same room plays a second match.
 */
import { describe, expect, it } from 'vitest';
import { MSG } from '../../src/net/protocol';
import { createGame } from '../../src/sim';
import { MATCH_END_BUDGET_MS, TestContext, create, joinById, matchOf, playRandomly, until } from './helpers';
import type { TestPlayer } from './helpers';

const cases = [
  { teamFormat: 'squad' as const, fighters: 16, teams: 4, clock: 180 },
  { teamFormat: 'junction' as const, fighters: 8, teams: 2, clock: 240 },
];

// 20 s: long enough for a kill, so a match does not end 0-0 and go through the whole of Sudden Death
describe.each(['balanced', 'baseline'] as const)(
  'team modes over real sockets, lockout %s',
  (teamLockout) => {
    const ctx = new TestContext({ teamLockout });

    it.each(cases)('$teamFormat: two humans, bots to $fighters, a result, and a rematch', async (c) => {
      const host = ctx.track(await create(ctx.server, 'Ada', { private: true, durationSec: 20 }));
      const code = host.room.roomId;
      const guest = ctx.track(await joinById(ctx.server, code, 'Bayo'));
      const all: TestPlayer[] = [host, guest];
      await until('both in', () => all.every((p) => p.lobby?.members.length === 2));
      guest.room.send(MSG.settings, { game: 'team', teamFormat: c.teamFormat });
      await until('a guest is refused', () => guest.notices.some((n) => n.code === 'not_host'));
      host.room.send(MSG.settings, { game: 'team', teamFormat: c.teamFormat });
      // the mode brings its own clock; the host shortens it here so the test can play two whole matches
      await until('the mode clock', () => host.lobby?.settings.durationSec === c.clock);
      host.room.send(MSG.settings, { durationSec: 20 });
      await until('everybody sees the mode', () =>
        all.every(
          (p) => p.lobby?.settings.teamFormat === c.teamFormat && p.lobby.settings.durationSec === 20,
        ),
      );
      expect(guest.lobby!.botsToFill).toBe(c.fighters - 2);

      const matches = (p: TestPlayer): number =>
        new Set(p.welcomes.flatMap((w) => (w.descriptor ? [w.descriptor.matchId] : []))).size;
      for (let n = 1; n <= 2; n++) {
        host.room.send(MSG.start);
        await until(`match ${n}`, () => all.every((p) => matches(p) === n && p.keyframes >= n));
        const d = guest.welcomes.at(-1)!.descriptor!;
        expect(d.players).toHaveLength(c.fighters);
        expect(new Set(d.players.map((p) => p.team)).size).toBe(c.teams);
        const profile = teamLockout === 'balanced' ? 'lockout20' : 'baseline';
        expect(d.settings).toMatchObject({
          game: 'team',
          teamFormat: c.teamFormat,
          combatProfile: profile,
          friendlyFire: false,
        });
        // the rules a client rebuilds from the descriptor are the server's
        const mine = createGame({ seed: 1, arenaId: d.arenaId, players: d.players, settings: d.settings });
        const push = mine.config.skills.attacks.push.targetLockoutTicks;
        expect(push).toBe(teamLockout === 'balanced' ? 120 : 180);
        expect(matchOf(code).state.config.skills.attacks.push.targetLockoutTicks).toBe(push);
        if (teamLockout === 'baseline') return; // the rollback changes the rules only; the full loop is proved above
        const stop = all.map((p) => playRandomly(p));
        await until(`results ${n}`, () => all.every((p) => p.results.length === n), MATCH_END_BUDGET_MS);
        stop.forEach((s) => s());
        const r = host.results.at(-1)!;
        expect(r).toEqual(guest.results.at(-1));
        expect(r.players).toHaveLength(c.fighters);
        expect(r.winnerSeat).toBeNull();
        if (!r.draw) expect(r.winnerTeam).toBeLessThan(c.teams);
        host.room.send(MSG.rematch);
        await until('back in the lobby', () => all.every((p) => p.lobby?.phase === 'lobby'));
      }
    });
  },
);
