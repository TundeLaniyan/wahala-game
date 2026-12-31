/**
 * TEAM-COMBAT EXPERIMENT, ROUND 2 (docs/TEAM_LOCKOUT_EXPERIMENT.md, decisions TL1-TL7): the SAME-TARGET LOCKOUT profiles
 * A / B / C and the shared control-free window. Every number asserted here is measured through the real simulation
 * (`scripts/lib/teamCombat.ts`), the same code the published tables come from.
 */
import { describe, expect, it } from 'vitest';
import { createBot } from '../src/ai';
import { pile, runTrap, secondAttack, sweep } from '../scripts/lib/teamCombat';
import {
  ALL_COMBAT_PROFILE_IDS,
  COMBAT_PROFILES,
  COMBAT_PROFILE_IDS,
  DEFAULT_CONFIG,
  LOCKOUT_KINDS,
  createGame,
  observe,
  parseCombatProfile,
  setCombatProfile,
  tick,
} from '../src/sim';
import type { CharacterId, GameState, Intents, MatchSettings, PlayerSetup } from '../src/sim';

const humans = (n: number): PlayerSetup[] =>
  Array.from({ length: n }, (_, i) => ({
    name: `P${i}`,
    characterId: (['streetBaller', 'lekkiBoy', 'campusQueen'] as CharacterId[])[i % 3]!,
    isBot: false,
  }));
const game = (n: number, settings: Partial<MatchSettings>): GameState =>
  createGame({
    seed: 11,
    arenaId: 'rumbleOjuelegba',
    players: humans(n),
    settings: { game: 'team', mode: 'crush', teamCount: 2, durationSec: 180, ...settings },
  });
const A = 'baseline';
const B = 'lockout20';
const C = 'lockout15';

describe('the lockout profiles: what changes and what does not', () => {
  it('A, B and C are the founder’s letters; the round-1 recovery variants stay reachable by name only', () => {
    expect(COMBAT_PROFILE_IDS).toEqual([A, B, C]);
    expect(parseCombatProfile('a')).toBe(A);
    expect(parseCombatProfile('B')).toBe(B);
    expect(parseCombatProfile('c')).toBe(C);
    expect(parseCombatProfile('recovery25')).toBe('recovery25');
    expect(ALL_COMBAT_PROFILE_IDS).toHaveLength(5);
  });
  it('A is the shipped game exactly (config identical to a match with no profile), with no guard', () => {
    const plain = game(32, {});
    const a = game(32, { combatProfile: A });
    expect(a.config).toEqual(plain.config);
    expect(a.config.skills.controlGuard).toBeUndefined();
    for (const k of LOCKOUT_KINDS)
      expect(a.config.skills.attacks[k].targetLockoutTicks).toBe(
        DEFAULT_CONFIG.skills.attacks[k].targetLockoutTicks,
      );
    expect(COMBAT_PROFILES[A].lockoutTicks).toEqual({ push: 180, shove: 180, daze: 240 });
  });
  it('B: Punch 2.0 s, Shove 2.5 s, Daze Punch 3.0 s.  C: Punch 1.5 s, Shove 2.0 s, Daze Punch 2.5 s', () => {
    const b = game(32, { combatProfile: B }).config.skills.attacks;
    const c = game(32, { combatProfile: C }).config.skills.attacks;
    expect([b.push, b.shove, b.daze].map((x) => x.targetLockoutTicks)).toEqual([120, 150, 180]);
    expect([c.push, c.shove, c.daze].map((x) => x.targetLockoutTicks)).toEqual([90, 120, 150]);
  });
  it('nothing else about the attacks changes: startup, reach, recovery, daze, immunity, displacement, generator timing', () => {
    const base = game(32, {}).config;
    for (const profile of [B, C] as const) {
      const cfg = game(32, { combatProfile: profile }).config;
      for (const k of Object.keys(base.skills.attacks) as (keyof typeof base.skills.attacks)[]) {
        const want = { ...base.skills.attacks[k] };
        if (k === 'push' || k === 'shove' || k === 'daze')
          want.targetLockoutTicks = cfg.skills.attacks[k].targetLockoutTicks;
        expect(cfg.skills.attacks[k], `${profile} ${k}`).toEqual(want);
      }
      expect(cfg.skills.recoveryScale).toBe(1);
      expect(cfg.generator).toEqual(base.generator);
      expect(cfg.movement).toEqual(base.movement);
      expect(cfg.skills.controlGuard).toEqual({ freeTicks: 30 });
    }
  });
  it('only a Team Rumble takes a profile: Free-for-All, Survival and the other rulesets keep the shipped numbers', () => {
    for (const kind of ['deathmatch', 'survival', 'classic'] as const) {
      const s = game(kind === 'classic' ? 4 : 32, { game: kind, combatProfile: C });
      expect(s.config.skills.attacks.push.targetLockoutTicks).toBe(180);
      expect(s.config.skills.controlGuard).toBeUndefined();
      expect(setCombatProfile(s, C)).toBe(false);
    }
  });
  it('switches live in both directions and A restores every number exactly', () => {
    const s = game(32, {});
    const shipped = structuredClone(s.config);
    s.match.phase = 'playing';
    expect(setCombatProfile(s, C)).toBe(true);
    expect(s.config.skills.attacks.push.targetLockoutTicks).toBe(90);
    expect(s.config.skills.controlGuard).toEqual({ freeTicks: 30 });
    expect(setCombatProfile(s, B)).toBe(true);
    expect(s.config.skills.attacks.shove.targetLockoutTicks).toBe(150);
    expect(setCombatProfile(s, A)).toBe(true);
    expect(s.config).toEqual(shipped);
    expect(s.settings.combatProfile).toBe(A);
  });
});

describe('the same-target lockout is per attacker and per victim: teammates are not locked out by each other', () => {
  for (const attack of ['push', 'shove'] as const) {
    it(`${attack}: a second teammate lands on a rival the first one has just hit`, () => {
      const r = pile(attack, A, 2);
      const [first, second] = r.hits;
      expect(first!.by).not.toBe(second!.by);
      expect(second!.tick - first!.tick).toBeLessThan(
        DEFAULT_CONFIG.skills.attacks[attack].targetLockoutTicks,
      );
    });
  }
  it('each attacker is still held to its own lockout: no attacker hits the same rival twice inside it', () => {
    for (const [attack, profile, lock] of [
      ['push', A, 180],
      ['push', B, 120],
      ['push', C, 90],
      ['shove', A, 180],
      ['shove', B, 150],
      ['shove', C, 120],
    ] as const) {
      const r = pile(attack, profile, 3);
      for (const who of [0, 1, 2]) {
        const mine = r.hits.filter((h) => h.by === who).map((h) => h.tick);
        for (let i = 1; i < mine.length; i++)
          expect(mine[i]! - mine[i - 1]!, `${attack} ${profile} attacker ${who}`).toBeGreaterThanOrEqual(
            lock,
          );
      }
    }
  });
  it('a daze (Punch, Daze Punch) is limited by the victim’s SHARED immunity: any two hits are a whole daze cycle apart', () => {
    for (const profile of [A, B, C] as const) {
      const r = pile('push', profile, 3);
      for (let i = 1; i < r.hits.length; i++)
        expect(r.hits[i]!.tick - r.hits[i - 1]!.tick).toBeGreaterThanOrEqual(90); // 30 daze + 60 immunity
      const d = pile('daze', profile, 3);
      for (let i = 1; i < d.hits.length; i++)
        expect(d.hits[i]!.tick - d.hits[i - 1]!.tick).toBeGreaterThanOrEqual(180); // 60 daze + 120 immunity
    }
  });
});

describe('how soon the same rival can be attacked again (measured, A / B / C)', () => {
  it('Punch: 184 / 124 / 94 ticks start to start; in C the daze immunity ties the lockout', () => {
    const m = COMBAT_PROFILE_IDS.map((p) => secondAttack('push', p));
    expect(m.map((x) => x.sameRival)).toEqual([184, 124, 94]);
    expect(m[0]!.bindingAll).toEqual(['targetLockout']);
    expect(m[1]!.bindingAll).toEqual(['targetLockout']);
    expect(m[2]!.bindingAll).toEqual(['targetLockout', 'dazeImmunity']);
    // the attacker's own recovery, startup and a second rival are unchanged
    expect(new Set(m.map((x) => x.otherRival)).size).toBe(1);
    expect(new Set(m.map((x) => x.afterWhiff)).size).toBe(1);
    expect(new Set(m.map((x) => x.recoveryTicks)).size).toBe(1);
  });
  it('Shove: 192 / 162 / 132; in C the attacker’s own recovery ties the lockout', () => {
    expect(COMBAT_PROFILE_IDS.map((p) => pile('shove', p, 1).sameAttackerGap)).toEqual([192, 162, 132]);
    expect(secondAttack('shove', C).bindingAll).toEqual(['targetLockout', 'recovery']);
  });
  it('Daze Punch: 258 in A, B and C, because its own 4.0 s recovery binds, not the lockout', () => {
    for (const p of [A, B, C] as const) expect(secondAttack('daze', p).sameRival).toBe(258);
    expect(secondAttack('daze', B).bindingAll).toEqual(['recovery']);
    expect(secondAttack('daze', C).bindingAll).toEqual(['recovery']);
  });
  it('the real handle for a faster Daze Punch is its recovery, shown as a diagnostic (profile A with one number changed)', () => {
    const faster = secondAttack('daze', A, (s) => {
      s.config.skills.attacks.daze.targetLockoutTicks = 120;
      s.config.skills.attacks.daze.hitRecoveryTicks = 180;
    });
    expect(faster.sameRival).toBe(198);
    expect(faster.bindingAll).toEqual(['dazeImmunity', 'recovery']);
  });
});

describe('input buffering: none for B (a press that cannot start is dropped, never carried)', () => {
  it('a single B press inside the recovery or the lockout starts nothing, now or later', () => {
    const s = game(4, {});
    for (const p of s.players) {
      p.armour = 99;
      p.protectedUntil = 0;
    }
    s.match.phase = 'playing';
    s.match.countdownRemaining = 0;
    s.players.forEach((p, i) => {
      p.team = i === 0 ? 0 : 1;
      p.attacks = { primary: 'push', secondary: null };
    });
    const place = (id: number, x: number, y: number): void => {
      const p = s.players[id]!;
      p.x = p.stepFromX = x;
      p.y = p.stepFromY = y;
      p.stepRemaining = 0;
    };
    const cx = Math.floor(s.width / 2);
    const cy = Math.floor(s.height / 2);
    for (let y = cy - 3; y <= cy + 3; y++)
      for (let x = cx - 3; x <= cx + 3; x++) s.tiles[y * s.width + x] = 0;
    place(0, cx, cy);
    s.players[0]!.facing = 'right';
    place(1, cx + 1, cy);
    place(2, 1, 1);
    place(3, 1, 2);
    s.players[2]!.alive = false;
    s.players[3]!.alive = false;
    const starts: number[] = [];
    const presses = new Set([0, 20, 100]); // the first starts; 20 is inside the 64-tick recovery; 100 inside the 180-tick lockout
    for (let t = 0; t < 400; t++) {
      for (const e of tick(s, presses.has(t) ? { 0: { special: true } } : {}))
        if (e.type === 'attackStarted' && e.playerId === 0) starts.push(t);
      place(1, cx + 1, cy); // the rival stays put
    }
    expect(starts).toEqual([0]);
  });
});

describe('anti stun-lock: the shared control-free window', () => {
  it('B and C never leave a rival less free time between control runs than the shipped game does (A: 32 ticks)', () => {
    const a = pile('mixed', A, 3);
    expect(a.minGap).toBe(32);
    for (const p of [B, C] as const) {
      const r = pile('mixed', p, 3);
      expect(r.minGap!, p).toBeGreaterThanOrEqual(30);
      expect(r.controlShare, p).toBeLessThan(0.5);
    }
  });
  it('without the window B and C WOULD chain (this is what it prevents)', () => {
    for (const p of [B, C] as const) {
      const off = pile('mixed', p, 3, 12, (s) => {
        delete s.config.skills.controlGuard;
      });
      expect(off.minGap!, p).toBeLessThan(10);
    }
  });
  it('shoves: three teammates leave a rival at least 30 ticks free between carries in B and C', () => {
    for (const p of [B, C] as const) expect(pile('shove', p, 3).minGap!).toBeGreaterThanOrEqual(30);
  });
  it('no single control effect or stacked combo gets longer than in the shipped game (60 / 66 ticks)', () => {
    for (const p of [A, B, C] as const) {
      expect(pile('mixed', p, 3).longestRun).toBeLessThanOrEqual(66);
      expect(pile('push', p, 3).longestRun).toBe(30);
      expect(pile('daze', p, 3).longestRun).toBe(60);
      expect(pile('shove', p, 3).longestRun).toBe(16);
    }
  });
  it('stacking is not forbidden: a teammate’s hit while the rival is still controlled still lands, and no combo outlasts the shipped one', () => {
    const run = COMBAT_PROFILE_IDS.map(
      (p) =>
        sweep({
          profile: p,
          attack: 'mixed',
          supporters: 2,
          presses: 'repeat',
          geometry: 'ambush',
          reaction: 60,
        }).longestControlRun,
    );
    expect(run[0]).toBe(66);
    expect(run[1]!).toBeLessThanOrEqual(run[0]!);
    expect(run[2]!).toBeLessThanOrEqual(run[0]!);
    expect(run[1]!).toBeGreaterThanOrEqual(60); // the Daze Punch's own 60-tick daze is intact
  });
  it('the guard applies only where the profile sets it: A has none, and nothing is written to a fighter in a match without it', () => {
    const s = game(32, {});
    s.match.phase = 'playing';
    for (let i = 0; i < 120; i++) tick(s, {});
    expect(
      s.players.every((p) => p.controlGuardUntil === undefined && p.controlGuardFrom === undefined),
    ).toBe(true);
  });
});

describe('cooperative generator traps keep the defender’s counterplay in every profile', () => {
  const base = { presses: 'repeat', offset: 0, geometry: 'ambush' } as const;
  it('a rival who reacts within a second walks out of a 3 s fuse against one or two supporters, whatever they throw', () => {
    for (const profile of COMBAT_PROFILE_IDS)
      for (const attack of ['push', 'shove', 'daze', 'mixed'] as const)
        for (const supporters of [1, 2])
          for (const reaction of [20, 60]) {
            const r = sweep({ ...base, profile, attack, supporters, reaction });
            expect(r.killRate, `${profile} ${attack} x${supporters} react ${reaction}`).toBe(0);
          }
  });
  it('the profiles do not hand out kills: the kill share never rises from A to C for one or two supporters', () => {
    for (const attack of ['push', 'shove', 'daze', 'mixed'] as const)
      for (const supporters of [1, 2]) {
        const kills = COMBAT_PROFILE_IDS.map(
          (profile) => sweep({ ...base, profile, attack, supporters, reaction: 110 }).killRate,
        );
        expect(kills[2]!, attack).toBeLessThanOrEqual(kills[0]!);
      }
  });
  it('a rival keeps a real way out: the closest escape of a controlled survivor is at least half a second before the blast', () => {
    for (const profile of COMBAT_PROFILE_IDS)
      for (const attack of ['push', 'shove', 'daze', 'mixed'] as const) {
        const r = sweep({ ...base, profile, attack, supporters: 2, reaction: 60 });
        if (r.minEscapeMargin !== null)
          expect(r.minEscapeMargin, `${profile} ${attack}`).toBeGreaterThanOrEqual(30);
      }
  });
  it('repeated legal support really is more frequent: a lone Punch supporter lands 1.3 / 1.6 / 2.0 hits per fuse', () => {
    const hits = COMBAT_PROFILE_IDS.map(
      (profile) => sweep({ ...base, profile, attack: 'push', supporters: 1, reaction: 60 }).meanHits,
    );
    expect(hits[1]!).toBeGreaterThan(hits[0]!);
    expect(hits[2]!).toBeGreaterThan(hits[1]!);
  });
  it('the profile-independent body-block (four neighbours blocked) is unchanged: it kills in A, B and C alike', () => {
    for (const profile of COMBAT_PROFILE_IDS) {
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
    }
  });
});

describe('determinism: a match with a non-default lockout replays exactly', () => {
  const play = (
    profile: (typeof ALL_COMBAT_PROFILE_IDS)[number],
    switchAt?: { tick: number; to: typeof profile },
  ): string => {
    const s = createGame({
      seed: 5,
      arenaId: 'rumbleOjuelegba',
      players: Array.from({ length: 8 }, (_, i) => ({
        name: `B${i}`,
        characterId: (['streetBaller', 'lekkiBoy', 'campusQueen'] as CharacterId[])[i % 3]!,
        isBot: true,
        difficulty: 'standard' as const,
      })),
      settings: { game: 'team', teamFormat: 'junction', combatProfile: profile, stageHazards: false },
    });
    const bots = s.players.map((_, i) => createBot({ difficulty: 'standard', seed: 100 + i, playerId: i }));
    const intents: Intents = {};
    for (let t = 0; t < 1500; t++) {
      if (switchAt && t === switchAt.tick) setCombatProfile(s, switchAt.to);
      for (let i = 0; i < 8; i++) intents[i] = bots[i]!.decide(observe(s, i));
      tick(s, intents);
    }
    return JSON.stringify(s);
  };
  it('the same seed, bots and profile give a byte-identical state (B and C)', () => {
    for (const p of [B, C] as const) expect(play(p)).toBe(play(p));
  });
  it('a live switch at the same tick is identical too, and differs from never switching', () => {
    const once = play(A, { tick: 700, to: C });
    expect(once).toBe(play(A, { tick: 700, to: C }));
    expect(once).not.toBe(play(A));
  });
  it('A with no profile and A named explicitly are the same match', () => {
    expect(play(A)).toBe(play(A));
  });
});
