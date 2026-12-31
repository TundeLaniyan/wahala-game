/**
 * The team-combat experiment online (docs/TEAM_COMBAT_EXPERIMENT.md, decision TC7): ONLY the server chooses the format and
 * the same-target lockout profile. The operator's env var is parsed and refused in production; the match puts the choice into the
 * descriptor so every client rebuilds the same rules; no client message can carry it.
 */
import { describe, expect, it } from 'vitest';
import { validateSettingsMsg } from '../../src/net/protocol';
import { CHARACTER_IDS, createGame } from '../../src/sim';
import {
  assertProductionSafe,
  DEFAULT_RUNTIME,
  loadRuntimeConfig,
  parseRoomOptions,
  parseSettingsPatch,
  parseTeamExperiment,
} from '../src/core/options';
import { RumbleMatch } from '../src/core/RumbleMatch';
import type { SeatSpec } from '../src/core/RumbleMatch';

const seats = (n: number): SeatSpec[] =>
  Array.from({ length: n }, (_, i) =>
    i === 0
      ? { name: 'Human', characterId: CHARACTER_IDS[0]!, kind: 'human' as const }
      : {
          name: `Bot ${i}`,
          characterId: CHARACTER_IDS[i % CHARACTER_IDS.length]!,
          kind: 'bot' as const,
          difficulty: 'standard' as const,
        },
  );

describe('RUMBLE_TEAM_EXPERIMENT', () => {
  it('parses a format, a format with a profile, and a bare profile', () => {
    expect(parseTeamExperiment('squad')).toEqual({ format: 'squad', profile: 'baseline' });
    expect(parseTeamExperiment('junction:C')).toEqual({ format: 'junction', profile: 'lockout15' });
    expect(parseTeamExperiment('rumble:recovery25')).toEqual({ format: 'rumble', profile: 'recovery25' });
    expect(parseTeamExperiment('B')).toEqual({ format: 'rumble', profile: 'lockout20' });
  });
  it('ignores nonsense, empty and unset values', () => {
    for (const bad of [undefined, '', '  ', 'chaos', 'squad:Z', 'squad:', 'x:y']) {
      expect(parseTeamExperiment(bad)).toBeNull();
    }
  });
  it('is off by default and read from the environment', () => {
    expect(DEFAULT_RUNTIME.teamExperiment).toBeNull();
    expect(loadRuntimeConfig({}).teamExperiment).toBeNull();
    expect(loadRuntimeConfig({ RUMBLE_TEAM_EXPERIMENT: 'junction:B' }).teamExperiment).toEqual({
      format: 'junction',
      profile: 'lockout20',
    });
  });
  it('is refused with NODE_ENV=production', () => {
    expect(() => loadRuntimeConfig({ RUMBLE_TEAM_EXPERIMENT: 'squad', NODE_ENV: 'production' })).toThrow(
      /RUMBLE_TEAM_EXPERIMENT/,
    );
    expect(() =>
      assertProductionSafe(
        { ...DEFAULT_RUNTIME, teamExperiment: { format: 'squad', profile: 'baseline' } },
        false,
      ),
    ).toThrow();
    expect(() => loadRuntimeConfig({ NODE_ENV: 'production' })).not.toThrow();
  });
});

describe('the server-chosen experiment in a match', () => {
  it('Squad Skirmish: 16 seats, four squads of four, the descriptor carries the format and the profile', () => {
    const m = new RumbleMatch({
      matchId: 'x1',
      arenaId: 'rumbleOjuelegba',
      game: 'team',
      durationSec: 180,
      teamFormat: 'squad',
      combatProfile: 'lockout20',
      seats: seats(16),
      seed: 7,
    });
    expect(m.descriptor.settings).toMatchObject({
      game: 'team',
      teamFormat: 'squad',
      combatProfile: 'lockout20',
    });
    const teams = m.descriptor.players.map((p) => p.team);
    expect([0, 1, 2, 3].map((t) => teams.filter((x) => x === t).length)).toEqual([4, 4, 4, 4]);
    // a client rebuilds the identical rules from the descriptor alone
    const rebuilt = createGame({
      seed: 1,
      arenaId: m.descriptor.arenaId,
      players: m.descriptor.players,
      settings: m.descriptor.settings,
    });
    expect(rebuilt.config.skills.attacks.push.targetLockoutTicks).toBe(120);
    expect(rebuilt.config.skills.controlGuard).toEqual({ freeTicks: 30 });
    expect(rebuilt.format?.id).toBe('squad');
    expect(rebuilt.players.map((p) => p.team)).toEqual(teams);
  });
  it('Hold the Junction: 8 seats, a zone, and the junction state is part of the replicated public state', () => {
    const m = new RumbleMatch({
      matchId: 'x2',
      arenaId: 'rumbleOjuelegba',
      game: 'team',
      durationSec: 180,
      teamFormat: 'junction',
      combatProfile: 'lockout15',
      seats: seats(8),
      seed: 7,
    });
    expect(m.descriptor.settings).toMatchObject({ teamFormat: 'junction', combatProfile: 'lockout15' });
    expect(m.state.junction?.zone).toHaveLength(4);
    expect(m.state.config.skills.attacks.push.targetLockoutTicks).toBe(90);
  });
  it('without an experiment the match is the shipped one (no format, scale 1)', () => {
    const m = new RumbleMatch({
      matchId: 'x3',
      arenaId: 'rumbleOjuelegba',
      game: 'team',
      durationSec: 180,
      seats: seats(32),
      seed: 7,
    });
    expect(m.descriptor.settings).not.toHaveProperty('teamFormat');
    expect(m.descriptor.settings).not.toHaveProperty('combatProfile');
    expect(m.state.junction).toBeUndefined();
    expect(m.state.config.skills.attacks.push.targetLockoutTicks).toBe(180);
    expect(m.state.config.skills.controlGuard).toBeUndefined();
  });
  it('the experiment never applies to Free-for-All', () => {
    const m = new RumbleMatch({
      matchId: 'x4',
      arenaId: 'rumbleOjuelegba',
      game: 'deathmatch',
      durationSec: 180,
      teamFormat: 'squad',
      combatProfile: 'lockout15',
      seats: seats(32),
      seed: 7,
    });
    expect(m.descriptor.settings).not.toHaveProperty('teamFormat');
    expect(m.descriptor.settings).not.toHaveProperty('combatProfile');
    expect(m.state.config.skills.attacks.push.targetLockoutTicks).toBe(180);
    expect(m.state.config.skills.controlGuard).toBeUndefined();
  });
});

describe('no client can choose the combat rules', () => {
  it('a settings message with a combat rule (or an unknown format) is rejected', () => {
    for (const msg of [
      { combatProfile: 'lockout15' },
      { game: 'team', teamFormat: 'junction', combatProfile: 'baseline' },
      { teamFormat: 'chaos' },
      { teamFormat: 1 },
      { arenaId: 'rumbleOjuelegba', combatProfile: 'lockout20' },
      { recoveryScale: 0.1 },
      { lockoutTicks: 1 },
    ]) {
      expect(validateSettingsMsg(msg)).toBeNull();
    }
    expect(validateSettingsMsg({ game: 'team' })).toEqual({ game: 'team' });
    // the FORMAT is an ordinary choice of a private room's host (decision RC2)
    expect(validateSettingsMsg({ game: 'team', teamFormat: 'junction' })).toEqual({
      game: 'team',
      teamFormat: 'junction',
    });
  });
  it('room and settings options never carry a combat profile, even when a client sends one', () => {
    const rt = { ...DEFAULT_RUNTIME, fast: true };
    const sent = { private: true, game: 'team', teamFormat: 'squad', combatProfile: 'lockout15' };
    const room = parseRoomOptions(sent, rt);
    expect(room.ok).toBe(true);
    if (room.ok) {
      expect(room.value.settings.teamFormat).toBe('squad');
      expect(room.value.settings).not.toHaveProperty('combatProfile');
    }
    const patch = parseSettingsPatch(sent, rt);
    expect(patch.ok && patch.value).not.toHaveProperty('combatProfile');
  });
});
