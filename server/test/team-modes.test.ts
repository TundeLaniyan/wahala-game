/**
 * SQUAD SKIRMISH and HOLD THE JUNCTION as ordinary modes of a PRIVATE room (decisions RC2, RC3): the host picks the format, the room
 * seats exactly that many fighters, and the same-target lockout is the server's flag with a rollback.
 */
import { describe, expect, it } from 'vitest';
import { Lobby } from '../src/core/Lobby';
import {
  DEFAULT_RUNTIME,
  defaultSettings,
  loadRuntimeConfig,
  lockoutProfile,
  parseRoomOptions,
  parseTeamLockout,
} from '../src/core/options';

const lobby = (isPrivate = true) => {
  let now = 0;
  const l = new Lobby(
    {
      maxHumans: 32,
      seats: 32,
      isPrivate,
      autoStartMs: 30_000,
      countdownMs: 3000,
      settings: defaultSettings(),
    },
    () => now,
  );
  const add = (n: number, from = 0) => {
    for (let i = from; i < from + n; i++)
      l.join(`s${i}`, { name: `Player ${i}`, characterId: 'streetBaller' });
  };
  return { l, add, pass: (ms: number) => (now += ms) };
};

describe('RUMBLE_TEAM_LOCKOUT', () => {
  it('is balanced by default, baseline on request, and a typo refuses the start (a rollback must never be missed)', () => {
    expect(DEFAULT_RUNTIME.teamLockout).toBe('balanced');
    expect(loadRuntimeConfig({}).teamLockout).toBe('balanced');
    expect(loadRuntimeConfig({ RUMBLE_TEAM_LOCKOUT: 'baseline' }).teamLockout).toBe('baseline');
    expect(loadRuntimeConfig({ RUMBLE_TEAM_LOCKOUT: ' Baseline ', NODE_ENV: 'production' }).teamLockout).toBe(
      'baseline',
    );
    expect(() => parseTeamLockout('base')).toThrow(/RUMBLE_TEAM_LOCKOUT/);
    expect(lockoutProfile('balanced')).toBe('lockout20');
    expect(lockoutProfile('baseline')).toBe('baseline');
  });
});

describe('the team format of a room', () => {
  it('is a private room option; a public room ignores it (its rules are the server’s)', () => {
    const ask = { game: 'team', teamFormat: 'squad' };
    const mine = parseRoomOptions({ ...ask, private: true }, DEFAULT_RUNTIME);
    expect(mine.ok && mine.value.settings.teamFormat).toBe('squad');
    const open = parseRoomOptions({ ...ask, mode: 'team' }, DEFAULT_RUNTIME);
    expect(open.ok && open.value.settings).not.toHaveProperty('teamFormat');
    expect(parseRoomOptions({ private: true, teamFormat: 'solo' }, DEFAULT_RUNTIME).ok).toBe(false);
  });

  it('seats 16 or 8 fighters, and leaves with the Team mode', () => {
    const { l, add } = lobby();
    add(2);
    expect(l.updateSettings('s0', { game: 'team', teamFormat: 'squad' }).ok).toBe(true);
    expect(l.botsToFill).toBe(14);
    expect(l.updateSettings('s0', { teamFormat: 'junction' }).ok).toBe(true);
    expect(l.botsToFill).toBe(6);
    expect(l.updateSettings('s0', { game: 'deathmatch' }).ok).toBe(true);
    expect(l.settings).not.toHaveProperty('teamFormat');
    expect(l.botsToFill).toBe(30);
    // coming back to Team starts from the 16 v 16, never from a forgotten format
    l.updateSettings('s0', { game: 'team' });
    expect(l.botsToFill).toBe(30);
  });

  it('brings the mode’s own clock, which the host may change and which leaves with the mode', () => {
    const { l, add } = lobby();
    add(1);
    l.updateSettings('s0', { game: 'team', teamFormat: 'squad' });
    expect(l.settings.durationSec).toBe(180);
    l.updateSettings('s0', { teamFormat: 'junction' });
    expect(l.settings.durationSec).toBe(240);
    l.updateSettings('s0', { durationSec: 300 });
    l.updateSettings('s0', { arenaId: 'rumbleOshodi' });
    expect(l.settings.durationSec).toBe(300);
    l.updateSettings('s0', { game: 'deathmatch' });
    expect(l.settings.durationSec).toBe(300);
  });

  it('never carries friendly fire over from Team Deathmatch', () => {
    const { l, add } = lobby();
    add(1);
    l.updateSettings('s0', { game: 'team', friendlyFire: true });
    expect(l.settings.friendlyFire).toBe(true);
    l.updateSettings('s0', { teamFormat: 'squad' });
    expect(l.settings.friendlyFire).toBe(false);
  });

  it('never drops a person: a format too small for the room is refused, and a full one takes nobody else', () => {
    const { l, add } = lobby();
    add(9);
    const res = l.updateSettings('s0', { game: 'team', teamFormat: 'junction' });
    expect(res).toMatchObject({ ok: false, code: 'too_many_players' });
    expect(l.settings.game).toBe('deathmatch');
    l.leave('s8');
    expect(l.updateSettings('s0', { game: 'team', teamFormat: 'junction' }).ok).toBe(true);
    expect(l.joinable).toBe(false);
    expect(l.join('late', { name: 'Late', characterId: 'streetBaller' })).toMatchObject({ code: 'full' });
  });

  it('starts with exactly the format’s seats, humans first, and again after a rematch', () => {
    const { l, add, pass } = lobby();
    add(3);
    l.updateSettings('s0', { game: 'team', teamFormat: 'squad' });
    for (let match = 0; match < 2; match++) {
      expect(l.start('s0').ok).toBe(true);
      pass(3000);
      expect(l.tick().begin).toBe(true);
      const seats = l.begin();
      expect(seats).toHaveLength(16);
      expect(seats.filter((s) => s.kind === 'human')).toHaveLength(3);
      l.endMatch();
      expect(l.rematch('s0').ok).toBe(true);
    }
  });
});
