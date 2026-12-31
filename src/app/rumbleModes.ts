/**
 * The City Rumble mode setting (one saved choice, `GameSettings.rumbleMode`) read as the simulation's rules, and the
 * plain words of the two team modes, SQUAD SKIRMISH and HOLD THE JUNCTION (decisions RC2-RC3). Every number comes from
 * the sim's own data (`TEAM_FORMATS`, `JUNCTION_RULES`). Pure and unit-tested: offline menu, HUD, results and the online
 * room all read this.
 */
import { JUNCTION_RULES, TEAM_FORMATS } from '../sim';
import type { GameSettings, RumbleModeSetting } from './settings';

export type TeamModeId = Extract<RumbleModeSetting, 'squad' | 'junction'>;

/** The team format a mode plays, or null for the three shipped rulesets. */
export const teamModeOf = (mode: string | undefined): TeamModeId | null =>
  mode === 'squad' || mode === 'junction' ? mode : null;

/** The sim ruleset behind a menu mode, and the team format for the two team modes (absent for the others). */
export function rumbleRuleset(mode: RumbleModeSetting): {
  game: 'survival' | 'deathmatch' | 'team';
  teamFormat?: TeamModeId;
} {
  const format = teamModeOf(mode);
  return format ? { game: 'team', teamFormat: format } : { game: mode as 'survival' | 'deathmatch' | 'team' };
}

const clockOf = (sec: number): string => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

export interface TeamModeText {
  name: string;
  /** "4 squads of 4" / "4 v 4". */
  size: string;
  /** Total competitors. */
  fighters: number;
  /** The format's own clock. */
  minutes: number;
  /** Who is with you and against you. */
  sides: string;
  /** What to do. */
  todo: string;
  /** How the match is won. */
  win: string;
  /** The countdown banner over the HUD rail ("HEAD: body"). */
  banner: string;
}

export function teamModeText(mode: TeamModeId): TeamModeText {
  const f = TEAM_FORMATS[mode];
  const sec = f.durationSec!;
  const allies = f.perTeam - 1;
  const rivals = f.fighters - f.perTeam;
  const base = { name: f.name, fighters: f.fighters, minutes: sec / 60 };
  if (mode === 'squad')
    return {
      ...base,
      size: `${f.teams} squads of ${f.perTeam}`,
      sides: `You and ${allies} AI allies against ${rivals} rivals in ${f.teams - 1} other squads.`,
      todo: 'Take rivals out. Every elimination scores for your squad.',
      win: `Most squad eliminations at ${clockOf(sec)} wins. Level at the top goes to sudden death.`,
      banner: `${f.name.toUpperCase()}: most squad eliminations wins`,
    };
  return {
    ...base,
    size: `${f.perTeam} v ${f.perTeam}`,
    sides: `You and ${allies} AI allies against ${rivals} rivals.`,
    todo: 'Hold the marked zone with no rival inside: one point each second. Contested or empty, nobody scores.',
    win: `First to ${JUNCTION_RULES.targetPoints} points wins, or the higher score at ${clockOf(sec)}. Level points are a draw.`,
    banner: `${f.name.toUpperCase()}: hold the zone alone, first to ${JUNCTION_RULES.targetPoints} points`,
  };
}

/** The loading screen's line for a team mode, null for every other match. */
export function loadNoteFor(s: Pick<GameSettings, 'play' | 'rumbleMode'>): string | null {
  const format = s.play === 'rumble' ? teamModeOf(s.rumbleMode) : null;
  return format ? `${teamModeText(format).name} · ${teamModeText(format).win}` : null;
}
