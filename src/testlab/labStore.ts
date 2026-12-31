/**
 * The Test Lab's own UI state (a small zustand store, apart from the game's `UiState`): which screen of the lab shows,
 * the level chosen per test, the feedback, the test that is running and the player-marker style.
 */
import { create } from 'zustand';
import { RUMBLE_ARENA_IDS, parseCombatProfile } from '../sim';
import type { CombatProfile } from '../sim';
import type { GameSettings } from '../app/settings';
import { loadFeedback } from './feedback';
import type { FeedbackMap, LabLevel } from './feedback';
import { realSettingsText } from './realSnapshot';
import { defaultRumbleConfig, realSettingsFrom, rumbleConfigOf } from './rumbleSetup';
import type { RumbleLabConfig, RumbleSource } from './rumbleSetup';

export interface LabRun {
  entryId: string;
  level: LabLevel;
}

/** The team-combat experiment's set-up (docs/TEAM_COMBAT_EXPERIMENT.md): same-target lockout A / B / C, the stage, the stage's hazards. */
export interface ExperimentLabConfig {
  profile: CombatProfile;
  arenaId: string;
  stageHazards: boolean;
}

export interface LabState {
  view: 'home' | 'entry';
  entryId: string | null;
  /** The level picked per test (absent = Normal). */
  levels: Record<string, LabLevel>;
  /** The set-up picked per test that offers several (absent = the first). */
  variants: Record<string, string>;
  feedback: FeedbackMap;
  /** The test started last. Stays set after it ends (the results panel needs it); cleared by "Return to Test Lab". */
  run: LabRun | null;
  /** The browser refused to keep the feedback (it still lives in this page). */
  feedbackUnsaved: boolean;
  /** The player's real saved settings, read once when the lab opened (null: none saved). Never written back. */
  realSettings: GameSettings | null;
  /** The City Rumble test's set-up (what a normal match would read from the settings). */
  rumble: RumbleLabConfig;
  rumbleSource: RumbleSource;
  /** The team-combat experiment entries' set-up. */
  experiment: ExperimentLabConfig;
  /** The Completed Tests list on Home is expanded. */
  completedOpen: boolean;
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function urlParam(name: string): string | null {
  try {
    return typeof location !== 'undefined' ? new URLSearchParams(location.search).get(name) : null;
  } catch {
    return null;
  }
}

/** The initial lab state (a function: the real-settings snapshot is read when the store is created). */
function initialLab(): LabState {
  const realSettings = realSettingsFrom(realSettingsText());
  return {
    view: 'home',
    entryId: null,
    levels: {},
    variants: {},
    feedback: loadFeedback(storage()),
    run: null,
    feedbackUnsaved: false,
    realSettings,
    // parity with a normal match: start from what the player really plays with, else from the game's own defaults
    rumble: realSettings ? rumbleConfigOf(realSettings) : defaultRumbleConfig(),
    rumbleSource: realSettings ? 'current' : 'defaults',
    experiment: {
      // `?combat=A|B|C` pre-selects the lockout profile; no rebuild is ever needed to change it
      profile: parseCombatProfile(urlParam('combat')) ?? 'baseline',
      arenaId: RUMBLE_ARENA_IDS.includes('rumbleOjuelegba') ? 'rumbleOjuelegba' : RUMBLE_ARENA_IDS[0]!,
      stageHazards: false,
    },
    completedOpen: false,
  };
}

export const useLab = create<LabState>(initialLab);

export const labPatch = (p: Partial<LabState>): void => useLab.setState(p);

export const levelOf = (s: Pick<LabState, 'levels'>, entryId: string): LabLevel =>
  s.levels[entryId] ?? 'normal';

export const variantOf = (s: Pick<LabState, 'variants'>, entryId: string): string | undefined =>
  s.variants[entryId];
