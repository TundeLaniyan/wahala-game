/**
 * Ebute-Metta: DISPATCH WINDOWS. Dispatch switches stand on the platforms beside the track lanes.
 *  - a switch only counts inside a timed rail WINDOW: every `cycleTicks` a railcar is telegraphed on a track lane
 *    (the arena's own `train` stage hazard: lane lights, bell and horn, >= 3.5 s ahead, one step from a track-free tile),
 *    runs through, and once the lane is clear the window opens for `openTicks`;
 *  - inside the window the human throws a switch with a BLAST (decision BX4): a generator blast of the human's that
 *    reaches the switch while the window is open throws it; outside the window the switch is locked and a blast is
 *    wasted (time the fuse: lay it about three seconds before the window opens, or as it opens);
 *  - phase 1: 2 of 3; phase 2: 3 of 4 (shorter windows); phase 3: all 4, a thrown switch resets after `rearmTicks`.
 * The arena's own scheduled trains are switched off for this mission: the windows are the trains.
 */
import { getArena } from '../../arenas';
import type { StageHazardDef } from '../../arenas';
import { tileIndex } from '../../grid';
import type { GameState, StageEvent } from '../../types';
import { completeNode, escapeSteps, livingHuman, newNode, resetNode, walkTicks } from '../ctx';
import type { MissionCtx } from '../ctx';
import type { MissionRail, RailWindowView } from '../types';
import { freshBlasts, nearestNode } from './types';
import type { Objective } from './types';

type TrainDef = Extract<StageHazardDef, { kind: 'sweep' }>;

/** The arena's railcar hazard (definition index and data), or null when it has none. */
export function trainHazard(state: Pick<GameState, 'arenaId'>): { index: number; def: TrainDef } | null {
  const defs = getArena(state.arenaId).stageHazards;
  const index = defs.findIndex((d) => d.kind === 'sweep' && d.style === 'train');
  return index < 0 ? null : { index, def: defs[index] as TrainDef };
}

/** Tile indices of a train route of the arena (for the warning view). */
export function trainLane(state: GameState, route: number): number[] {
  const t = trainHazard(state);
  if (!t) return [];
  const r = t.def.routes[route % t.def.routes.length]!;
  return r.map(([x, y]) => tileIndex(state, x, y));
}

function newRail(state: GameState, delay: number): MissionRail {
  return {
    nextCycleAt: state.tick + delay,
    trainAt: -1,
    openAt: -1,
    closeAt: -1,
    open: false,
    route: 0,
    cycles: 0,
  };
}

function startCycle(ctx: MissionCtx, rail: MissionRail): void {
  const { state, pd } = ctx;
  const hazard = trainHazard(state);
  if (!hazard) {
    rail.nextCycleAt = state.tick + pd.cycleTicks;
    return;
  }
  const route = rail.cycles % hazard.def.routes.length;
  const lane = trainLane(state, route);
  const human = livingHuman(state);
  const warn = pd.warnTicks;
  if (human) {
    const steps = escapeSteps(state, new Set(lane), human.y * state.width + human.x, 6);
    if (steps === Infinity || walkTicks(state, human, steps) > warn - 12) {
      rail.nextCycleAt = state.tick + 60; // someone is boxed in on the track: look again in a second
      return;
    }
  }
  const stepTicks = hazard.def.stepTicks;
  const transit = lane.length * stepTicks;
  rail.route = route;
  rail.trainAt = state.tick + warn;
  rail.openAt = rail.trainAt + transit + 30;
  rail.closeAt = rail.openAt + pd.openTicks;
  rail.nextCycleAt = Math.max(state.tick + pd.cycleTicks, rail.closeAt + 60);
  const first = lane[0]!;
  const second = lane[1] ?? first;
  const dx = (second % state.width) - (first % state.width);
  const dy = Math.floor(second / state.width) - Math.floor(first / state.width);
  const ev: StageEvent = {
    id: state.nextId++,
    hazard: hazard.index,
    kind: 'sweep',
    style: 'train',
    tiles: lane,
    dir: dx > 0 ? 'right' : dx < 0 ? 'left' : dy > 0 ? 'down' : dy < 0 ? 'up' : null,
    warnTick: state.tick,
    startTick: rail.trainAt,
    endTick: rail.trainAt + transit,
    eventId: state.nextEventId++,
    index: -1,
    stepRemaining: 0,
    stepTicks,
  };
  state.stage.events.push(ev);
  ctx.events.push({ type: 'stageWarning', event: { ...ev, tiles: [...ev.tiles] } });
  ctx.events.push({
    type: 'missionWarning',
    warning: {
      kind: 'window',
      x: first % state.width,
      y: Math.floor(first / state.width),
      tiles: [...lane],
      remainingTicks: warn,
    },
  });
}

/** The HUD stops saying "lay now" this long before the last useful tick (a press takes a moment). */
const LAY_MARGIN_TICKS = 6;

/** When the window opens or closes, and whether a generator laid now lands in it (for the view; changes nothing). */
export function railWindowView(ctx: MissionCtx): RailWindowView | null {
  const { state, m, pd } = ctx;
  const rail = m.rail;
  if (!rail || m.phaseState !== 'active') return null;
  const fuse = state.config.generator.fuseTicks;
  let openAt = rail.openAt;
  let closeAt = rail.closeAt;
  if (rail.trainAt < 0) {
    // between two railcars: the next one is announced at `nextCycleAt`, runs through, and the window follows
    const hazard = trainHazard(state);
    if (!hazard) return null;
    const lane = hazard.def.routes[rail.cycles % hazard.def.routes.length]!;
    openAt = Math.max(state.tick, rail.nextCycleAt) + pd.warnTicks + lane.length * hazard.def.stepTicks + 30;
    closeAt = openAt + pd.openTicks;
  }
  const lands = state.tick + fuse;
  return {
    open: rail.open,
    remainingTicks: Math.max(0, (rail.open ? closeAt : openAt) - state.tick),
    layNow: lands >= openAt && lands + LAY_MARGIN_TICKS <= closeAt,
  };
}

export const dispatchWindows: Objective = {
  label: 'switches thrown',

  setup(ctx) {
    const { m, def, state } = ctx;
    m.nodes = def.phases[m.phase].nodes.map((d) => newNode(d, -1, state.width, 0));
    m.rail = newRail(state, 120);
  },

  update(ctx) {
    const { state, m, pd } = ctx;
    const rail = m.rail ?? (m.rail = newRail(state, 120));
    if (!rail.open && rail.trainAt < 0 && state.tick >= rail.nextCycleAt) startCycle(ctx, rail);
    if (rail.trainAt >= 0 && !rail.open && state.tick >= rail.openAt) rail.open = true;
    if (rail.open && state.tick >= rail.closeAt) {
      rail.open = false;
      rail.trainAt = -1;
      rail.cycles++;
    }
    for (const node of m.nodes) {
      if (node.done) {
        if (pd.rearmTicks > 0 && state.tick - node.doneAt >= pd.rearmTicks) resetNode(ctx, node);
        continue;
      }
      if (freshBlasts(ctx, node).length > 0 && rail.open) completeNode(ctx, node);
    }
  },

  done: (ctx) => ctx.m.nodes.filter((n) => n.done).length,

  nodeView(ctx, node) {
    if (node.done) return { state: 'done', fraction: 1 };
    return { state: ctx.m.rail?.open ? 'live' : 'locked', fraction: 0 };
  },

  runnerTarget: (ctx, runner) => nearestNode(ctx.m.nodes, runner, (n) => !n.done),
};
