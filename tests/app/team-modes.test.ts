/**
 * Squad Skirmish and Hold the Junction as ordinary menu modes (decisions RC2-RC3): the saved setting, the match options
 * they build, the three shipped rulesets unchanged, and the words the player reads.
 */
import { describe, expect, it } from 'vitest';
import { buildMatchOptions, competitorCount, matchRules, suddenDeathTestSetup } from '../../src/app/names';
import { loadNoteFor, teamModeText } from '../../src/app/rumbleModes';
import { setupSummary } from '../../src/app/setupSummary';
import { DEFAULT_GAME_SETTINGS, parseSettings, sanitizeSettings } from '../../src/app/settings';
import type { GameSettings, RumbleModeSetting } from '../../src/app/settings';
import { resultText } from '../../src/app/resultText';
import { buildHud } from '../../src/app/hud';
import { JUNCTION_RULES, TEAM_FORMATS, createGame } from '../../src/sim';

const rumble = (p: Partial<GameSettings>): GameSettings => ({
  ...DEFAULT_GAME_SETTINGS,
  play: 'rumble',
  ...p,
});

describe('the saved mode', () => {
  it('keeps both team modes and loads old saves unchanged', () => {
    for (const mode of ['squad', 'junction', 'team', 'survival', 'deathmatch'] as const)
      expect(parseSettings(JSON.stringify({ rumbleMode: mode })).rumbleMode).toBe(mode);
    const old = rumble({ rumbleMode: 'team', rumbleCompetitors: 32, friendlyFire: true });
    expect(parseSettings(JSON.stringify(old))).toEqual(old);
    expect(sanitizeSettings(rumble({ rumbleMode: 'koth' as never })).rumbleMode).toBe('deathmatch');
  });
});

describe('match options', () => {
  it.each([
    ['squad', 16, 180],
    ['junction', 8, 240],
  ] as const)('%s: format, lockout B, its own roster and clock, no friendly fire', (mode, n, sec) => {
    const s = rumble({ rumbleMode: mode, rumbleCompetitors: 32, rumbleMinutes: 5, friendlyFire: true });
    const o = buildMatchOptions(s, 5);
    expect(o.settings).toEqual({
      game: 'team',
      teamFormat: mode,
      combatProfile: 'lockout20',
      mode: 'crush',
      friendlyFire: false,
      teamCount: 2,
      durationSec: sec,
      crowdThrows: false,
    });
    expect(o.players).toHaveLength(n);
    expect(competitorCount(s)).toBe(n);
    const game = createGame(o);
    expect(game.config.skills.attacks.push.targetLockoutTicks).toBe(120);
    expect(game.config.match.durationTicks).toBe(sec * 60);
    expect(Boolean(game.junction)).toBe(mode === 'junction');
  });

  it('the three shipped rulesets carry no new key: their options are what they were', () => {
    const expected: [RumbleModeSetting, Record<string, unknown>][] = [
      ['deathmatch', { game: 'deathmatch', friendlyFire: false, durationSec: 180 }],
      ['survival', { game: 'survival', friendlyFire: false, durationSec: null }],
      ['team', { game: 'team', friendlyFire: true, durationSec: 180 }],
    ];
    for (const [mode, want] of expected) {
      const s = rumble({ rumbleMode: mode, rumbleMinutes: 3, friendlyFire: true, rumbleCompetitors: 32 });
      expect(matchRules(s)).toStrictEqual({ mode: 'crush', teamCount: 2, crowdThrows: false, ...want });
      expect(competitorCount(s)).toBe(32);
      expect(createGame(buildMatchOptions(s, 5)).config.skills.attacks.push.targetLockoutTicks).toBe(180);
    }
  });

  it('the Sudden Death test is not dragged into a saved team mode', () => {
    const t = suddenDeathTestSetup(rumble({ rumbleMode: 'squad' }));
    expect(competitorCount(t.settings)).toBe(3);
    expect(t.rules.teamFormat).toBeUndefined();
  });
});

describe('words', () => {
  it('takes every number from the sim', () => {
    expect(teamModeText('squad').size).toBe(
      `${TEAM_FORMATS.squad.teams} squads of ${TEAM_FORMATS.squad.perTeam}`,
    );
    expect(teamModeText('junction').win).toContain(`${JUNCTION_RULES.targetPoints} points`);
    expect(teamModeText('junction').win).toContain('4:00');
    expect(setupSummary(rumble({ rumbleMode: 'squad' }))).toMatch(/^Squad Skirmish · 4 squads of 4 · 3 min/);
    expect(setupSummary(rumble({ rumbleMode: 'junction' }))).toMatch(/^Hold the Junction · 4 v 4 · 4 min/);
    expect(loadNoteFor(rumble({ rumbleMode: 'junction' }))).toContain('Hold the Junction');
    expect(loadNoteFor(rumble({ rumbleMode: 'team' }))).toBeNull();
    expect(loadNoteFor({ play: 'classic', rumbleMode: 'squad' })).toBeNull();
  });

  it('results name the squad and its eliminations, or the team and its zone points', () => {
    const squad = createGame(buildMatchOptions(rumble({ rumbleMode: 'squad' }), 3));
    squad.players.find((p) => p.team === 2)!.stats.kills = 5;
    squad.match.result = { kind: 'teamWin', team: 2 };
    const a = resultText(buildHud(squad, 0, null), false);
    expect(a.title).toBe('GOLD SQUAD WINS');
    expect(a.detail).toContain('Gold 5 eliminations, next best squad 0');

    const jn = createGame(buildMatchOptions(rumble({ rumbleMode: 'junction' }), 3));
    jn.junction!.points[0] = 60;
    jn.junction!.points[1] = 41;
    jn.match.result = { kind: 'teamWin', team: 0 };
    const b = resultText(buildHud(jn, 0, null), true);
    expect(b.title).toBe('GREEN WINS!');
    expect(b.detail).toContain('60 – 41 on zone points');
    jn.match.result = { kind: 'draw', reason: 'tie' };
    expect(resultText(buildHud(jn, 0, null), false).detail).toContain('zone points');
  });

  it('the countdown banner states the goal', () => {
    const jn = createGame(buildMatchOptions(rumble({ rumbleMode: 'junction' }), 3));
    expect(buildHud(jn, 0, null).ruleBanner).toBe(teamModeText('junction').banner);
  });
});
