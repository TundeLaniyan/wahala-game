import type { MatchLoadState } from './matchLoader';
import { create } from 'zustand';
import type { InputSourceName } from '../input';
import type { ArsenalKind, CharacterId } from '../sim';
import type { CameraMode, QualityStatus, RenderStats } from '../render';
import type { CampaignUi } from './campaignState';
import type { HudSnapshot } from './hud';
import type { KillFeed } from './killFeed';
import { MENU_HOME } from './menu';
import type { MenuState } from './menu';
import { activeLoadout, hasSavedLoadouts, loadBook } from './loadouts';
import type { FighterLoadout, LoadoutBook } from './loadouts';
import { loadSettings } from './settings';
import type { GameSettings } from './settings';
import type { StreakRewardKind } from '../sim';
import type { Subtitle } from './subtitles';

export type Screen = 'title' | 'playing' | 'results';

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'good' | 'bad';
  expires: number;
  /** A kill-streak reward this notice is about: its icon is drawn next to the text (decision SK4). */
  icon?: StreakRewardKind;
}

/** A screen point in CSS pixels. */
export interface ScreenPoint {
  x: number;
  y: number;
}

export interface MatchSummary {
  /** Credited eliminations (sim `player.stats.kills`), index = player id. */
  eliminations: number[];
  /** The local player's deaths and assists (respawn modes show them). */
  deaths: number;
  assists: number;
  /** Seconds survived (respawn modes: the seconds played). */
  survivedSeconds: number;
  /** The local player won, or (Team Rumble) the local player's team won. */
  localWon: boolean;
}

/** What the Training Academy screen shows (null when it is closed). Owned by app/TutorialController. */
export interface TutorialView {
  /** Index into the Academy's lesson list. */
  lesson: number;
  lessonId: string;
  /** 'demo' = step 2 (the demonstration plays by itself); 'practice' = the human's attempt. */
  mode: 'demo' | 'practice';
  caption: string;
  step: string | null;
  beat: number;
  beats: number;
  /** The demo script has played to the end. */
  finished: boolean;
  practice: {
    tasks: { id: string; label: string; done: boolean }[];
    /** Index of the active task (== tasks.length once complete). */
    current: number;
    /** The active task's instruction, with device tokens ({A}, {B}, {holdA}, {holdB}, {move}) still to fill in. */
    instruction: string;
    /** Controls the active task is about (legend / touch highlights). */
    controls: string[];
    /** The latest corrective tip, or why the attempt failed. */
    guidance: string | null;
    /** The attempt failed and is about to restart from the latest checkpoint. */
    failed: boolean;
    /** Retries so far. */
    attempts: number;
    complete: boolean;
    character: CharacterId;
    characterChoice: boolean;
  } | null;
  /** A short message (praise for a finished task, lesson complete ...). */
  notice: string | null;
  /** Bumped on every (re)load so the UI can restart its animations. */
  run: number;
  /** Lesson ids completed / explicitly skipped on this device. */
  completed: string[];
  skipped: string[];
  /** The current lesson may be left forwards (completed or explicitly skipped). */
  canAdvance: boolean;
}

export interface UiState {
  screen: Screen;
  settings: GameSettings;
  hud: HudSnapshot | null;
  paused: boolean;
  /** An ONLINE match is being played (docs/ONLINE_INTEGRATION.md): the pause menu says the match keeps running and offers no Restart. */
  online: boolean;
  toasts: Toast[];
  /** The kill feed in the HUD rail: eliminations and assists, newest first (app/killFeed.ts). */
  killFeed: KillFeed;
  /** The voice line playing now, for the optional subtitles (shown only when settings.subtitles is on). */
  subtitle: Subtitle | null;
  /**
   * The playable board's corners on screen (far-left, far-right, near-right, near-left; renderer
   * `boardScreenCorners`), so the HUD keeps its notices beside the board. Null outside a match.
   */
  board: ScreenPoint[] | null;
  summary: MatchSummary | null;
  device: InputSourceName;
  touchCapable: boolean;
  portrait: boolean;
  stats: RenderStats | null;
  /** Smoothed ms per frame in sim / AI / render (shown with `?fps`). */
  timings: Record<string, number> | null;
  showStats: boolean;
  audioReady: boolean;
  /** Set when the game cannot run at all (e.g. WebGL unavailable). */
  fatal: string | null;
  /** 3D asset preload progress; null once finished or when not applicable. */
  loading: { done: number; total: number } | null;
  /** Bumped when the rendered 3D portraits become available so the UI re-reads them. */
  /**
   * Which outfit looks the player owns, as the account said it in this page visit (never stored). Offline and signed out:
   * nothing is owned. `note` is the quiet line about syncing.
   */
  looks: { signedIn: boolean; owned: string[]; note: string | null };
  portraitsVersion: number;
  /** The compact line describing the Quick Start match on its loading screen (decision QS1); null for every other start. */
  quickSummary: string | null;
  /** The loading screen's line for a Squad Skirmish / Hold the Junction start (its name and goal), else null. */
  loadNote: string | null;
  /** Debug `?cam=stadium`: forces the stadium follow camera; null = chosen per arena. */
  cameraOverride: CameraMode | null;
  /** City Rumble: fast-forwarding to the results after the local player went out. */
  skipping: boolean;
  /** How to Play (tutorial) state; null when it is closed. Never touches `settings`. */
  tutorial: TutorialView | null;
  /** Main-menu navigation (app/menu.ts): which menu screen shows while `screen` is 'title'. */
  menu: MenuState;
  /** The pause menu's Settings panel is open (Esc / Start close it instead of resuming). */
  pauseSettings: boolean;
  /** Combat test lab level of the running local Rumble (0 = off); the pause menu's selection. */
  combatLab: 0 | 1 | 2 | 3 | 4;
  /** The four saved loadouts and the working copy of the one being edited (app/loadouts.ts, app/loadoutActions.ts). */
  loadouts: { book: LoadoutBook; draft: FighterLoadout };
  /** Experimental generator arsenal of the running LOCAL match (pause-menu lab): your configuration and whether bots use it. */
  arsenalLab: { mine: ArsenalKind; bots: boolean };
  /** The match loading screen (app/matchLoader.ts): null when no start is in progress. */
  matchLoad: MatchLoadState | null;
  /** Graphics quality in use (null until the renderer exists): the Settings screen shows it. */
  quality: QualityStatus | null;
  /** One-player campaign (app/campaign.ts); null when the campaign flag is off or before it has loaded. */
  campaign: CampaignUi | null;
}

/**
 * The start-up settings and loadouts. A returning player's last-used loadout decides the fighter (so Quick Match and Start
 * use it); a player with no saved loadouts keeps the fighter they had (slot 1 starts as that fighter).
 */
function initialProfile(): { settings: GameSettings; loadouts: UiState['loadouts'] } {
  const settings = loadSettings();
  const book = loadBook(settings.character);
  const draft = { ...activeLoadout(book) };
  const restored = hasSavedLoadouts() && settings.character !== draft.fighter;
  return {
    settings: restored ? { ...settings, character: draft.fighter } : settings,
    loadouts: { book, draft },
  };
}
const initial = initialProfile();

/** UI-facing state. The simulation state itself is deliberately NOT stored in React state. */
export const useGameStore = create<UiState>(() => ({
  screen: 'title',
  settings: initial.settings,
  hud: null,
  paused: false,
  online: false,
  toasts: [],
  killFeed: [],
  subtitle: null,
  board: null,
  summary: null,
  device: 'keyboard',
  touchCapable: false,
  portrait: false,
  stats: null,
  timings: null,
  showStats: false,
  audioReady: false,
  fatal: null,
  loading: { done: 0, total: 1 },
  looks: { signedIn: false, owned: [], note: null },
  portraitsVersion: 0,
  quickSummary: null,
  loadNote: null,
  cameraOverride: null,
  skipping: false,
  tutorial: null,
  menu: MENU_HOME,
  pauseSettings: false,
  combatLab: 0,
  loadouts: initial.loadouts,
  arsenalLab: { mine: 'standard', bots: false },
  matchLoad: null,
  quality: null,
  campaign: null,
}));

export const patch = (p: Partial<UiState>): void => useGameStore.setState(p);
