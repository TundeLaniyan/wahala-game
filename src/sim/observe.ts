/**
 * What a competitor is allowed to know. Bots receive an Observation instead of the GameState so
 * they cannot see pickups hidden under soft blocks or predict the random number generator.
 * The view shares (does not copy) the live arrays for speed: treat everything as read-only.
 */
import type { GameConfig } from './config';
import { enemyGroupDirective } from './campaign/tactics';
import { directiveFor } from './mission/directives';
import { raidDirectiveFor } from './raid/directives';
import { territoryDirective } from './systems/territory';
import type { NpcDirective, SectorState } from './mission/types';
import type {
  BlastEvent,
  CrowdState,
  CrushState,
  Flame,
  GameState,
  Generator,
  MatchSettings,
  MatchState,
  Pickup,
  Player,
  Vehicle,
} from './types';

export interface Observation {
  readonly selfId: number;
  readonly tick: number;
  readonly config: GameConfig;
  readonly width: number;
  readonly height: number;
  /** Tile kinds. Soft blocks are visible as soft; what hides inside them is not. */
  readonly tiles: readonly number[];
  readonly players: readonly Readonly<Player>[];
  readonly generators: readonly Readonly<Generator>[];
  readonly flames: readonly Readonly<Flame>[];
  readonly blasts: readonly Readonly<BlastEvent>[];
  readonly pickups: readonly Readonly<Pickup>[];
  readonly vehicles: readonly Readonly<Vehicle>[];
  readonly match: Readonly<MatchState>;
  /** Wahala Crush warnings and spectator throws are telegraphed publicly. */
  readonly crush: Readonly<CrushState> | null;
  readonly crowd: Readonly<CrowdState> | null;
  readonly floorHazards: Readonly<GameState['floorHazards']>;
  /** Endgame trap waves: telegraphed tiles are public. */
  readonly endgameTraps: Readonly<GameState['endgameTraps']>;
  /** Stage hazards: every warning and running event is public (it is on the floor for everyone). */
  readonly stage: Readonly<GameState['stage']>;
  readonly arenaId: string;
  /** V2: the match rules (public: teams, friendly fire, timers). */
  readonly settings: Readonly<MatchSettings>;
  /** City Rumble Evolution: marked supply crates still standing (the marking is public, the content is not). */
  readonly supplies: readonly number[];
  /** Campaign: what this bot's role or group tactic asks of it (absent in normal matches and for the human). */
  readonly directive?: NpcDirective;
  /** Campaign: the mission's sector, public like the barricades that close it (absent without one). */
  readonly sector?: Readonly<SectorState>;
}

/**
 * Hold the Junction (team-combat experiment): every bot is told to GUARD the capture zone - walk to it, stay within a few
 * tiles of it and fight whoever comes in - through the same directive the campaign crews use, so a bot sees and obeys
 * exactly the rules a human does and no new AI exists. Public information only: the zone is drawn on the board.
 */
function junctionDirective(state: GameState): NpcDirective {
  const z = state.junction!.zone;
  return { kind: 'guard', x: Math.round((z[0] + z[2]) / 2), y: Math.round((z[1] + z[3]) / 2), radius: 3 };
}

export function observe(state: GameState, selfId: number): Observation {
  // a mission role's directive first, then a raid role's; a campaign enemy seat without one takes its group tactic
  // (campaign/tactics.ts)
  const directive =
    (state.mission ? directiveFor(state, selfId) : undefined) ??
    (state.raid ? raidDirectiveFor(state, selfId) : undefined) ??
    (state.territory ? territoryDirective(state, selfId) : undefined) ??
    (state.players[selfId]?.enemyKind !== undefined ? enemyGroupDirective(state, selfId) : undefined) ??
    (state.junction ? junctionDirective(state) : undefined);
  return {
    selfId,
    tick: state.tick,
    config: state.config,
    width: state.width,
    height: state.height,
    tiles: state.tiles,
    players: state.players,
    generators: state.generators,
    flames: state.flames,
    blasts: state.blasts,
    pickups: state.pickups,
    vehicles: state.vehicles,
    match: state.match,
    crush: state.crush,
    crowd: state.crowd,
    floorHazards: state.floorHazards,
    endgameTraps: state.endgameTraps,
    stage: state.stage,
    arenaId: state.arenaId,
    settings: state.settings,
    supplies: state.supplies,
    ...(directive ? { directive } : {}),
    ...(state.sector ? { sector: state.sector } : {}),
  };
}
