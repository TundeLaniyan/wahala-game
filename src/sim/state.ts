import { freshStreakRewards } from './data/streaks';
import { CAMPAIGN_CONFIG, DEFAULT_CONFIG, mergeConfig, ticks } from './config';
import { normaliseLoadoutBonus, seatBaseCapacity, seatBaseRange } from './systems/loadout';
import type { GameConfig } from './config';
import { CHARACTERS } from './data/characters';
import { vitalsFor } from './systems/campaignDamage';
import { DEFAULT_ARENA_ID, getArena } from './arenas';
import type { ArenaDef, StageHazardDef } from './arenas';
import { tileIndex } from './grid';
import { nextFloat, nextInt, seedToState, weightedPick } from './rng';
import { NO_TEAM, Tile } from './types';
import { activeFormat, assignTeams, modeConfig, modeShrinks } from './modes';
import { TEAM_FORMATS, planFormat } from './teamExperiment';
import { createJunction } from './systems/junction';
import { missionConfigLayer } from './mission/build';
import { missionArenaId } from './mission/arena';
import { createFieldMissionState } from './mission/fieldState';
import { createMissionState } from './mission/state';
import { missionSectorOf } from './mission/sectors';
import { applySector, inSector } from './mission/sector';
import { raidArenaId, raidConfigLayer } from './raid/build';
import { createRaidState } from './raid/state';
import type {
  CrushState,
  EndgameTrapState,
  GameOptions,
  GameState,
  MatchSettings,
  PickupKind,
  Player,
  PlayerSetup,
  StageState,
  TrapTile,
} from './types';

export const DEFAULT_SETTINGS: MatchSettings = {
  game: 'classic',
  friendlyFire: false,
  teamCount: 2,
  durationSec: null,
  mode: 'classic',
  crowdThrows: false,
  stageHazards: true,
};

/** `GameState.spawnUsedAt` value of a spawn nobody has respawned on yet. */
export const NEVER_USED = -1e9;

export const MIN_PLAYERS = 1;
/** The largest supported match (City Rumble). Each arena has its own `maxPlayers` (standard arenas: 4). */
export const MAX_PLAYERS = 32;

/** Campaign upgrades ride only on mission seats (decision PR3): every other ruleset drops them here. */
function missionSeat(setup: PlayerSetup, settings: MatchSettings): PlayerSetup {
  if (setup.loadoutBonus === undefined || settings.game === 'mission') return setup;
  const { loadoutBonus: _dropped, ...rest } = setup;
  void _dropped;
  return rest;
}

export function createPlayer(id: number, setup: PlayerSetup, arena: ArenaDef, config: GameConfig): Player {
  const spawn = arena.spawns[id]!;
  const facing = spawn.x < arena.layout[0]!.length / 2 ? 'right' : 'left';
  const characterId = setup.characterId in CHARACTERS ? setup.characterId : 'streetBaller';
  const bonus = normaliseLoadoutBonus(setup.loadoutBonus);
  const seat = { loadoutBonus: bonus };
  return {
    ...(bonus ? { loadoutBonus: bonus } : {}),
    id,
    slot: id,
    name: setup.name,
    characterId,
    isBot: setup.isBot,
    x: spawn.x,
    y: spawn.y,
    facing,
    stepFromX: spawn.x,
    stepFromY: spawn.y,
    stepRemaining: 0,
    stepTotal: config.movement.stepTicksBySpeedLevel[0]!,
    alive: true,
    eliminatedTick: null,
    elimination: null,
    eliminatedBy: null,
    team: setup.team ?? NO_TEAM,
    stats: { kills: 0, deaths: 0, assists: 0, lastKillTick: -1, streak: 0 },
    recentHits: [],
    respawnAt: null,
    protectedUntil: 0,
    spectator: null,
    range: seatBaseRange(seat, config.generator),
    capacity: seatBaseCapacity(seat, config.generator),
    speedLevel: 0,
    contact: null,
    contactReadyTick: 0,
    grip: false,
    remote: false,
    killSwitchCharges: 0,
    sneakers: false,
    hotFuel: false,
    armour: 0,
    squareTier: 0,
    mounted: false,
    jumpReadyTick: 0,
    slide: null,
    hasVoucher: false,
    voucherKind: 'danfo',
    carrying: null,
    dazedUntil: 0,
    dazeImmuneUntil: 0,
    skillReadyTick: 0,
    knockedUntil: 0,
    knockdownImmuneUntil: 0,
    streakRewards: freshStreakRewards(),
    lifePerks: [],
    lastPlaceTick: -1e9,
    attack: null,
    meleeLock: {},
    attacks: { ...setup.attacks },
    rootedUntil: 0,
    slow: null,
    attackCooldowns: {},
    attackRecovery: {},
    lastAttack: null,
    slowImmuneUntil: 0,
    localChampion: null,
    localChampionImmuneUntil: 0,
    curse: null,
    entryUntil: null,
    immune: [],
    teleportReadyTick: 0,
    teleportPending: null,
    // campaign seats only (decision CC1): health from the enemy kind or the setup; multiplayer seats carry neither key
    ...campaignFields(setup, config),
  };
}

function campaignFields(
  setup: PlayerSetup,
  config: GameConfig,
): Pick<Player, 'vitals' | 'enemyKind' | 'enemyVariant'> {
  const vitals = vitalsFor(setup, config);
  if (!vitals) return {};
  if (!setup.enemyKind) return { vitals };
  return setup.enemyVariant
    ? { vitals, enemyKind: setup.enemyKind, enemyVariant: setup.enemyVariant }
    : { vitals, enemyKind: setup.enemyKind };
}

/** Builds a fresh match. Same options + seed always produce an identical state. */
export function createGame(options: GameOptions): GameState {
  const arena = getArena(
    options.arenaId ??
      (options.mission
        ? missionArenaId(options.mission)
        : options.raid
          ? raidArenaId(options.raid.raidId)
          : DEFAULT_ARENA_ID),
  );
  const max = Math.min(MAX_PLAYERS, arena.maxPlayers, arena.spawns.length);
  if (options.players.length < MIN_PLAYERS || options.players.length > max) {
    throw new Error(`${arena.name} supports ${MIN_PLAYERS}-${max} competitors`);
  }
  const settings: MatchSettings = { ...DEFAULT_SETTINGS, ...options.settings };
  if (options.mission) settings.game = 'mission';
  if (options.raid) settings.game = 'raid';
  // arena rules (Power Yard blasts, City Rumble timing ...), then the ruleset (Rumble modes), then the mission's
  // clock and crate density, then any test/tutorial override
  // campaign tuning rides in the config only when the match is a campaign one (mission / raid ruleset, a vitals seat, or a
  // test override), so a normal match's serialised state is exactly what it was
  const campaign =
    settings.game === 'mission' ||
    settings.game === 'raid' ||
    options.config?.campaign !== undefined ||
    options.players.some((p) => p.maxHp !== undefined || p.enemyKind !== undefined);
  const ruled = mergeConfig(
    mergeConfig(campaign ? { ...DEFAULT_CONFIG, campaign: CAMPAIGN_CONFIG } : DEFAULT_CONFIG, arena.config),
    modeConfig(settings, arena),
  );
  const layered = options.mission
    ? mergeConfig(ruled, missionConfigLayer(options.mission))
    : options.raid
      ? mergeConfig(ruled, raidConfigLayer(options.raid))
      : ruled;
  const config = mergeConfig(layered, options.config);
  if (arena.forcedMode) settings.mode = arena.forcedMode;
  if (!modeShrinks(settings)) settings.mode = 'classic';
  const width = arena.layout[0]!.length;
  const height = arena.layout.length;
  // TEAM-COMBAT EXPERIMENT: a Squad Skirmish / Hold the Junction match plans its own spawns, teams and zone (no RNG)
  const format = activeFormat(settings);
  const plan = format ? planFormat(format, arena) : null;
  if (format && plan && options.players.length !== TEAM_FORMATS[format].fighters)
    throw new Error(`${TEAM_FORMATS[format].name} is ${TEAM_FORMATS[format].fighters} fighters`);
  const teams = plan ? plan.teams : assignTeams(settings, arena, options.players.length);
  const playArena: ArenaDef = plan ? { ...arena, spawns: plan.respawnSpawns } : arena;

  const state: GameState = {
    tick: 0,
    seed: options.seed,
    rngState: seedToState(options.seed),
    config,
    settings,
    arenaId: arena.id,
    width,
    height,
    tiles: new Array<number>(width * height).fill(Tile.Empty),
    hidden: {},
    supplies: [],
    knockdowns: [],
    floorHazards: {},
    endgameTraps: { waves: [], liveAt: [], warned: 0, live: 0, warnings: [] },
    players: options.players.map((setup, id) =>
      createPlayer(
        id,
        missionSeat({ ...setup, team: setup.team ?? teams[id]! }, settings),
        playArena,
        config,
      ),
    ),
    generators: [],
    flames: [],
    blasts: [],
    pickups: [],
    vehicles: [],
    crush: null,
    crowd: null,
    stage: { nextAt: [], events: [], enabled: settings.stageHazards },
    nextId: 1,
    nextEventId: 1,
    spawnUsedAt: playArena.spawns.map(() => NEVER_USED),
    match: {
      phase: 'countdown',
      playTicks: 0,
      countdownRemaining: config.match.countdownTicks,
      endedTick: null,
      result: null,
      suddenDeath: null,
    },
  };

  buildTiles(state, arena);
  assignHiddenPickups(state);
  placeSupplies(state, arena);
  // a campaign mission's sector (the part of the district it is played in): barricades become concrete before the
  // floor hazards, the endgame traps and the stage are built from the board; it draws no random number
  const sector = options.mission ? missionSectorOf(options.mission) : null;
  if (sector) applySector(state, sector);
  // the Sudden Death TEST match: the open area is cleared of crates (the blast front stays readable); the blocks outside
  // it stay, and the closing ring crushes them
  if (config.suddenDeath.lab) {
    state.tiles = state.tiles.map((t, i) =>
      t === Tile.Soft && (!config.crush.keepCore || inCore(state, i % width, Math.floor(i / width)))
        ? Tile.Empty
        : t,
    );
    state.supplies = state.supplies.filter((i) => state.tiles[i] === Tile.Soft);
    for (const i of Object.keys(state.hidden))
      if (state.tiles[Number(i)] !== Tile.Soft) delete state.hidden[Number(i)];
  }
  if (settings.stageHazards) buildFloorHazards(state, arena);
  if (config.suddenDeath.lab) {
    // the Sudden Death TEST match: the closing ring is built now and scheduled when the countdown starts (suddenDeathCollapse.ts)
    state.crush = createCrush(state);
    state.crush.warnAt = [];
    state.crush.nextAtTick = Infinity;
  } else if (settings.mode === 'crush') state.crush = createCrush(state);
  state.endgameTraps = createEndgameTraps(state, arena);
  if (settings.crowdThrows) state.crowd = { nextThrowTick: config.crowd.firstThrowTicks, throws: [] };
  state.stage = createStage(state, arena);
  if (options.mission)
    state.mission = options.mission.fieldId
      ? createFieldMissionState(state, arena, options.mission)
      : createMissionState(state, arena, options.mission);
  if (options.raid) state.raid = createRaidState(state, arena, options.raid);
  if (plan) {
    state.format = { id: plan.format, spawns: plan.respawnSpawns };
    if (plan.zone) state.junction = createJunction(state, plan.zone);
  }
  return state;
}

/** First firing tick of each scheduled stage hazard (teleporters are always on and need none). */
function createStage(state: GameState, arena: ArenaDef): StageState {
  const enabled = state.settings.stageHazards;
  const nextAt = arena.stageHazards.map((h) =>
    enabled && h.kind !== 'teleport' && hazardFitsSector(state, h) ? ticks(h.firstAtSec) : Infinity,
  );
  return { nextAt, events: [], enabled };
}

/**
 * A mission sector keeps only the scheduled hazards it can hold (decision DS4): with the 'inside' policy a sweep whose
 * every route, a strike / push whose every zone lies inside the rects (a strike on a player and a drop always fit:
 * drops land inside only, `stage.ts`); with 'none' no scheduled hazard. True without a sector.
 */
function hazardFitsSector(state: GameState, h: StageHazardDef): boolean {
  const sector = state.sector;
  if (!sector) return true;
  if (sector.hazards === 'none') return false;
  const inside = (tiles: readonly (readonly [number, number])[]): boolean =>
    tiles.every(([x, y]) => inSector(state, x, y));
  switch (h.kind) {
    case 'sweep':
      return h.routes.every(inside);
    case 'strike':
      return h.targetPlayers === true || h.zones.every(inside);
    case 'push':
      return h.zones.every((z) => inside(z.tiles));
    default:
      return true;
  }
}

function buildTiles(state: GameState, arena: ArenaDef): void {
  const { width, height, config } = state;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (arena.layout[y]![x] === '#') state.tiles[tileIndex(state, x, y)] = Tile.Hard;
    }
  }

  const clear = new Set<number>();
  for (const spawn of arena.spawns) {
    const sx = spawn.x < width / 2 ? 1 : -1;
    const sy = spawn.y < height / 2 ? 1 : -1;
    for (const o of arena.spawnClearance) clear.add(tileIndex(state, spawn.x + o.x * sx, spawn.y + o.y * sy));
  }

  const place = (x: number, y: number, soft: boolean): void => {
    const i = tileIndex(state, x, y);
    const c = arena.layout[y]![x];
    // roads (traffic lanes, manholes, power zones) and kept-clear floor ('_') never get random crates;
    // authored barriers ('x') and supply crates ('$') are always crates (placed after this pass)
    if (state.tiles[i] === Tile.Hard || clear.has(i) || c === '=' || c === '_' || c === 'x' || c === '$')
      return;
    if (soft) state.tiles[i] = Tile.Soft;
  };

  // a mirrored arena draws its top-left quadrant and mirrors it; any other arena draws every tile
  const halfW = arena.mirrorSoftBlocks ? Math.ceil(width / 2) : width;
  const halfH = arena.mirrorSoftBlocks ? Math.ceil(height / 2) : height;
  for (let y = 0; y < halfH; y++) {
    for (let x = 0; x < halfW; x++) {
      if (state.tiles[tileIndex(state, x, y)] === Tile.Hard) continue;
      const soft = nextFloat(state) < config.arena.softDensity;
      if (arena.mirrorSoftBlocks) {
        place(x, y, soft);
        place(width - 1 - x, y, soft);
        place(x, height - 1 - y, soft);
        place(width - 1 - x, height - 1 - y, soft);
      } else {
        place(x, y, soft);
      }
    }
  }
}

/**
 * Authored destructible cover (City Rumble Evolution): `x` barriers and `$` supply crates are always crates;
 * each supply crate hides one basic upgrade (`config.supply.kinds`, match RNG) whatever `hiddenChance` is.
 */
function placeSupplies(state: GameState, arena: ArenaDef): void {
  const kinds = state.config.supply.kinds;
  for (let y = 0; y < state.height; y++) {
    for (let x = 0; x < state.width; x++) {
      const c = arena.layout[y]![x];
      if (c !== 'x' && c !== '$') continue;
      const i = tileIndex(state, x, y);
      state.tiles[i] = Tile.Soft;
      if (c === '$' && kinds.length > 0) {
        state.hidden[i] = kinds[nextInt(state, kinds.length)]!;
        state.supplies.push(i);
      }
    }
  }
}

function assignHiddenPickups(state: GameState): void {
  const { config } = state;
  for (let i = 0; i < state.tiles.length; i++) {
    if (state.tiles[i] !== Tile.Soft) continue;
    if (nextFloat(state) < config.pickups.hiddenChance) {
      state.hidden[i] = weightedPick<PickupKind>(state, config.pickups.weights);
    }
  }
}

function buildFloorHazards(state: GameState, arena: ArenaDef): void {
  arena.floorTraps?.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = row[x];
      const i = tileIndex(state, x, y);
      if (state.tiles[i] === Tile.Hard) continue;
      if (c === 'o') state.floorHazards[i] = 'pothole';
      else if (c === '~') state.floorHazards[i] = 'oil';
    }
  });
}

/**
 * The mandatory endgame trap waves. Always built (no setting turns them off). Fairness: never on a
 * concrete pillar, and in Wahala Crush never on the final safe tile or the tiles next to it, so the
 * last stand is decided by the players, not by a trap.
 */
function createEndgameTraps(state: GameState, arena: ArenaDef): EndgameTrapState {
  const { width, height, config } = state;
  const excluded = new Set<number>();
  if (state.crush && state.crush.order.length > 0 && !config.crush.keepCore) {
    const last = state.crush.order[state.crush.order.length - 1]!;
    const lx = last % width;
    const ly = Math.floor(last / width);
    excluded.add(last);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const x = lx + dx;
      const y = ly + dy;
      if (x >= 0 && y >= 0 && x < width && y < height) excluded.add(tileIndex(state, x, y));
    }
  }
  const waves = arena.endgameTraps.map((rows) => {
    const tiles: TrapTile[] = [];
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const c = row[x];
        if (c !== 'o' && c !== '~') continue;
        const index = tileIndex(state, x, y);
        if (state.tiles[index] === Tile.Hard || excluded.has(index)) continue;
        tiles.push({ index, kind: c === 'o' ? 'pothole' : 'oil' });
      }
    });
    return tiles;
  });
  const { durationTicks } = config.match;
  const liveAt = waves.map((_, n) => {
    const remaining = config.hazards.endgameWaveRemainingTicks[n] ?? 0;
    return Math.max(0, durationTicks - Math.min(remaining, durationTicks));
  });
  return { waves, liveAt, warned: 0, live: 0, warnings: [] };
}

/** Wahala Crush closes the arena from the outside in, in a clockwise spiral of ring tiles. */
function createCrush(state: GameState): CrushState {
  const { width: w, height: h } = state;
  const order: number[] = [];
  const keep = state.config.crush.keepCore;
  if (keep && keep.x0 !== undefined && keep.y0 !== undefined) {
    // a core that is not the board's centre (Oshodi): close in rings AROUND THE CORE, farthest first, clockwise
    // within a ring, so the last open ground is always the part next to the core (never a band cut off from it)
    const cx = keep.x0 + (keep.w - 1) / 2;
    const cy = keep.y0 + (keep.h - 1) / 2;
    const tiles: { i: number; ring: number; angle: number }[] = [];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = tileIndex(state, x, y);
        if (state.tiles[i] === Tile.Hard || inCore(state, x, y)) continue;
        const dx = Math.max(keep.x0 - x, x - (keep.x0 + keep.w - 1), 0);
        const dy = Math.max(keep.y0 - y, y - (keep.y0 + keep.h - 1), 0);
        tiles.push({ i, ring: Math.max(dx, dy), angle: Math.atan2(y - cy, x - cx) });
      }
    tiles.sort((a, b) => b.ring - a.ring || a.angle - b.angle || a.i - b.i);
    for (const t of tiles) order.push(t.i);
    const warnAt = crushSchedule(order.length, state.config);
    return { order, next: 0, warnAt, nextAtTick: warnAt[0] ?? Infinity, pending: [] };
  }
  const rings = Math.ceil(Math.min(w, h) / 2);
  for (let r = 0; r < rings; r++) {
    const x0 = r;
    const y0 = r;
    const x1 = w - 1 - r;
    const y1 = h - 1 - r;
    const ring: [number, number][] = [];
    for (let x = x0; x <= x1; x++) ring.push([x, y0]);
    for (let y = y0 + 1; y <= y1; y++) ring.push([x1, y]);
    if (y1 > y0) for (let x = x1 - 1; x >= x0; x--) ring.push([x, y1]);
    if (x1 > x0) for (let y = y1 - 1; y > y0; y--) ring.push([x0, y]);
    for (const [x, y] of ring) {
      const i = tileIndex(state, x, y);
      if (state.tiles[i] !== Tile.Hard && !inCore(state, x, y)) order.push(i);
    }
  }
  const warnAt = crushSchedule(order.length, state.config);
  return { order, next: 0, warnAt, nextAtTick: warnAt[0] ?? Infinity, pending: [] };
}

/** City Rumble: is this tile inside the centred core that never closes? */
function inCore(state: GameState, x: number, y: number): boolean {
  const core = state.config.crush.keepCore;
  if (!core) return false;
  const x0 = core.x0 ?? Math.floor((state.width - core.w) / 2);
  const y0 = core.y0 ?? Math.floor((state.height - core.h) / 2);
  return x >= x0 && x < x0 + core.w && y >= y0 && y < y0 + core.h;
}

/**
 * Play tick at which each of `count` tiles is telegraphed. Paced from the real tile count so the
 * arena is fully open until `startRemainingTicks` is left, every tile except the last has landed
 * `finalTileLeadTicks` before the end, and the final tile lands exactly at the full-time tick.
 */
export function crushSchedule(count: number, config: GameConfig): number[] {
  if (count === 0) return [];
  const { durationTicks } = config.match;
  const { startRemainingTicks, finalTileLeadTicks, warnTicks } = config.crush;
  const first = Math.max(0, durationTicks - Math.min(startRemainingTicks, durationTicks));
  if (config.crush.keepCore) {
    // City Rumble: an even cadence so that the last ring tile has landed when the core is all that is left
    const last = Math.max(first, durationTicks - config.crush.coreClosedRemainingTicks - warnTicks);
    return Array.from(
      { length: count },
      (_, j) => first + (count > 1 ? Math.round(((last - first) * j) / (count - 1)) : 0),
    );
  }
  const finalWarn = Math.max(first, durationTicks - warnTicks);
  const lastOfRest = Math.min(Math.max(first, durationTicks - finalTileLeadTicks - warnTicks), finalWarn);
  const rest = count - 1;
  const warnAt: number[] = [];
  for (let j = 0; j < rest; j++) {
    warnAt.push(first + (rest > 1 ? Math.round(((lastOfRest - first) * j) / (rest - 1)) : 0));
  }
  warnAt.push(finalWarn);
  return warnAt;
}
