import {
  CHARACTER_IDS,
  DIFFICULTIES,
  EXPERIMENTAL_ARENA_IDS,
  RUMBLE_ARENA_IDS,
  STANDARD_ARENA_IDS,
} from '../sim';
import type { CharacterId, Difficulty } from '../sim';
import { QUALITY_SETTINGS } from '../render/quality';
import type { CameraView, QualitySetting } from '../render';
import { MOVE_ASSIST_SETTINGS, MOVE_STYLES } from '../input/moveAssist';
import type { MoveAssistSetting, MoveStyle } from '../input/moveAssist';

export type SubtitleMode = 'off' | 'on' | 'large';
export const SUBTITLE_MODES: readonly SubtitleMode[] = ['off', 'on', 'large'];

/** V2: which game the main menu starts. City Rumble is the flagship; Classic Battle the quick 4-player game. */
export type PlayKind = 'rumble' | 'classic';
export type RumbleModeSetting = 'survival' | 'deathmatch' | 'team' | 'squad' | 'junction';
export const RUMBLE_MODE_SETTINGS: readonly RumbleModeSetting[] = [
  'deathmatch',
  'squad',
  'junction',
  'survival',
  'team',
];
/** V2 camera shake: 'auto' = off on touch devices, subtle on desktop. */
export type ShakeSetting = 'auto' | 'off' | 'subtle';

export interface GameSettings {
  /** V2: the game the Play button starts. */
  play: PlayKind;
  /** Standard arenas: 2-4 competitors (one human). */
  competitors: 2 | 3 | 4;
  /** City Rumble: total competitors (one human plus bots). */
  rumbleCompetitors: 8 | 16 | 24 | 32;
  /** Overall bot level (City Rumble preset; Classic default for every bot). Default Rookie. */
  difficulty: Difficulty;
  /** V2 Classic: the level of each bot (index 0 = bot slot 1); missing entries use `difficulty`. */
  botDifficulties: Difficulty[];
  /** V2 City Rumble: spread the roster around the preset level (mixed-difficulty roster). */
  rumbleMixed: boolean;
  /**
   * City Rumble mode (decision MD1; the ids are the sim's rulesets): 'deathmatch' = Free-for-All (the default),
   * 'squad' = Squad Skirmish, 'junction' = Hold the Junction (app/rumbleModes.ts maps those two to the Team ruleset and
   * its format), 'survival' = Last Player Standing, 'team' = the 16 v 16 Team Deathmatch. Length (3 or 5 minutes) is
   * Free-for-All's and Team Deathmatch's, friendly fire Team Deathmatch's only; the two team modes have their own.
   */
  rumbleMode: RumbleModeSetting;
  rumbleMinutes: 3 | 5;
  friendlyFire: boolean;
  /** V2 City Rumble stage. */
  rumbleArenaId: string;
  character: CharacterId;
  /** Classic Battle arena (one of the nine standard arenas, or the Mobile Test Arena). */
  arenaId: string;
  crowdThrows: boolean;
  /** Graphics: 'auto' (adaptive, default) or a fixed preset from Very Low to High (render/quality.ts). */
  quality: QualitySetting;
  musicVolume: number;
  sfxVolume: number;
  muted: boolean;
  touchControls: 'auto' | 'on' | 'off';
  /** Stadium-mode camera only: the follow camera, or the whole arena. Standard matches ignore it. */
  cameraView: CameraView;
  /** Subtitles for the voice line playing now (beside the board, never over it): off (default), on, or large text. */
  subtitles: SubtitleMode;
  /** V2: camera shake (mobile default off). */
  shake: ShakeSetting;
  /** V2: tutorial narration (approved voice clips) on/off. */
  narration: boolean;
  /**
   * Campaign story cards: play a card's narration clip on its own when one exists (default off; no clips ship yet,
   * so it does nothing today). The text and the Listen button never depend on it.
   */
  campaignNarration: boolean;
  /** Campaign story cards: show the Listen button (disabled when no clip exists). Off hides it. */
  campaignListen: boolean;
  /** Rumble Evolution: assisted movement (decisions RE-A). Auto = on for touch, the plain corner buffer with keyboard / gamepad. */
  moveAssist: MoveAssistSetting;
  /** Decision AS4: the touchscreen thumb's style - standard (cardinal + corner help) or beginner (adds buffering and emergency replanning). */
  moveStyle: MoveStyle;
  /** On-screen controls size (decision NV3): Large grows the two buttons and the thumbstick by 15 %. */
  controlSize: 'normal' | 'large';
  /**
   * Data Saver (docs/MOBILE_PERFORMANCE.md): 'on' plays the smaller 96 kbps music files (about half the music bytes per match);
   * 'auto' (default) turns itself on only when the browser's own Data Saver (`navigator.connection.saveData`) is on.
   * Network only: graphics and battery are the Graphics quality setting, and the simulation never sees either.
   */
  dataSaver: 'auto' | 'on' | 'off';
  /** Short vibration on a touch button press and when you are hurt, where the device supports it (decision NV4). */
  vibration: 'on' | 'off';
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  play: 'rumble',
  competitors: 4,
  rumbleCompetitors: 16,
  difficulty: 'rookie',
  botDifficulties: ['rookie', 'rookie', 'rookie'],
  rumbleMixed: false,
  rumbleMode: 'deathmatch',
  rumbleMinutes: 5,
  friendlyFire: false,
  rumbleArenaId: 'rumbleOshodi',
  character: 'streetBaller',
  arenaId: 'danfoBusPark',
  crowdThrows: false,
  quality: 'auto',
  musicVolume: 0.7,
  sfxVolume: 0.9,
  muted: false,
  touchControls: 'auto',
  cameraView: 'action',
  subtitles: 'off',
  shake: 'auto',
  narration: true,
  campaignNarration: false,
  campaignListen: true,
  moveAssist: 'auto',
  moveStyle: 'standard',
  controlSize: 'normal',
  vibration: 'on',
  dataSaver: 'auto',
};

export const SETTINGS_KEY = 'wahala.settings.v1';
const KEY = SETTINGS_KEY;

/** City Rumble roster sizes offered by the menu. */
export const RUMBLE_SIZES = [8, 16, 24, 32] as const;

/**
 * The device / presentation preferences (Settings screen), as opposed to the match setup. "Restore
 * defaults" resets exactly these; the chosen game, fighter, arena and bots are never touched by it.
 */
export const PREFERENCE_KEYS = [
  'quality',
  'touchControls',
  'cameraView',
  'subtitles',
  'shake',
  'narration',
  'campaignNarration',
  'campaignListen',
  'muted',
  'moveAssist',
  'moveStyle',
  'controlSize',
  'vibration',
  'dataSaver',
] as const;
export type PreferenceKey = (typeof PREFERENCE_KEYS)[number];

export function preferenceDefaults(): Pick<GameSettings, PreferenceKey> {
  const d = DEFAULT_GAME_SETTINGS;
  return {
    quality: d.quality,
    touchControls: d.touchControls,
    cameraView: d.cameraView,
    subtitles: d.subtitles,
    shake: d.shake,
    narration: d.narration,
    campaignNarration: d.campaignNarration,
    campaignListen: d.campaignListen,
    muted: d.muted,
    moveAssist: d.moveAssist,
    moveStyle: d.moveStyle,
    controlSize: d.controlSize,
    vibration: d.vibration,
    dataSaver: d.dataSaver,
  };
}

/** Is Data Saver in effect? 'on'; or 'auto' while the browser's own Data Saver is on (`saveData`, Chrome / Android). */
export function dataSaverActive(
  setting: GameSettings['dataSaver'],
  nav: unknown = typeof navigator === 'undefined' ? undefined : navigator,
): boolean {
  const saveData =
    (nav as { connection?: { saveData?: boolean } } | undefined)?.connection?.saveData === true;
  return setting === 'on' || (setting === 'auto' && saveData);
}

const oneOf = <T>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;
const bool = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);

/**
 * Repairs any value the menu could not have produced (an old or hand-edited save, a removed arena) so a
 * match can always start: each bad field falls back to its default, valid fields are kept.
 */
export function sanitizeSettings(s: GameSettings): GameSettings {
  const d = DEFAULT_GAME_SETTINGS;
  const classicArenas = [...STANDARD_ARENA_IDS, ...EXPERIMENTAL_ARENA_IDS];
  const difficulty = migrateDifficulty(s.difficulty, d.difficulty);
  const bots = Array.isArray(s.botDifficulties) ? s.botDifficulties : [];
  // decision CC2: the blast shape belongs to the ruleset; a `rumbleBlast` key in an old save is silently dropped
  const { rumbleBlast: _legacyBlast, ...kept } = s as GameSettings & { rumbleBlast?: unknown };
  return {
    ...kept,
    play: oneOf(s.play, ['rumble', 'classic'] as const, d.play),
    competitors: oneOf(s.competitors, [2, 3, 4] as const, d.competitors),
    rumbleCompetitors: oneOf(s.rumbleCompetitors, RUMBLE_SIZES, d.rumbleCompetitors),
    difficulty,
    botDifficulties: [0, 1, 2].map((i) => migrateDifficulty(bots[i], difficulty)),
    rumbleMixed: bool(s.rumbleMixed, d.rumbleMixed),
    rumbleMode: oneOf(s.rumbleMode, RUMBLE_MODE_SETTINGS, d.rumbleMode),
    rumbleMinutes: oneOf(s.rumbleMinutes, [3, 5] as const, d.rumbleMinutes),
    friendlyFire: bool(s.friendlyFire, d.friendlyFire),
    rumbleArenaId: oneOf(s.rumbleArenaId, RUMBLE_ARENA_IDS, RUMBLE_ARENA_IDS[0] ?? d.rumbleArenaId),
    character: oneOf(s.character, CHARACTER_IDS, d.character),
    arenaId: oneOf(s.arenaId, classicArenas, d.arenaId),
    crowdThrows: bool(s.crowdThrows, d.crowdThrows),
    quality: oneOf(s.quality, QUALITY_SETTINGS, d.quality),
    muted: bool(s.muted, d.muted),
    touchControls: oneOf(s.touchControls, ['auto', 'on', 'off'] as const, d.touchControls),
    cameraView: oneOf(s.cameraView, ['action', 'overview'] as const, d.cameraView),
    subtitles: oneOf(s.subtitles, SUBTITLE_MODES, 'off'),
    shake: oneOf(s.shake, ['auto', 'off', 'subtle'] as const, d.shake),
    narration: bool(s.narration, d.narration),
    campaignNarration: bool(s.campaignNarration, d.campaignNarration),
    campaignListen: bool(s.campaignListen, d.campaignListen),
    moveAssist: oneOf(s.moveAssist, MOVE_ASSIST_SETTINGS, d.moveAssist),
    moveStyle: oneOf(s.moveStyle, MOVE_STYLES, d.moveStyle),
    controlSize: oneOf(s.controlSize, ['normal', 'large'] as const, d.controlSize),
    vibration: oneOf(s.vibration, ['on', 'off'] as const, d.vibration),
    dataSaver: oneOf(s.dataSaver, ['auto', 'on', 'off'] as const, d.dataSaver),
  };
}

/** Whether a player has played or set something up before (offers the "Quick play" shortcut). */
export function hasSavedSettings(): boolean {
  try {
    return !!globalThis.localStorage?.getItem(KEY);
  } catch {
    return false;
  }
}

/** Pre-V2 saved levels map onto the nearest V2 level (never silently to Rookie). */
const LEGACY_DIFFICULTY: Readonly<Record<string, Difficulty>> = {
  easy: 'beginner',
  medium: 'standard',
  hard: 'expert',
};

export function migrateDifficulty(value: unknown, fallback: Difficulty): Difficulty {
  if (typeof value !== 'string') return fallback;
  if ((DIFFICULTIES as readonly string[]).includes(value)) return value as Difficulty;
  return LEGACY_DIFFICULTY[value] ?? fallback;
}

export function loadSettings(): GameSettings {
  try {
    return parseSettings(globalThis.localStorage?.getItem(KEY) ?? null);
  } catch {
    return { ...DEFAULT_GAME_SETTINGS };
  }
}

/**
 * The settings a saved JSON text stands for (repaired and migrated exactly as `loadSettings` does; null or unreadable
 * text gives the defaults). Pure, so the Test Lab can read the player's real saved settings from a text it captured.
 */
export function parseSettings(raw: string | null): GameSettings {
  try {
    if (!raw) return { ...DEFAULT_GAME_SETTINGS };
    const saved = JSON.parse(raw) as Partial<GameSettings> & { mode?: unknown; arenaId?: string };
    const merged = { ...DEFAULT_GAME_SETTINGS, ...saved };
    if (!SUBTITLE_MODES.includes(merged.subtitles)) merged.subtitles = 'off';
    merged.difficulty = migrateDifficulty(saved.difficulty, DEFAULT_GAME_SETTINGS.difficulty);
    const bots = Array.isArray(saved.botDifficulties) ? saved.botDifficulties : [];
    merged.botDifficulties = [0, 1, 2].map((i) => migrateDifficulty(bots[i], merged.difficulty));
    // pre-V2 saves kept City Rumble in `arenaId` and a Classic Timer / Wahala Crush choice in `mode`
    if (saved.arenaId === 'cityRumble') {
      merged.arenaId = DEFAULT_GAME_SETTINGS.arenaId;
      merged.play = 'rumble';
    }
    delete (merged as { mode?: unknown }).mode;
    return sanitizeSettings(merged);
  } catch {
    return { ...DEFAULT_GAME_SETTINGS };
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage unavailable (private mode): settings simply do not persist */
  }
}
