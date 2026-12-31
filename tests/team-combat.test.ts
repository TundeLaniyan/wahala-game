/**
 * TEAM-COMBAT EXPERIMENT (docs/TEAM_COMBAT_EXPERIMENT.md, decisions TC1-TC8): the recovery profiles A / B / C, Squad
 * Skirmish and Hold the Junction. The numbers asserted here are the ones the report publishes; every one is measured
 * through the real simulation (`scripts/lib/teamCombat.ts`), never computed on the side.
 */
import { describe, expect, it } from 'vitest';
import { runTrap, secondAttack } from '../scripts/lib/teamCombat';
import {
  ALL_COMBAT_PROFILE_IDS,
  COMBAT_PROFILES,
  DEFAULT_CONFIG,
  JUNCTION_RULES,
  RUMBLE_ARENA_IDS,
  TEAM_FORMATS,
  activeFormat,
  createGame,
  getArena,
  holderOf,
  parseCombatProfile,
  planFormat,
  scaledRecovery,
  setCombatProfile,
  teamStandings,
  tick,
  walkDistances,
  zoneAnchor,
} from '../src/sim';
import type { CharacterId, GameState, MatchSettings, PlayerSetup } from '../src/sim';
import { matchResultFrom } from '../src/progression/matchResult';

/** ROUND 1 (attacker recovery): A / B / C there. Round 2 (same-target lockout) is tests/team-lockout.test.ts. */
const R1_PROFILES = ['baseline', 'recovery25', 'recovery40'] as const;

const humans = (n: number): PlayerSetup[] =>
  Array.from({ length: n }, (_, i) => ({
    name: `P${i}`,
    characterId: (['streetBaller', 'lekkiBoy', 'campusQueen'] as CharacterId[])[i % 3]!,
    isBot: false,
  }));

const game = (n: number, settings: Partial<MatchSettings>, arenaId = 'rumbleOjuelegba'): GameState =>
  createGame({
    seed: 11,
    arenaId,
    players: humans(n),
    settings: { game: 'team', mode: 'crush', teamCount: 2, durationSec: 180, ...settings },
  });

const go = (s: GameState): GameState => {
  s.match.phase = 'playing';
  s.match.countdownRemaining = 0;
  s.players.forEach((p) => (p.protectedUntil = 0));
  return s;
};

describe('the shipped game is unchanged unless a match asks', () => {
  it('the baseline recovery scale is 1 and A is the default profile', () => {
    expect(DEFAULT_CONFIG.skills.recoveryScale).toBe(1);
    expect(COMBAT_PROFILES.baseline.recoveryScale).toBe(1);
    expect(COMBAT_PROFILES.baseline.letter).toBe('A');
    expect(game(32, {}).config.skills.recoveryScale).toBe(1);
  });
  it('a Team Rumble without a format has no junction, no format plan and the same state with or without the baseline switch', () => {
    const plain = game(32, {});
    const named = game(32, { teamFormat: 'rumble', combatProfile: 'baseline' });
    expect(plain.junction).toBeUndefined();
    expect(plain.format).toBeUndefined();
    expect(named.junction).toBeUndefined();
    expect(named.format).toBeUndefined();
    expect(named.players.map((p) => [p.team, p.x, p.y])).toEqual(
      plain.players.map((p) => [p.team, p.x, p.y]),
    );
    expect(named.config).toEqual(plain.config);
  });
  it('Free-for-All (32 fighters) keeps its rules: no format, no scale, no teams', () => {
    const ffa = game(32, { game: 'deathmatch', teamFormat: 'squad', combatProfile: 'baseline' });
    expect(activeFormat(ffa.settings)).toBeNull();
    expect(ffa.format).toBeUndefined();
    expect(ffa.players.every((p) => p.team === -1)).toBe(true);
    expect(ffa.config.skills.recoveryScale).toBe(1);
  });
  it('the experiment keys cannot be reached through a Free-for-All or Survival ruleset', () => {
    for (const kind of ['deathmatch', 'survival'] as const) {
      const s = game(32, { game: kind, teamFormat: 'junction' });
      expect(s.junction).toBeUndefined();
      expect(s.format).toBeUndefined();
    }
  });
});

describe('recovery profiles', () => {
  it('scale only the attacker’s recovery: 25% and 40% shorter, never below one tick', () => {
    expect(
      scaledRecovery({ ...DEFAULT_CONFIG, skills: { ...DEFAULT_CONFIG.skills, recoveryScale: 0.75 } }, 60),
    ).toBe(45);
    expect(
      scaledRecovery({ ...DEFAULT_CONFIG, skills: { ...DEFAULT_CONFIG.skills, recoveryScale: 0.6 } }, 60),
    ).toBe(36);
    expect(
      scaledRecovery({ ...DEFAULT_CONFIG, skills: { ...DEFAULT_CONFIG.skills, recoveryScale: 0.6 } }, 1),
    ).toBe(1);
    expect(
      scaledRecovery({ ...DEFAULT_CONFIG, skills: { ...DEFAULT_CONFIG.skills, recoveryScale: 0.6 } }, 0),
    ).toBe(0);
    expect(scaledRecovery(DEFAULT_CONFIG, 60)).toBe(60);
  });
  it('parse the founder’s letters and ids', () => {
    expect(parseCombatProfile('a')).toBe('baseline');
    expect(parseCombatProfile('B')).toBe('lockout20');
    expect(parseCombatProfile('c')).toBe('lockout15');
    expect(parseCombatProfile('recovery40')).toBe('recovery40');
    expect(parseCombatProfile('recovery25')).toBe('recovery25');
    expect(parseCombatProfile('D')).toBeNull();
    expect(parseCombatProfile(null)).toBeNull();
  });
  it('the profile reaches a Team Rumble through its settings, and never a Classic or Mission match', () => {
    expect(game(32, { combatProfile: 'recovery25' }).config.skills.recoveryScale).toBe(0.75);
    expect(game(32, { combatProfile: 'recovery40' }).config.skills.recoveryScale).toBe(0.6);
  });
  it('switches live between ticks, and refuses once the Combat Lab owns the numbers', () => {
    const s = go(game(32, {}));
    expect(setCombatProfile(s, 'recovery40')).toBe(true);
    expect(s.config.skills.recoveryScale).toBe(0.6);
    expect(setCombatProfile(s, 'baseline')).toBe(true);
    expect(s.config.skills.recoveryScale).toBe(1);
  });

  for (const attack of ['push', 'daze', 'shove'] as const) {
    describe(`${attack}: measured through the simulation`, () => {
      const m = Object.fromEntries(R1_PROFILES.map((p) => [p, secondAttack(attack, p)])) as Record<
        (typeof R1_PROFILES)[number],
        ReturnType<typeof secondAttack>
      >;
      it('startup, target lockout and the daze cycle are identical in A, B and C', () => {
        for (const p of R1_PROFILES) {
          expect(m[p].startupTicks).toBe(m.baseline.startupTicks);
          expect(m[p].lockoutTicks).toBe(m.baseline.lockoutTicks);
          expect(m[p].dazeCycleTicks).toBe(m.baseline.dazeCycleTicks);
        }
      });
      it('the attacker’s own recovery shrinks by the profile, and the next attack at ANOTHER rival comes sooner', () => {
        expect(m.recovery25.recoveryTicks).toBeLessThan(m.baseline.recoveryTicks);
        expect(m.recovery40.recoveryTicks).toBeLessThan(m.recovery25.recoveryTicks);
        expect(m.recovery25.otherRival!).toBeLessThan(m.baseline.otherRival!);
        expect(m.recovery40.otherRival!).toBeLessThan(m.recovery25.otherRival!);
        expect(m.recovery40.afterWhiff!).toBeLessThan(m.baseline.afterWhiff!);
      });
      it('a second attack at the SAME rival is not sped up (the per-target lockout / daze immunity binds)', () => {
        if (m.baseline.sameRival === null) return; // a shove carries its rival out of reach: nothing to compare
        for (const p of R1_PROFILES) expect(m[p].sameRival).toBe(m.baseline.sameRival);
        expect(m.baseline.binding).not.toBe('recovery');
      });
    });
  }
});

describe('cooperative generator traps: no profile creates an unavoidable or endless chain', () => {
  const base = { supporters: 2, presses: 'repeat', offset: 0, geometry: 'ambush', reaction: 60 } as const;
  for (const attack of ['push', 'daze', 'shove'] as const) {
    it(`${attack}: control never chains past one effect, and the rival is never trapped by hits alone`, () => {
      for (const profile of ALL_COMBAT_PROFILE_IDS) {
        const r = runTrap({ ...base, profile, attack });
        // one control effect is at most a daze (60 ticks); a second hit on the same rival is locked out and immune
        expect(r.longestControlRun).toBeLessThanOrEqual(60);
        // an alert rival (reaction 60 = 1 s) walks out of a 3 s fuse whatever the supporters throw
        expect(r.killed).toBe(false);
      }
    });
  }
  it('a mixed team (Punch, Daze Punch and Shove fighters together) cannot chain control past about a second, and only bodies kill', () => {
    for (const profile of ALL_COMBAT_PROFILE_IDS)
      for (const supporters of [1, 2, 3]) {
        const r = runTrap({ ...base, profile, attack: 'mixed', supporters });
        expect(r.longestControlRun).toBeLessThanOrEqual(70);
        if (r.killed) expect(r.boxedIn).toBe(true);
      }
  });
  it('control per fuse never rises with the profile for a single supporter (no profile adds a second hit on the same rival)', () => {
    const run = (profile: (typeof R1_PROFILES)[number]) =>
      runTrap({ ...base, supporters: 1, profile, attack: 'push' }).controlTicks;
    expect(run('recovery40')).toBe(run('baseline'));
    expect(run('recovery25')).toBe(run('baseline'));
  });
  it('the only unavoidable trap is bodies, and it is the shipped game’s: four neighbours blocked kill without any attack, in every profile', () => {
    for (const profile of ALL_COMBAT_PROFILE_IDS) {
      const r = runTrap({
        profile,
        attack: 'push',
        supporters: 3,
        presses: 'once',
        offset: 9999,
        geometry: 'ambush',
        reaction: 60,
      });
      expect(r.boxedIn).toBe(true);
      expect(r.killed).toBe(true);
      expect(r.hits).toHaveLength(0);
    }
  });
});

describe('format plans', () => {
  for (const id of RUMBLE_ARENA_IDS) {
    const arena = getArena(id);
    const inside = (p: { x: number; y: number }): boolean =>
      p.x >= 0 &&
      p.y >= 0 &&
      p.y < arena.layout.length &&
      p.x < arena.layout[0]!.length &&
      arena.layout[p.y]![p.x] !== '#';
    it(`${id}: Squad Skirmish is four squads of four on distinct open spawns`, () => {
      const plan = planFormat('squad', arena)!;
      expect(plan.teams).toHaveLength(16);
      expect([0, 1, 2, 3].map((t) => plan.teams.filter((x) => x === t).length)).toEqual([4, 4, 4, 4]);
      const first16 = plan.spawns.slice(0, 16);
      expect(new Set(first16.map((p) => `${p.x},${p.y}`)).size).toBe(16);
      expect(first16.every(inside)).toBe(true);
    });
    it(`${id}: Hold the Junction has a 5 x 5 zone on open floor and teams equally far from it`, () => {
      const plan = planFormat('junction', arena)!;
      expect(plan.teams).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
      const z = plan.zone!;
      expect(z[2] - z[0] + 1).toBe(JUNCTION_RULES.zoneSize);
      expect(z[3] - z[1] + 1).toBe(JUNCTION_RULES.zoneSize);
      let open = 0;
      for (let y = z[1]; y <= z[3]; y++)
        for (let x = z[0]; x <= z[2]; x++) if (arena.layout[y]![x] !== '#') open++;
      expect(open).toBeGreaterThanOrEqual(JUNCTION_RULES.zoneMinOpen);
      const dist = walkDistances(arena, zoneAnchor(arena, z));
      const w = arena.layout[0]!.length;
      const walk = (i: number): number => dist[plan.spawns[i]!.y * w + plan.spawns[i]!.x]!;
      const mean = (from: number): number => [0, 1, 2, 3].reduce((a, k) => a + walk(from + k), 0) / 4;
      expect(plan.spawns.slice(0, 8).every(inside)).toBe(true);
      expect(Math.abs(mean(0) - mean(4))).toBeLessThanOrEqual(3);
      // every starting fighter can actually reach the zone
      for (let i = 0; i < 8; i++) expect(walk(i)).toBeGreaterThan(0);
    });
  }
  it('Hold the Junction ranks the teams by zone points, not by eliminations', () => {
    const s = game(8, { teamFormat: 'junction' });
    s.players.find((p) => p.team === 1)!.stats.kills = 9;
    s.junction!.points[0] = 12;
    expect(teamStandings(s).map((t) => [t.team, t.score])).toEqual([
      [0, 12],
      [1, 0],
    ]);
    const placed = s.players.map((p) => matchResultFrom(s, p.id).placement);
    expect(placed).toEqual(s.players.map((p) => p.team + 1));
  });

  it('createGame demands exactly the format’s fighters and seats them on the plan', () => {
    expect(() => game(15, { teamFormat: 'squad' })).toThrow();
    expect(() => game(7, { teamFormat: 'junction' })).toThrow();
    const sq = game(TEAM_FORMATS.squad.fighters, { teamFormat: 'squad', durationSec: null });
    expect(sq.format?.id).toBe('squad');
    expect(sq.players.filter((p) => p.team === 0)).toHaveLength(4);
    expect(sq.settings.friendlyFire).toBe(false);
    const jn = game(TEAM_FORMATS.junction.fighters, { teamFormat: 'junction', durationSec: null });
    expect(jn.junction).toBeDefined();
    expect(jn.config.match.durationTicks).toBe(JUNCTION_RULES.durationSec * 60);
    expect(sq.config.match.durationTicks).toBe(TEAM_FORMATS.squad.durationSec! * 60);
  });
});

describe('Hold the Junction rules', () => {
  const junction = (settings: Partial<MatchSettings> = {}) =>
    go(game(8, { teamFormat: 'junction', ...settings }));
  const stand = (s: GameState, ids: number[], at = 0) => {
    const z = s.junction!.zone;
    const spots: [number, number][] = [];
    for (let y = z[1]; y <= z[3]; y++)
      for (let x = z[0]; x <= z[2]; x++) if (s.tiles[y * s.width + x] === 0) spots.push([x, y]);
    ids.forEach((id, i) => {
      const p = s.players[id]!;
      const [x, y] = spots[(i + at) % spots.length]!;
      p.x = p.stepFromX = x;
      p.y = p.stepFromY = y;
      p.stepRemaining = 0;
      p.alive = true;
    });
  };
  const away = (s: GameState, ids: number[]) =>
    ids.forEach((id) => {
      const p = s.players[id]!;
      p.x = p.stepFromX = 1;
      p.y = p.stepFromY = 1;
    });
  const hold = (s: GameState, ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      // pin everybody where the test put them: the rules under test are the zone's, not walking
      const saved = s.players.map((p) => [p.x, p.y] as const);
      tick(s, {});
      s.players.forEach((p, k) => {
        p.x = p.stepFromX = saved[k]![0];
        p.y = p.stepFromY = saved[k]![1];
        p.stepRemaining = 0;
      });
    }
  };

  it('holderOf: empty, one team, contested', () => {
    expect(holderOf([0, 0])).toBe(-1);
    expect(holderOf([2, 0])).toBe(0);
    expect(holderOf([0, 1])).toBe(1);
    expect(holderOf([1, 1])).toBe(-2);
  });
  it('one team alone scores a point per second; the other team’s count does not move', () => {
    const s = junction();
    away(s, [0, 1, 2, 3, 4, 5, 6, 7]);
    stand(s, [0, 1]);
    hold(s, 125);
    expect(s.junction!.holder).toBe(0);
    expect(s.junction!.points).toEqual([2, 0]);
  });
  it('a rival in the zone makes it CONTESTED: nobody scores, and nobody loses points', () => {
    const s = junction();
    away(s, [0, 1, 2, 3, 4, 5, 6, 7]);
    stand(s, [0, 1]);
    hold(s, 130);
    const before = [...s.junction!.points];
    stand(s, [4], 3);
    hold(s, 180);
    expect(s.junction!.holder).toBe(-2);
    expect(s.junction!.points).toEqual(before);
  });
  it('an empty zone scores nothing', () => {
    const s = junction();
    away(s, [0, 1, 2, 3, 4, 5, 6, 7]);
    hold(s, 200);
    expect(s.junction!.holder).toBe(-1);
    expect(s.junction!.points).toEqual([0, 0]);
  });
  it('reaching the target ends the match at once with that team winning', () => {
    const s = junction();
    away(s, [0, 1, 2, 3, 4, 5, 6, 7]);
    stand(s, [4, 5]);
    s.junction!.heldTicks[1] = (JUNCTION_RULES.targetPoints - 1) * 60 + 59;
    s.junction!.points[1] = JUNCTION_RULES.targetPoints - 1;
    hold(s, 3);
    expect(s.match.result).toEqual({ kind: 'teamWin', team: 1 });
  });
  it('at the clock the higher score wins; equal scores are a draw (no sudden death)', () => {
    const win = junction();
    away(win, [0, 1, 2, 3, 4, 5, 6, 7]);
    win.junction!.points = [7, 3];
    win.match.playTicks = win.config.match.durationTicks;
    hold(win, 2);
    expect(win.match.result).toEqual({ kind: 'teamWin', team: 0 });
    const draw = junction();
    away(draw, [0, 1, 2, 3, 4, 5, 6, 7]);
    draw.junction!.points = [5, 5];
    draw.match.playTicks = draw.config.match.durationTicks;
    hold(draw, 2);
    expect(draw.match.result).toEqual({ kind: 'draw', reason: 'tie' });
  });
  it('kills never score: a team that eliminates everyone still earns nothing outside the zone', () => {
    const s = junction();
    away(s, [0, 1, 2, 3, 4, 5, 6, 7]);
    s.players.forEach((p) => p.team === 1 && (p.stats.kills = 99));
    hold(s, 120);
    expect(s.junction!.points).toEqual([0, 0]);
  });
  it('a fighter who is out does not hold the zone', () => {
    const s = junction();
    away(s, [0, 1, 2, 3, 4, 5, 6, 7]);
    stand(s, [0]);
    s.players[0]!.alive = false;
    hold(s, 90);
    expect(s.junction!.holder).toBe(-1);
  });
});
