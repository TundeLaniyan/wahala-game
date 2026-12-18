/**
 * What the City Rumble minimap shows, as a pure projection of the game state (unit-tested). It only
 * uses public information: the board, the closing city, live hazards and where everybody stands.
 * Pickups are never drawn (hidden ones must not leak, and revealed ones would only be clutter).
 */
import { Tile, missionView } from '../sim';
import type { GameState, MissionNodeKind, MissionNodeState, MissionWarningView } from '../sim';

export interface MinimapGeometry {
  cols: number;
  rows: number;
  /** CSS pixels per tile. */
  cell: number;
  width: number;
  height: number;
  /** The board tile drawn at the map's top-left corner (a mission sector's crop; 0, 0 = the whole board). */
  x0: number;
  y0: number;
}

/**
 * The largest whole-pixel cell that fits `cols` x `rows` tiles into maxW x maxH CSS pixels (at least 2). `origin` is the
 * board tile at the map's top-left (a cropped map, `minimapCrop`).
 */
export function minimapGeometry(
  cols: number,
  rows: number,
  maxW: number,
  maxH: number,
  origin: { x0: number; y0: number } = { x0: 0, y0: 0 },
): MinimapGeometry {
  const cell = Math.max(2, Math.floor(Math.min(maxW / cols, maxH / rows)));
  return { cols, rows, cell, width: cols * cell, height: rows * cell, x0: origin.x0, y0: origin.y0 };
}

/** Centre of tile (x, y) in minimap pixels (fractional tiles allowed for moving players). */
export function tileToMinimap(geo: MinimapGeometry, x: number, y: number): { x: number; y: number } {
  return { x: (x - geo.x0 + 0.5) * geo.cell, y: (y - geo.y0 + 0.5) * geo.cell };
}

/** Is board tile (x, y) on the map (inside its crop)? */
export function onMinimap(geo: MinimapGeometry, x: number, y: number): boolean {
  return x >= geo.x0 && y >= geo.y0 && x < geo.x0 + geo.cols && y < geo.y0 + geo.rows;
}

/**
 * The part of the board the map shows: a mission sector's clip (its rects plus the margin the camera may show,
 * docs/CAMPAIGN_SECTOR_AI.md), else the whole board.
 */
export function minimapCrop(state: Pick<GameState, 'sector' | 'width' | 'height'>): {
  x0: number;
  y0: number;
  cols: number;
  rows: number;
} {
  const c = state.sector?.clip;
  if (!c) return { x0: 0, y0: 0, cols: state.width, rows: state.height };
  return { x0: c.x0, y0: c.y0, cols: c.x1 - c.x0 + 1, rows: c.y1 - c.y0 + 1 };
}

export interface MinimapPlayer {
  id: number;
  slot: number;
  /** Team Rumble team (-1 = free-for-all): the dot takes the team colour. */
  team: number;
  x: number;
  y: number;
  kind: 'local' | 'focus' | 'rival';
  /**
   * Team matches, relative to the viewer (the local fighter): 'self', an 'ally' (drawn as a disc) or a 'rival' (drawn as a
   * diamond), so the SHAPE says who is who without the colour (docs/TEAM_COMBAT_EXPERIMENT.md, decision TC6). null outside
   * team matches.
   */
  relation: 'self' | 'ally' | 'rival' | null;
}

/** Hold the Junction: the capture zone and who holds it (team index; -1 empty, -2 contested). */
export interface MinimapJunction {
  zone: readonly [number, number, number, number];
  holder: number;
}

/** A campaign mission's picture for the map: its objective nodes, telegraphed warning tiles and the boss. */
export interface MinimapMission {
  nodes: {
    id: string;
    x: number;
    y: number;
    state: MissionNodeState;
    press: boolean;
    /** Field missions: how the node completes (a door is drawn as a square) and whether it is the CURRENT objective. */
    kind: MissionNodeKind | null;
    current: boolean;
  }[];
  warnings: { kind: MissionWarningView['kind']; tiles: number[]; urgent: boolean }[];
  boss: { x: number; y: number; mode: 'shielded' | 'exposed' | 'defeated' } | null;
}

/** A warning this close (ticks) to landing blinks fast on the map. */
export const MINIMAP_URGENT_TICKS = 120;

/** The mission layer of the map (null outside a mission). Public information only: the sim's own mission view. */
export function minimapMission(state: GameState): MinimapMission | null {
  const view = missionView(state);
  if (!view) return null;
  const b = state.players[view.boss.playerId];
  return {
    nodes: view.nodes.map((n) => ({
      id: n.id,
      x: n.x,
      y: n.y,
      state: n.state,
      press: n.id === 'press',
      kind: n.kind ?? null,
      current: !!view.fieldGoal && view.fieldGoal.nodeId === n.id,
    })),
    warnings: view.warnings.map((w) => ({
      kind: w.kind,
      tiles: w.tiles,
      urgent: w.remainingTicks <= MINIMAP_URGENT_TICKS,
    })),
    boss:
      b && (b.alive || view.boss.defeated)
        ? {
            x: b.x,
            y: b.y,
            mode: view.boss.defeated ? 'defeated' : view.boss.exposed ? 'exposed' : 'shielded',
          }
        : null,
  };
}

export interface MinimapLayers {
  players: MinimapPlayer[];
  /** Grounded generators and burning tiles near the followed player. */
  generators: { x: number; y: number }[];
  flames: { x: number; y: number }[];
  /** Tile indices: soft blocks (crates) still standing. */
  soft: number[];
  /** Tile indices: concrete that the closing city has added. */
  crushed: number[];
  /** Tile indices: a mission sector's barricades (drawn as walls, never as the closing city). */
  barricade: number[];
  /** Tile indices: telegraphed and about to land. */
  warning: number[];
  /** Tile indices: the next stretch of the ring (landing within `soonSeconds`). */
  closingSoon: number[];
  /** Tile indices of live stage hazards (traffic lanes ...). */
  hazards: number[];
  /** The square that never closes, once the city has started closing (null before / without one). */
  core: { x0: number; y0: number; w: number; h: number } | null;
  /** Campaign mission: objective nodes, warning tiles and the boss (null outside a mission). */
  mission: MinimapMission | null;
  /** Hold the Junction: the zone (null in every other match). */
  junction: MinimapJunction | null;
}

/** Hazards and generators further than this (Chebyshev tiles) from the followed player are left out. */
export const NEAR_TILES = 10;

/**
 * `layout` is the arena's original layout rows (to tell the city's new concrete from buildings);
 * `focusId` is whoever the camera follows (the local player, or the survivor being watched).
 */
export function minimapLayers(
  state: GameState,
  layout: readonly string[],
  localId: number,
  focusId: number,
  soonSeconds = 8,
  /**
   * A campaign mission's discovered tiles (ui/minimapDiscovery.ts): crates, concrete, barricades, hazards, generators,
   * flames and rivals on tiles not yet discovered are left out. Warnings, the closing city and the mission layer
   * (objectives, telegraphed strikes, the boss) always show. Absent = everything is known (City Rumble).
   */
  known?: (x: number, y: number) => boolean,
): MinimapLayers {
  const w = state.width;
  const focus = state.players[focusId] ?? state.players[localId];
  const seen = known ?? (() => true);
  const seenAt = (i: number): boolean => seen(i % w, Math.floor(i / w));
  const near = (x: number, y: number): boolean =>
    seen(x, y) && (!focus || (Math.abs(x - focus.x) <= NEAR_TILES && Math.abs(y - focus.y) <= NEAR_TILES));

  const players: MinimapPlayer[] = [];
  for (const p of state.players) {
    if (!p.alive) continue;
    if (p.id !== localId && p.id !== focusId && !seen(p.x, p.y)) continue;
    const viewerTeam = state.players[localId]?.team ?? -1;
    players.push({
      id: p.id,
      slot: p.slot,
      team: p.team,
      x: p.x,
      y: p.y,
      kind: p.id === localId ? 'local' : p.id === focusId ? 'focus' : 'rival',
      relation:
        p.team < 0 || viewerTeam < 0
          ? null
          : p.id === localId
            ? 'self'
            : p.team === viewerTeam
              ? 'ally'
              : 'rival',
    });
  }
  // local and watched players are drawn last (on top)
  const rank = { rival: 0, focus: 1, local: 2 } as const;
  players.sort((a, b) => rank[a.kind] - rank[b.kind] || a.id - b.id);

  const soft: number[] = [];
  const crushed: number[] = [];
  const barricade: number[] = [];
  const closed = new Set(state.sector?.blocked ?? []);
  for (let i = 0; i < state.tiles.length; i++) {
    const t = state.tiles[i];
    if (known && !seenAt(i)) continue;
    if (t === Tile.Soft) soft.push(i);
    else if (t === Tile.Hard && closed.has(i)) barricade.push(i);
    else if (t === Tile.Hard && layout[Math.floor(i / w)]?.[i % w] !== '#') crushed.push(i);
  }

  const crush = state.crush;
  const warning = crush ? crush.pending.map((p) => p.index) : [];
  const closingSoon: number[] = [];
  if (crush && state.match.phase === 'playing') {
    const until = state.match.playTicks + soonSeconds * 60;
    for (let j = crush.next; j < crush.order.length && crush.warnAt[j]! <= until; j++) {
      const i = crush.order[j]!;
      if (state.tiles[i] !== Tile.Hard) closingSoon.push(i);
    }
  }
  let core: MinimapLayers['core'] = null;
  const keep = state.config.crush.keepCore;
  if (crush && keep && state.match.playTicks >= crush.warnAt[0]! - 10 * 60) {
    core = {
      x0: keep.x0 ?? (w - keep.w) / 2,
      y0: keep.y0 ?? (state.height - keep.h) / 2,
      w: keep.w,
      h: keep.h,
    };
  }

  const hazards: number[] = [];
  for (const e of state.stage.events) {
    if (e.kind === 'drop') continue;
    for (const t of e.tiles) if (seenAt(t)) hazards.push(t);
  }

  return {
    players,
    generators: state.generators
      .filter((g) => g.carriedBy === null && near(g.x, g.y))
      .map((g) => ({ x: g.x, y: g.y })),
    flames: state.flames.filter((f) => near(f.x, f.y)).map((f) => ({ x: f.x, y: f.y })),
    soft,
    crushed,
    barricade,
    warning,
    closingSoon,
    hazards,
    core,
    mission: minimapMission(state),
    junction: state.junction ? { zone: state.junction.zone, holder: state.junction.holder } : null,
  };
}
