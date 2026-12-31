/**
 * THE OBJECTIVE TILES of a mission: every tile the player has to stand on, collect from or blast, in any phase or leg.
 * The board is cleared of crates round them at the start, and the arena's falling goods never land on one afterwards
 * (decision RC22: a crate that dropped on Lagos Island's opened ledger or on its press drop hid under the marker and
 * silently refused the step for minutes).
 */
import { tileIndex } from '../grid';
import type { GameState } from '../types';
import { MISSION_DEFS } from './defs';
import type { MissionDef } from './defs';
import { fieldMissionOfRuntime } from './fieldDefs';
import type { FieldMissionDef } from './fieldDefs';

/** Every node tile of every phase of a mission (for the board preparation and the data tests). */
export function allNodeTiles(def: MissionDef): [number, number][] {
  const out: [number, number][] = [];
  for (const p of def.phases) {
    for (const n of p.nodes) out.push([n.x, n.y]);
    if (p.press) out.push([p.press.x, p.press.y]);
  }
  return out;
}

/** Every tile a field mission relies on being open: markers, exits, doors and their return tiles, start, posts. */
export function fieldTiles(def: FieldMissionDef): [number, number][] {
  const out: [number, number][] = [
    [def.start[0], def.start[1]],
    [def.returnMarker.x, def.returnMarker.y],
  ];
  for (const leg of def.legs) {
    if (leg.kind === 'reachMarkers') for (const mk of leg.markers) out.push([mk.x, mk.y]);
    if (leg.kind === 'escapeRoute') out.push([leg.exit.x, leg.exit.y]);
    if (leg.kind === 'holdArea') out.push([leg.area.x, leg.area.y]);
  }
  for (const d of def.doors) out.push([d.x, d.y], [d.returnTile[0], d.returnTile[1]]);
  return out;
}

/** The tile indices of this match's objectives (none outside missions). Pure: read from the mission's data. */
export function objectiveTiles(state: Pick<GameState, 'mission' | 'width'>): ReadonlySet<number> {
  const m = state.mission;
  if (!m) return NONE;
  const tiles = m.field ? fieldTiles(fieldMissionOfRuntime(m.field)) : allNodeTiles(MISSION_DEFS[m.id]);
  return new Set(tiles.map(([x, y]) => tileIndex(state, x, y)));
}
const NONE: ReadonlySet<number> = new Set();
