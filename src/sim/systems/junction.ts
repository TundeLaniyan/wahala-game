/**
 * HOLD THE JUNCTION (team-combat experiment, docs/TEAM_COMBAT_EXPERIMENT.md, decision TC4). Two teams of four contest ONE
 * capture zone on a City Rumble stage.
 *
 *  - Every tick the living fighters of each team standing in the zone are counted (a dazed or protected fighter counts: the
 *    zone asks where a body IS, never what it can do).
 *  - Exactly one team present = it HOLDS the zone and earns a point per full second; two or more teams present =
 *    CONTESTED, nobody scores and nobody's progress is lost; nobody present = EMPTY.
 *  - The first team to `targetPoints` wins at once. At the clock the team with more points wins; EQUAL points is a draw
 *    (there is no sudden death here: kills never score, so a kill lead cannot break a tie honestly).
 *  - Eliminations matter only through the respawn delay of the Team ruleset: a fallen fighter is out of the zone until the
 *    respawn, which is what lets a squad's generator and punches clear it.
 *
 * Pure and deterministic: a function of the state and the tick, no RNG. Inert (never called) without `state.junction`.
 */
import { tileIndex } from '../grid';
import { Tile } from '../types';
import type { GameState, JunctionState, SimEvent } from '../types';
import { JUNCTION_RULES } from '../teamExperiment';
import type { Rect } from '../teamExperiment';
import { endMatch } from './matchResult';

/** The zone's state for a freshly built board (concrete tiles are left out of `tiles`). */
export function createJunction(state: GameState, zone: Rect): JunctionState {
  const tiles: number[] = [];
  for (let y = zone[1]; y <= zone[3]; y++)
    for (let x = zone[0]; x <= zone[2]; x++)
      if (state.tiles[tileIndex(state, x, y)] !== Tile.Hard) tiles.push(tileIndex(state, x, y));
  const teams = Math.max(2, ...state.players.map((p) => p.team + 1));
  return {
    zone: [zone[0], zone[1], zone[2], zone[3]],
    tiles,
    targetPoints: JUNCTION_RULES.targetPoints,
    heldTicks: Array.from({ length: teams }, () => 0),
    points: Array.from({ length: teams }, () => 0),
    present: Array.from({ length: teams }, () => 0),
    holder: -1,
  };
}

/** Is (x, y) inside the capture zone's rectangle? */
export const inJunctionZone = (j: Pick<JunctionState, 'zone'>, x: number, y: number): boolean =>
  x >= j.zone[0] && x <= j.zone[2] && y >= j.zone[1] && y <= j.zone[3];

/** Who holds the zone given how many of each team stand in it: a team index, -1 empty, -2 contested. */
export function holderOf(present: readonly number[]): number {
  let holder = -1;
  for (let t = 0; t < present.length; t++) {
    if (present[t]! <= 0) continue;
    if (holder !== -1) return -2;
    holder = t;
  }
  return holder;
}

/** One tick of the zone: presence, holder, points and the end of the match. Called once per playing tick before the end check. */
export function updateJunction(state: GameState, events: SimEvent[]): void {
  const j = state.junction;
  if (!j || state.match.phase !== 'playing') return;
  j.present.fill(0);
  for (const p of state.players) {
    if (!p.alive || p.team < 0 || !inJunctionZone(j, p.x, p.y)) continue;
    j.present[p.team] = (j.present[p.team] ?? 0) + 1;
  }
  const holder = holderOf(j.present);
  if (holder !== j.holder) {
    j.holder = holder;
    events.push({ type: 'junctionHolder', holder });
  }
  if (holder >= 0) {
    j.heldTicks[holder] = (j.heldTicks[holder] ?? 0) + 1;
    const whole = Math.floor(j.heldTicks[holder]! / JUNCTION_RULES.ticksPerPoint);
    if (whole > (j.points[holder] ?? 0)) {
      j.points[holder] = whole;
      events.push({ type: 'junctionPoint', team: holder, points: whole });
    }
  }
}

/**
 * The match end of Hold the Junction: a team on the target wins at once; at the clock the higher score wins and equal
 * scores are a draw. Returns true when it ended the match (the caller then skips the kill-based rules).
 */
export function evaluateJunction(state: GameState, events: SimEvent[]): boolean {
  const j = state.junction;
  if (!j) return false;
  const top = Math.max(...j.points);
  const leaders = j.points.flatMap((v, t) => (v === top ? [t] : []));
  if (top >= j.targetPoints && leaders.length === 1) {
    endMatch(state, { kind: 'teamWin', team: leaders[0]! }, events);
    return true;
  }
  if (state.match.playTicks >= state.config.match.durationTicks) {
    endMatch(
      state,
      leaders.length === 1 ? { kind: 'teamWin', team: leaders[0]! } : { kind: 'draw', reason: 'tie' },
      events,
    );
    return true;
  }
  return false;
}
