import type {
  CharacterId,
  CombatProfile,
  DeepPartial,
  Difficulty,
  GameConfig,
  GameKind,
  GameOptions,
  MatchSettings,
  PlayerSetup,
  TeamFormat,
} from '../sim';
import {
  CHARACTER_IDS,
  DIFFICULTIES,
  TEAM_FORMATS,
  SUDDEN_DEATH_TEST_ARENA,
  SUDDEN_DEATH_TEST_CONFIG,
  SUDDEN_DEATH_TEST_PLAYERS,
  SUDDEN_DEATH_TEST_SETTINGS,
  TEAM_MODE_PROFILE,
  createRng,
  getArena,
  shuffle,
} from '../sim';
import { rumbleRuleset, teamModeOf } from './rumbleModes';
import type { GameSettings } from './settings';

const BOT_NAMES = [
  'Chi_Boy',
  'T_Blaze',
  'Yaba_King',
  'Ola_99',
  'Naija_Ace',
  'Lagos_Lad',
  'Sade_X',
  'Kunle_Z',
  'Ife_Star',
  'Danfo_Dan',
  'Bisi_Boom',
  'Agbero_1',
  'Mama_Put',
  'Tunde_T',
  'Chioma_C',
  'Okada_Oga',
  'Ikeja_Ice',
  'Bode_Blast',
  'Amaka_A',
  'Surulere_S',
  'Eko_Elite',
  'Ngozi_N',
  'Femi_Fuse',
  'Kemi_K',
  'Obalende_O',
  'Zainab_Z',
  'Mushin_Max',
  'Dayo_D',
  'Emeka_E',
  'Yemi_Y',
  'Ajah_Ace',
  'Funke_F',
];

/** The arena the Play button starts: the chosen City Rumble stage or the Classic Battle arena. */
export function matchArenaId(settings: GameSettings): string {
  if (settings.play === 'rumble') return settings.rumbleArenaId;
  return getArena(settings.arenaId).kind === 'rumble' ? 'danfoBusPark' : settings.arenaId;
}

/**
 * The match rules for the chosen game, built fresh from the saved menu settings for every start (so
 * nothing carries over between match types): Classic = last standing with the mandatory Wahala Crush;
 * City Rumble = the chosen Survival / Deathmatch / Team Rumble. Friendly fire only exists in Team
 * Rumble and the 3 / 5 minute clock only in the respawn modes. Squad Skirmish and Hold the Junction are Team
 * matches with a format, the team-mode lockout profile, their own clock and no friendly fire; no other mode carries
 * those two keys.
 */
export function matchRules(settings: GameSettings): Partial<MatchSettings> & { game: GameKind } {
  const rumble = getArena(matchArenaId(settings)).kind === 'rumble';
  const ruleset = rumble ? rumbleRuleset(settings.rumbleMode) : null;
  const format = ruleset?.teamFormat;
  const game: GameKind = ruleset?.game ?? 'classic';
  const timed = game === 'deathmatch' || game === 'team';
  return {
    game,
    // Wahala Crush is mandatory in every standard match (no Classic Timer choice any more); the
    // respawn modes never close in (createGame turns it off for them)
    mode: 'crush',
    friendlyFire: game === 'team' && !format && settings.friendlyFire,
    teamCount: 2,
    durationSec: format ? TEAM_FORMATS[format].durationSec : timed ? settings.rumbleMinutes * 60 : null,
    crowdThrows: settings.crowdThrows,
    ...(format ? { teamFormat: format, combatProfile: TEAM_MODE_PROFILE } : {}),
  };
}

/** A temporary local test match the menu can start instead of the saved setup (never saved, never online). */
export type MatchVariant = 'suddenDeathTest';

/**
 * The Sudden Death test match (decisions SD-T, SD-U): the player's own fighter and bot level, on the test's City Rumble
 * stage, with exactly two bots. The menu's saved settings are read, never written, so the next ordinary match is the one they chose.
 */
export function suddenDeathTestSetup(settings: GameSettings): {
  settings: GameSettings;
  arenaId: string;
  rules: Partial<MatchSettings> & { game: GameKind };
  config: DeepPartial<GameConfig>;
} {
  const test: GameSettings = {
    ...settings,
    play: 'rumble',
    // SUDDEN_DEATH_TEST_PLAYERS: the human and exactly two bots (not one of the menu's Rumble sizes), all at one level
    rumbleCompetitors: SUDDEN_DEATH_TEST_PLAYERS as unknown as GameSettings['rumbleCompetitors'],
    rumbleMixed: false,
    rumbleMode: 'survival', // never a team mode: those fix their own fighter count and carry a format
    rumbleArenaId: SUDDEN_DEATH_TEST_ARENA,
  };
  return {
    settings: test,
    arenaId: SUDDEN_DEATH_TEST_ARENA,
    rules: { ...matchRules(test), ...SUDDEN_DEATH_TEST_SETTINGS, game: 'survival' },
    config: SUDDEN_DEATH_TEST_CONFIG,
  };
}

/** Total competitors for the chosen game (City Rumble has its own count; the two team modes fix theirs). */
export function competitorCount(settings: GameSettings): number {
  if (getArena(matchArenaId(settings)).kind !== 'rumble') return settings.competitors;
  const format = teamModeOf(settings.rumbleMode);
  return format ? TEAM_FORMATS[format].fighters : settings.rumbleCompetitors;
}

/**
 * Level of bot slot `i` (1-based). Classic: each bot has its own level. City Rumble: the preset, or with
 * the mixed roster a deterministic spread of one level either side of it (never 31 manual choices).
 */
export function botDifficulty(settings: GameSettings, i: number): Difficulty {
  if (settings.play === 'classic') return settings.botDifficulties[i - 1] ?? settings.difficulty;
  if (!settings.rumbleMixed) return settings.difficulty;
  const at = DIFFICULTIES.indexOf(settings.difficulty);
  const spread = MIXED_SPREAD[i % MIXED_SPREAD.length]!;
  return DIFFICULTIES[Math.max(0, Math.min(DIFFICULTIES.length - 1, at + spread))]!;
}

/** Levels above / below the chosen one that a mixed City Rumble roster uses, by bot slot (cycled). */
export const MIXED_SPREAD: readonly number[] = [0, -1, 1, 0, -2, 2, 0, 1, -1];

/** Human takes slot 0; bots get the other characters first (so portraits stay distinct) and unique handles. */
export function buildPlayers(settings: GameSettings, seed: number): PlayerSetup[] {
  const rng = createRng(seed ^ 0x5bd1e995);
  const names = shuffle(rng, BOT_NAMES);
  const others = CHARACTER_IDS.filter((c) => c !== settings.character);
  const pool: CharacterId[] = [...shuffle(rng, others), ...shuffle(rng, CHARACTER_IDS)];
  while (pool.length < 32) pool.push(...shuffle(rng, CHARACTER_IDS));
  const players: PlayerSetup[] = [{ name: 'YOU', characterId: settings.character, isBot: false }];
  const count = competitorCount(settings);
  for (let i = 1; i < count; i++) {
    players.push({
      name: names[i - 1]!,
      characterId: pool[i - 1]!,
      isBot: true,
      difficulty: botDifficulty(settings, i),
    });
  }
  return players;
}

/**
 * The `createGame` options of an ordinary local match (not a variant, mission or raid) for these settings and seed: the
 * arena, the roster and the rules. The one place both the main menu's Start Match and the Test Lab's City Rumble reach
 * (decision TL6), so the same settings and seed are always the same match.
 */
export function buildMatchOptions(settings: GameSettings, seed: number): GameOptions {
  return {
    seed,
    arenaId: matchArenaId(settings),
    players: buildPlayers(settings, seed),
    settings: matchRules(settings),
  };
}

/**
 * A LOCAL team-combat experiment (docs/TEAM_COMBAT_EXPERIMENT.md): which team format on which stage, with which same-target lockout
 * profile. Only the Test Lab builds one (the normal menu plays the two team modes through `matchRules`, with the fixed
 * profile), and an online client never chooses a profile (the server does).
 */
export interface MatchExperiment {
  format: TeamFormat;
  profile: CombatProfile;
  arenaId: string;
  /** The stage's own hazards (oil, potholes ...). Off by default so the experiment is the only variable. */
  stageHazards: boolean;
}

/**
 * The settings and `createGame` options of `experiment`: a normal Team Rumble through `buildMatchOptions` (so the roster,
 * bots and rules are the ordinary ones) with the format's fighter count and the two experiment switches. The deployed
 * 16 v 16 keeps its 32 fighters. Friendly fire is off in every format.
 */
export function experimentSetup(
  settings: GameSettings,
  experiment: MatchExperiment,
  seed: number,
): { settings: GameSettings; options: GameOptions } {
  const fighters = TEAM_FORMATS[experiment.format].fighters || 32;
  const base: GameSettings = {
    ...settings,
    play: 'rumble',
    rumbleMode: 'team',
    rumbleArenaId: experiment.arenaId,
    rumbleCompetitors: fighters as unknown as GameSettings['rumbleCompetitors'],
    rumbleMixed: false,
    friendlyFire: false,
  };
  const options = buildMatchOptions(base, seed);
  return {
    settings: base,
    options: {
      ...options,
      settings: {
        ...options.settings,
        teamFormat: experiment.format,
        combatProfile: experiment.profile,
        stageHazards: experiment.stageHazards,
        // the format's own clock; the deployed 16 v 16 keeps the game's 3 minutes
        durationSec: TEAM_FORMATS[experiment.format].durationSec ?? 180,
      },
    },
  };
}
