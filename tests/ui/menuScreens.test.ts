/**
 * The menu screens show the real game data (arena registry, character registry, sim config, tutorial
 * lessons) and only the options of the chosen mode. Rendered to static HTML with the session mocked.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_GAME_SETTINGS } from '../../src/app/settings';
import type { GameSettings } from '../../src/app/settings';
import {
  ARENAS,
  CHARACTERS,
  CHARACTER_IDS,
  DEFAULT_CONFIG,
  EXPERIMENTAL_ARENA_IDS,
  MISSION_DEFS,
  RUMBLE_ARENA_IDS,
  STANDARD_ARENA_IDS,
  TICK_RATE,
} from '../../src/sim';
import { LESSONS } from '../../src/tutorial';
import { matchRules } from '../../src/app/names';

vi.mock('../../src/app/session', () => ({
  commands: new Proxy({}, { get: () => () => undefined }),
}));

const { useGameStore } = await import('../../src/app/store');
const { ArenaPicker } = await import('../../src/ui/menu/ArenaPicker');
const { FighterScreen } = await import('../../src/ui/menu/FighterScreen');
const { SetupScreen } = await import('../../src/ui/menu/SetupScreen');
const { PlayScreen, PLAY_CHOICES, blastTiles } = await import('../../src/ui/menu/PlayScreen');
const { shortLighting } = await import('../../src/ui/menu/arenaInfo');
const { ReadyScreen, matchRulesText, botLevelText } = await import('../../src/ui/menu/ReadyScreen');
const { HomeScreen } = await import('../../src/ui/menu/HomeScreen');
const { SettingsPanel } = await import('../../src/ui/menu/SettingsScreen');
const { AcademyScreen, lessonStatus } = await import('../../src/ui/menu/AcademyScreen');
const { fighterInfo } = await import('../../src/ui/menu/fighters');

/** Server rendering reads the store's initial snapshot, so the scenario is written there. */
const render = (c: () => React.JSX.Element, settings: Partial<GameSettings> = {}) => {
  Object.assign(useGameStore.getInitialState(), {
    settings: { ...DEFAULT_GAME_SETTINGS, ...settings },
    loading: null,
  });
  return renderToStaticMarkup(createElement(c));
};

beforeEach(() => Object.assign(useGameStore.getInitialState(), { settings: { ...DEFAULT_GAME_SETTINGS } }));

describe('Select Arena (on the setup screen)', () => {
  it('City Rumble lists every Rumble stage from the registry, in order, with real facts and previews', () => {
    const html = render(ArenaPicker, { play: 'rumble', rumbleArenaId: 'rumbleMushin' });
    const order = [...html.matchAll(/data-testid="rumble-stage-([A-Za-z]+)"/g)]
      .map((m) => m[1]!)
      .filter((id) => id in ARENAS);
    expect(order).toEqual([...RUMBLE_ARENA_IDS]);
    for (const id of RUMBLE_ARENA_IDS) {
      const a = ARENAS[id]!;
      expect(html).toContain(a.name);
      expect(html).toContain(shortLighting(a.info.lighting)); // UR5: the card carries the short line; the selected stage's detail has the full text
      expect(html).toContain(`previews/${id}.jpg`);
    }
    // the chosen stage is described in full: board size and its stage hazards
    const chosen = ARENAS.rumbleMushin!;
    expect(html).toContain(`${chosen.layout[0]!.length} x ${chosen.layout.length}`);
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="rumble-stage-rumbleMushin"/);
    for (const h of chosen.info.hazards) expect(html).toContain(h);
  });

  it('an unknown saved stage falls back to the first stage', () => {
    expect(render(ArenaPicker, { play: 'rumble', rumbleArenaId: 'gone' })).toMatch(
      /aria-pressed="true"[^>]*data-testid="rumble-stage-rumbleOjuelegba"/,
    );
  });

  it('Classic Battle lists the standard arenas, then the experimental test arenas apart', () => {
    const html = render(ArenaPicker, { play: 'classic', arenaId: 'surulerePowerYard' });
    const order = [...html.matchAll(/data-testid="arena-([A-Za-z0-9]+)"/g)]
      .map((m) => m[1]!)
      .filter((id) => id in ARENAS);
    expect(order).toEqual([...STANDARD_ARENA_IDS, ...EXPERIMENTAL_ARENA_IDS]);
    expect(html).toContain('data-testid="arena-experimental"');
    expect(html).toContain(ARENAS.surulerePowerYard!.info.ruleWarning!);
    expect(html).not.toContain('rumble-stage-');
  });

  it('is headed "Select Arena", names the chosen one and marks it Selected', () => {
    const html = render(ArenaPicker, { play: 'classic', arenaId: 'balogunMarket' });
    expect(html).toContain('Select Arena');
    expect(html).toMatch(/data-testid="arena-selected"[^>]*>[^<]*Balogun/);
    expect(html).toContain('>Selected<');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  });

  it('is part of the setup screen for both games, so the player never has to find it', () => {
    for (const play of ['rumble', 'classic'] as const) {
      const html = render(SetupScreen, { play });
      expect(html).toContain('Select Arena');
      expect(html).toContain('data-testid="setup-arena"');
    }
  });
});

describe('fighter screen', () => {
  it('shows every playable fighter with their real melee and signature vehicle, and no invented stats', () => {
    const html = render(FighterScreen, { character: 'lekkiBoy' });
    for (const id of CHARACTER_IDS) {
      expect(html).toContain(`data-testid="char-${id}"`);
      expect(html).toContain(CHARACTERS[id].name);
    }
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="char-lekkiBoy"/);
    expect(html).toContain('Daze Punch');
    // outfit looks are the one real lock on this screen (tests/app/looks.test.ts); nothing else may claim one
    expect(html).toContain('data-testid="loadout-look"');
    const rest = html.replace(/<div class="mn-fact mn-look".*?<span hidden=""/, '<span hidden=""');
    expect(rest).not.toContain('look-default');
    expect(rest).not.toMatch(/\/ ?100|locked|unlock|rank|tier|volt/i);
  });

  it('the roster is exactly the playable heroes, labelled as such; no district boss is selectable (decision PS1)', () => {
    const html = render(FighterScreen, { character: 'streetBaller' });
    expect((html.match(/data-testid="char-/g) ?? []).length).toBe(CHARACTER_IDS.length);
    expect(html).toContain(`Playable fighters · ${CHARACTER_IDS.length}`);
    expect(html).toContain('aria-label="Playable fighters"');
    for (const d of Object.values(MISSION_DEFS)) expect(html).not.toContain(d.boss.name);
    expect(html).toContain('not playable');
  });

  it('describes skills from the registry and cooldowns from the sim config', () => {
    for (const id of CHARACTER_IDS) {
      const f = fighterInfo(id);
      const skill = CHARACTERS[id].skill;
      expect(f.skillCooldown).toBe(DEFAULT_CONFIG.skills.attacks[skill].hitRecoveryTicks / TICK_RATE);
      expect(f.skillEffect.length).toBeGreaterThan(0);
    }
  });
});

describe('match setup shows only what the chosen mode uses', () => {
  it('Survival: fighters and bots, no match length, no friendly fire', () => {
    const html = render(SetupScreen, { play: 'rumble', rumbleMode: 'survival' });
    expect(html).toContain('data-testid="rumble-32"');
    expect(html).not.toContain('minutes-5');
    expect(html).not.toContain('ff-on');
    expect(html).toContain('data-testid="mixed-roster"');
    expect(html).toContain('data-testid="diff-slider"');
    expect(html).not.toContain('data-testid="diff-nightmare"');
  });

  it('no ruleset offers a blast-shape control: the ruleset decides (CC2)', () => {
    for (const rumbleMode of ['survival', 'deathmatch', 'team'] as const) {
      const html = render(SetupScreen, { play: 'rumble', rumbleMode });
      expect(html).not.toMatch(/blast-(radial|cross)|blast-note|Blast shape/);
    }
    expect(render(SetupScreen, { play: 'classic' })).not.toMatch(/blast-(radial|cross)|Blast shape/);
    expect(matchRulesText({ ...DEFAULT_GAME_SETTINGS, play: 'rumble' }).join(' ')).toMatch(/Radial blasts/);
    expect(matchRulesText({ ...DEFAULT_GAME_SETTINGS, play: 'classic' }).join(' ')).not.toMatch(/blast/i);
    expect('rumbleBlast' in matchRules({ ...DEFAULT_GAME_SETTINGS, play: 'rumble' })).toBe(false);
  });

  it('Free-for-All adds the 3 or 5 minute length; Team Deathmatch adds team splits and friendly fire', () => {
    const ffa = render(SetupScreen, { play: 'rumble', rumbleMode: 'deathmatch' });
    expect(ffa).toContain('minutes-3');
    expect(ffa).toContain('minutes-5');
    expect(ffa).not.toContain('minutes-10');
    const team = render(SetupScreen, { play: 'rumble', rumbleMode: 'team' });
    expect(team).toMatch(/data-testid="rumble-8"[^>]*>4 v 4/);
    expect(team).toContain('data-testid="ff-on"');
  });

  it('Classic Battle: 2-4 fighters, one level per bot, crowd throws and the mandatory Wahala Crush', () => {
    const html = render(SetupScreen, { play: 'classic', competitors: 3 });
    expect(html).toContain('data-testid="players-2"');
    // equal bots: one slider for all; different bots: one slider per bot (a single bot slot per opponent)
    expect(html).toContain('data-testid="diff-slider"');
    expect(html).not.toContain('data-testid="diff-bot-1"');
    const each = render(SetupScreen, {
      play: 'classic',
      competitors: 3,
      botDifficulties: ['rookie', 'expert', 'casual'],
    });
    expect(each).toContain('data-testid="diff-bot-1"');
    expect(each).toContain('data-testid="diff-bot-2"');
    expect(each).not.toContain('data-testid="diff-bot-3"');
    expect(html).toContain('data-testid="toggle-crowd"');
    expect(html).toContain('data-testid="crush-badge"');
    expect(html).toContain('data-testid="traps-note"');
    expect(html).not.toMatch(/timer/i);
    expect(html).not.toContain('rumble-16');
  });
});

describe('mode, ready and home screens', () => {
  it('Choose How to Play shows City Rumble first and Junction Blast second, with no Quick Start and no Story Campaign', () => {
    const html = render(PlayScreen);
    for (const t of ['home-classic', 'home-rumble']) expect(html).toContain(`data-testid="${t}"`);
    // decisions FU2-4 / QS1: City Rumble is the first and the flagship card; Junction Blast is the plainer one
    const at = (t: string) => html.indexOf(`data-testid="${t}"`);
    expect(at('home-rumble')).toBeLessThan(at('home-classic'));
    expect(html).toMatch(/mn-play-card rumble flagship/);
    expect(html).not.toMatch(/mn-play-card classic flagship/);
    expect(html).toContain('Junction Blast');
    expect(html).not.toContain('Classic Blast');
    expect(html).not.toContain('play-quick');
    expect(html).not.toContain('Quick Start');
    expect(html).toContain(PLAY_CHOICES.classic.text);
    expect(html).toContain(PLAY_CHOICES.rumble.text);
    expect(html).not.toMatch(/Story Campaign|home-campaign|carousel/i);
    expect(html).not.toContain('menu-continue');
  });

  it('City Rumble setup offers only City Rumble: its three rulesets, and no Junction Blast choice', () => {
    const rumble = render(SetupScreen, { play: 'rumble', rumbleMode: 'team' });
    for (const m of ['survival', 'deathmatch', 'team']) expect(rumble).toContain(`data-testid="mode-${m}"`);
    expect(rumble).toContain('City Rumble mode');
    expect(rumble).toContain('data-testid="setup-start"');
    expect(rumble).toContain('data-testid="rumble-setup"');
    expect(rumble).not.toContain('setup-style-');
    expect(rumble).not.toContain('Junction Blast');
    expect(rumble).not.toContain('Classic');
  });

  it('Junction Blast setup offers only Junction Blast: its own settings, and no City Rumble choice', () => {
    const junction = render(SetupScreen, { play: 'classic' });
    expect(junction).toContain('data-testid="classic-setup"');
    expect(junction).toContain('Junction Blast');
    expect(junction).toContain('Grid battles. Cross-shaped explosions.');
    expect(junction).toContain('data-testid="players-3"');
    expect(junction).not.toContain('data-testid="mode-team"');
    expect(junction).not.toContain('setup-style-');
    expect(junction).not.toContain('City Rumble');
    expect(junction).not.toContain('Classic');
  });

  it('shows no numbered step strip on any flow screen', () => {
    for (const screen of [PlayScreen, SetupScreen, FighterScreen, ReadyScreen]) {
      const html = render(screen);
      expect(html).not.toContain('menu-steps');
      expect(html).not.toMatch(/Step [1-4]/);
    }
  });

  it('Ready reads the real settings back, with an Edit for each choice', () => {
    const html = render(ReadyScreen, {
      play: 'rumble',
      rumbleMode: 'team',
      rumbleCompetitors: 32,
      friendlyFire: true,
    });
    expect(html).toContain('Team Deathmatch');
    expect(html).toContain('16 v 16');
    for (const e of ['mode', 'fighter', 'arena', 'setup', 'bots'])
      expect(html).toContain(`data-testid="edit-${e}"`);
    expect(html).toContain('Start Match');
    expect(html).toContain('data-testid="start-button"');
    expect(
      matchRulesText({ ...DEFAULT_GAME_SETTINGS, play: 'rumble', rumbleMode: 'team', friendlyFire: true }),
    ).toContain('Friendly fire: on');
    expect(matchRulesText({ ...DEFAULT_GAME_SETTINGS, play: 'classic' }).join(' ')).toMatch(/Wahala Crush/);
    expect(
      botLevelText({
        ...DEFAULT_GAME_SETTINGS,
        play: 'classic',
        competitors: 3,
        botDifficulties: ['rookie', 'expert', 'casual'],
      }),
    ).toBe('Mixed: Bot 1 Rookie, Bot 2 Expert');
    expect(
      botLevelText({
        ...DEFAULT_GAME_SETTINGS,
        play: 'classic',
        competitors: 3,
        botDifficulties: ['skilled', 'skilled', 'skilled'],
      }),
    ).toBe('Skilled (all bots)');
    // the review says outright whether a level is for every bot or a mixed roster
    expect(
      botLevelText({ ...DEFAULT_GAME_SETTINGS, play: 'rumble', difficulty: 'skilled', rumbleMixed: false }),
    ).toBe('Skilled (all bots)');
    expect(
      botLevelText({ ...DEFAULT_GAME_SETTINGS, play: 'rumble', difficulty: 'skilled', rumbleMixed: true }),
    ).toBe('Mixed roster: Casual to Nightmare');
  });

  it('Home has Quick Start first, then Play, Learn to Play and the two small utilities, and no invented online features', () => {
    const html = render(HomeScreen);
    for (const t of ['home-quick', 'home-play', 'home-academy', 'home-settings-icon', 'home-mute'])
      expect(html).toContain(`data-testid="${t}"`);
    const at = (t: string) => html.indexOf(`data-testid="${t}"`);
    expect(at('home-quick')).toBeLessThan(at('home-play'));
    expect(at('home-play')).toBeLessThan(at('home-academy'));
    // the Quick Start is the dominant button; the Music Data Saver shortcut and the mode rows are not on Home
    expect(html).toMatch(/class="mn-home-play"[^>]*data-testid="home-quick"/);
    for (const t of ['home-rumble', 'home-classic', 'quick-play', 'home-datasaver'])
      expect(html).not.toContain(`data-testid="${t}"`);
    expect(html).not.toContain('Classic Blast');
    expect(html).not.toMatch(/online|pvp|server status|reward|coins|₦|battle pass/i);
  });
});

describe('settings and academy', () => {
  it('the settings panel starts on Audio with the four volumes and offers four tabs', () => {
    const html = render(() => createElement(SettingsPanel));
    for (const t of ['audio', 'graphics', 'controls', 'access'])
      expect(html).toContain(`data-testid="settings-tab-${t}"`);
    for (const k of ['master', 'music', 'ambience', 'sfx'])
      expect(html).toContain(`data-testid="audio-${k}"`);
    expect(html).toContain('data-testid="settings-restore"');
  });

  it('the academy opens on Beginner, lists the sections and shows this device progress', () => {
    const html = render(AcademyScreen);
    for (const l of LESSONS.slice(0, 5)) expect(html).toContain(`data-testid="academy-lesson-${l.id}"`);
    for (const sec of ['quick', 'generators', 'classic', 'rumble', 'combat', 'advanced'])
      expect(html).toContain(`data-testid="academy-section-${sec}"`);
    expect(html).toContain('Beginner');
    expect(html).toContain('Advanced Training');
    expect(html).toContain(`0 / ${LESSONS.length} lessons completed`);
    const p = { completed: ['a'], skipped: ['b'] };
    expect(lessonStatus(p, 'a', 'c')).toBe('done');
    expect(lessonStatus(p, 'b', 'c')).toBe('skipped');
    expect(lessonStatus(p, 'c', 'c')).toBe('next');
    expect(lessonStatus(p, 'd', 'c')).toBe('new');
  });
});

describe('UR5 / UR10: arena card lines and blast shapes', () => {
  it('shortLighting keeps a short real phrase and never empties a line', () => {
    expect(shortLighting('Late afternoon, deep bridge shadow')).toBe('Late afternoon');
    expect(shortLighting('Hot, hazy mainland afternoon under tarpaulins and corrugated roofs')).toBe(
      'Hot, hazy mainland afternoon',
    );
    expect(shortLighting('Warm hazy afternoon over rail steel and old brick')).toBe('Warm hazy afternoon');
    expect(shortLighting('Clear coastal afternoon, the Link Bridge on the horizon')).toBe(
      'Clear coastal afternoon',
    );
    expect(shortLighting('Hard, clear midday sun')).toBe('Hard, clear midday sun');
    expect(shortLighting('Misty sunrise')).toBe('Misty sunrise');
  });

  it('the blast illustrations match the two rules: radial is round (21 tiles at range 2), cross is a plus (9)', () => {
    const radial = blastTiles('radial');
    const cross = blastTiles('cross');
    expect(cross).toHaveLength(9);
    expect(radial.length).toBeGreaterThan(cross.length);
    expect(radial).toContainEqual({ x: 1, y: 1 }); // a diagonal tile: radial reaches it, the cross does not
    expect(cross).not.toContainEqual({ x: 1, y: 1 });
    expect(radial).not.toContainEqual({ x: 2, y: 2 }); // the corner stays dark: a round shape
  });

  it('Choose Mode shows each game with its blast shape and marks the selected one', () => {
    const html = render(PlayScreen);
    expect(html).toContain('data-testid="blast-rumble"');
    expect(html).toContain('data-testid="blast-classic"');
    expect(html).toContain('Radial blast');
    expect(html).toContain('Cross blast');
    expect(html.match(/data-selected="true"/g) ?? []).toHaveLength(1);
  });
});
