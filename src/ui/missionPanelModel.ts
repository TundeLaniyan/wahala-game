/**
 * Display model of the campaign mission panel in the HUD rail (decision HC5): phase pips, the objective with its
 * progress, the phase's callout, the boss's status, lives, time and the incoming warnings. A pure function of the
 * sim's read-only `MissionView` (src/sim/mission/types.ts); it invents no numbers and no rules.
 */
import type { FieldGoalVerb, MissionView, MissionWarningView, ObjectiveKind } from '../sim';
import { FIELD_VERB_TAG, fieldCounter, fieldNotes, fieldTargetText, holdReadout } from '../app/fieldGoal';
import type { HoldReadout } from '../app/fieldGoal';

/** The verb of each district's objective, as the panel's heading says it. */
export const OBJECTIVE_LABEL: Readonly<Record<ObjectiveKind, string>> = {
  // every boss objective is broken by blasts (decision BX4)
  dispatchRelays: 'BLAST THE RELAYS',
  supplyRoutes: 'DESTROY THE PARTS STACKS',
  junctionAccess: 'BLAST THE TOLL BOXES',
  evidenceRun: 'BLAST THE CABINETS, DELIVER THE LEDGERS',
  contingencyGrid: 'BLAST THE SYSTEMS IN ORDER',
  dispatchWindows: 'BLAST THE SWITCHES IN THE RAIL WINDOWS',
  controlPoints: 'BLAST THE CONTROL POINTS',
  fieldRoute: 'FOLLOW THE ROUTE',
};

export const WARNING_LABEL: Readonly<Record<MissionWarningView['kind'], string>> = {
  strike: 'STRIKE',
  convoy: 'CONVOY',
  window: 'RAILCAR', // it counts down to the railcar; the window opens once the lane is clear (RC25)
  contingency: 'CONTINGENCY',
  reinforce: 'REINFORCEMENTS',
};

/** At most this many warnings are listed (the soonest first). */
export const MISSION_WARNINGS_MAX = 3;
/** A warning this close (seconds) is drawn urgent. */
export const MISSION_WARNING_URGENT_SECONDS = 3;

export interface MissionPip {
  index: 0 | 1 | 2;
  state: 'done' | 'active' | 'todo';
}

export interface MissionBossStatus {
  state: 'shielded' | 'exposed' | 'defeated';
  /** "BOSS SHIELDED", "BOSS EXPOSED 0:08", "BOSS DEFEATED". */
  label: string;
  /** Seconds of the exposed window left (only while exposed). */
  seconds: number | null;
  /**
   * Boss missions (decisions BX1-BX3; absent when the view carries no hits): the blasts still needed ("BLASTS LEFT 2/3")
   * and, while exposed, what to do now in a few words.
   */
  hits?: { left: number; max: number; label: string };
  /** "BREAK THE OBJECTIVE TO EXPOSE" / "RUNNING TO RESTORE" / "RESTORING: BLAST NOW" */
  hint?: string;
  /** Ebute Metta: a generator laid now goes off inside the rail window (the hint is drawn as a go signal). */
  go?: boolean;
}

export interface MissionWarningLine {
  kind: MissionWarningView['kind'];
  /** "CONVOY 4s" */
  label: string;
  seconds: number;
  urgent: boolean;
}

export interface MissionPanelModel {
  pips: MissionPip[];
  /** "PHASE 2 OF 3" */
  phaseLabel: string;
  objective: string;
  progress: { done: number; goal: number; label: string; fraction: number; text: string };
  callout: string | null;
  boss: MissionBossStatus;
  /** "LIVES 2/3": lives left of the maximum. */
  lives: { left: number; max: number; label: string };
  /** "4:12" */
  time: { seconds: number; label: string };
  warnings: MissionWarningLine[];
  /** The mission is over: the panel says how. */
  outcome: 'won' | 'lost' | 'timeout' | null;
  /** A boss mission shows the boss status; a section field mission has no boss (the row is left out). */
  showBoss: boolean;
  /** Field missions: the current objective in plain terms (docs/CHECKPOINT_CLARITY.md); null otherwise. */
  field: FieldGoalModel | null;
}

/** The field objective block: tag + target (+ the checkpoint's place), the door hold, short notes. */
export interface FieldGoalModel {
  verb: FieldGoalVerb;
  /** GO TO / HOLD / DEFEAT / ESCAPE / RETURN */
  tag: string;
  /** "CHECKPOINT A", "DISPATCH DEPOT DOOR", "2 ENEMIES LEFT" */
  target: string;
  /** "1 OF 3" (checkpoints only) */
  step: string | null;
  hold: HoldReadout | null;
  notes: string[];
}

/** The field objective block of a field mission view (null for a boss mission or once the mission is over). */
export function fieldGoalModel(view: MissionView | null): FieldGoalModel | null {
  const goal = view?.fieldGoal;
  if (!view || view.format !== 'field' || !goal || view.outcome) return null;
  return {
    verb: goal.verb,
    tag: FIELD_VERB_TAG[goal.verb],
    target: fieldTargetText(goal),
    step: fieldCounter(goal),
    hold: goal.hold ? holdReadout(goal.hold) : null,
    notes: fieldNotes(goal),
  };
}

const clock = (sec: number): string => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const seconds = (ticks: number): number => Math.max(0, Math.ceil(ticks / 60));

/** The rail window line (decision RC25): when it opens or closes, and when to lay for the blast to land in it. */
export function railWindowHint(view: MissionView): { text: string; go: boolean } | null {
  const w = view.railWindow;
  if (!w) return null;
  const s = seconds(w.remainingTicks);
  const text = w.open ? `WINDOW OPEN ${s}s` : `WINDOW OPENS IN ${s}s`;
  return { text: `${text}: ${w.layNow ? 'LAY NOW' : w.open ? 'TOO LATE TO LAY' : 'WAIT'}`, go: w.layNow };
}

/** Everything the rail panel shows, from the sim's mission view. */
export function missionPanelModel(view: MissionView): MissionPanelModel {
  const finished = view.phaseState === 'exposed' || view.phaseState === 'won';
  const pips: MissionPip[] = ([0, 1, 2] as const).map((index) => ({
    index,
    state:
      index < view.phase || (index === view.phase && finished)
        ? 'done'
        : index === view.phase
          ? 'active'
          : 'todo',
  }));

  const { done, goal, label } = view.progress;
  const fraction = goal > 0 ? Math.min(1, Math.max(0, done / goal)) : 0;

  const rail = railWindowHint(view);
  const b = view.boss;
  const base: MissionBossStatus = b.defeated
    ? { state: 'defeated', label: 'BOSS DEFEATED', seconds: null }
    : b.exposed
      ? {
          state: 'exposed',
          label: `BOSS EXPOSED ${clock(seconds(b.exposedRemainingTicks))}`,
          seconds: seconds(b.exposedRemainingTicks),
        }
      : { state: 'shielded', label: 'BOSS SHIELDED', seconds: null };
  const boss: MissionBossStatus =
    b.maxHits !== undefined && b.hitsLeft !== undefined && !b.defeated
      ? {
          ...base,
          hits: { left: b.hitsLeft, max: b.maxHits, label: `BLASTS LEFT ${b.hitsLeft}/${b.maxHits}` },
          hint: b.exposed
            ? b.restoring
              ? 'RESTORING: BLAST NOW'
              : 'RUNNING TO RESTORE'
            : (rail?.text ?? 'BREAK THE OBJECTIVE TO EXPOSE'),
          ...(rail?.go ? { go: true } : {}),
        }
      : base;

  const left = Math.max(0, view.lives.max - view.lives.used);
  const warnings = view.warnings
    .map((w): MissionWarningLine => {
      const s = seconds(w.remainingTicks);
      return {
        kind: w.kind,
        label: `${WARNING_LABEL[w.kind]} ${s}s`,
        seconds: s,
        urgent: s <= MISSION_WARNING_URGENT_SECONDS,
      };
    })
    .sort((a, c) => a.seconds - c.seconds)
    .slice(0, MISSION_WARNINGS_MAX);

  return {
    pips,
    phaseLabel: `PHASE ${view.phase + 1} OF ${view.phaseCount}`,
    objective: OBJECTIVE_LABEL[view.objective],
    progress: { done, goal, label, fraction, text: `${done}/${goal} ${label}` },
    callout: view.callout && view.callout.length > 0 ? view.callout : null,
    boss,
    lives: { left, max: view.lives.max, label: `LIVES ${left}/${view.lives.max}` },
    time: { seconds: view.timeRemainingSec, label: clock(view.timeRemainingSec) },
    warnings,
    outcome: view.outcome?.result ?? null,
    showBoss: view.format !== 'field',
    field: fieldGoalModel(view),
  };
}
