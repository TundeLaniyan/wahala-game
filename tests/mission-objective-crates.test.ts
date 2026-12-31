/**
 * Decision RC22: the arena's falling goods never land on a mission's objective tile. Before, a crate could drop on
 * Lagos Island's opened ledger, or on its press drop, hidden under the marker: the player stood beside it, the step was
 * refused and nothing said why (measured: up to 4.5 minutes of an 8-minute fight).
 */
import { describe, expect, it } from 'vitest';
import { getArena, tick } from '../src/sim';
import type { GameState, MissionSpec } from '../src/sim';
import { objectiveTiles } from '../src/sim/mission/objectiveTiles';
import { inSector } from '../src/sim/mission/sector';
import { Tile } from '../src/sim/types';
import { newMission } from './mission-helpers';

const dropping = (s: GameState): boolean => getArena(s.arenaId).stageHazards.some((h) => h.kind === 'drop');

/** A board where the only open floor (bar `spare` tiles, spread over it) is the objectives: goods have nowhere else to fall. */
function crowded(spec: MissionSpec, seed: number, spare: number): { state: GameState; spares: Set<number> } {
  const state = newMission(spec, { seed, stage: true });
  const objectives = objectiveTiles(state);
  const layout = getArena(state.arenaId).layout;
  const open = state.tiles.flatMap((t, i) => {
    const x = i % state.width;
    const y = Math.floor(i / state.width);
    if (t !== Tile.Empty || objectives.has(i) || !inSector(state, x, y) || layout[y]![x] === '=') return [];
    return state.players.some((p) => Math.abs(p.x - x) + Math.abs(p.y - y) < 4) ? [] : [i];
  });
  const spares = new Set(open.filter((_, k) => k % Math.floor(open.length / spare) === 0));
  state.tiles.forEach((t, i) => {
    if (t === Tile.Empty && !objectives.has(i) && !spares.has(i)) state.tiles[i] = Tile.Soft;
  });
  return { state, spares };
}

const SPECS: MissionSpec[] = [
  { id: 'oshodi' },
  { id: 'mushin' },
  { id: 'fadeyiSomolu' },
  { id: 'ebuteMetta' },
  { id: 'lagosIsland' },
  { id: 'lekki' },
];

describe('falling goods and mission objectives', () => {
  it.each(SPECS)('$id: goods fall, never on a ledger, relay, switch or press drop', (spec) => {
    let landed = 0;
    for (const seed of [3, 4, 5]) {
      const { state, spares } = crowded(spec, seed, 12);
      expect(dropping(state)).toBe(true);
      const objectives = objectiveTiles(state);
      expect(objectives.size).toBeGreaterThan(0);
      for (let i = 0; i < 60 * 45 && state.match.phase === 'playing'; i++) {
        for (const e of tick(state, {})) {
          if (e.type === 'stageWarning' && e.event.kind === 'drop')
            expect(e.event.tiles.filter((t) => objectives.has(t))).toEqual([]); // not even announced there
          if (e.type !== 'stageBlockDropped') continue;
          landed++;
          expect(spares.has(e.y * state.width + e.x), `${spec.id} ${e.x},${e.y}`).toBe(true);
        }
      }
      for (const i of objectives) expect(state.tiles[i]).not.toBe(Tile.Soft);
    }
    expect(landed).toBeGreaterThan(0);
  });

  it('outside missions there are no objective tiles, so nothing else changes', () => {
    expect(objectiveTiles({ width: 58 }).size).toBe(0);
  });
});
