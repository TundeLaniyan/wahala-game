/**
 * Core data model of the WAHALA! simulation.
 *
 * Everything here is plain, JSON-serialisable data (no classes, Maps or Sets) so a state can be
 * cloned, snapshotted, replayed or later sent over the wire by an authoritative server.
 * Time is always measured in simulation ticks (see TICK_RATE in config.ts).
 */
import type { AttackSpec, DeepPartial, GameConfig } from './config';
import type {
  CampaignHitResult,
  CampaignHitSource,
  EnemyAttackKind,
  EnemyFireState,
  EnemyKind,
  Projectile,
  RaidOutcome,
  TerritoryState,
  Vitals,
} from './campaign/types';
import type { RaidSpec, RaidState } from './raid/types';
import type { BonusKind } from './raid/def';
import type { EnemyVariantId } from './data/enemyVariants';
import type { ArsenalKind } from './data/arsenal';
import type {
  MissionId,
  MissionOutcome,
  MissionPhaseState,
  MissionNodeState,
  MissionSpec,
  MissionState,
  MissionWarningView,
  ObjectiveKind,
  SectorState,
} from './mission/types';

// ---------------------------------------------------------------- grid primitives

export type Dir = 'up' | 'right' | 'down' | 'left';
export interface TilePos {
  x: number;
  y: number;
}

export const Tile = { Empty: 0, Hard: 1, Soft: 2 } as const;
export type TileKind = (typeof Tile)[keyof typeof Tile];

// ---------------------------------------------------------------- catalogue ids

export type CharacterId = 'streetBaller' | 'lekkiBoy' | 'campusQueen';
/** The public vehicles of Lagos. Any fighter may get any of them (decision VG1). */
export type VehicleKind = 'danfo' | 'taxi' | 'keke' | 'okada';
export type SkillKind = 'push' | 'daze' | 'shove';
/**
 * Every close attack of the catalogue (`sim/data/attacks.ts`, decisions FC2-FC4). The first three are the original
 * attacks (`SkillKind`, one per deployed fighter); the rest extend the catalogue.
 */
export type AttackKind = SkillKind | 'kick' | 'bottle' | 'sweep' | 'headbutt' | 'elbow';
/**
 * The kill-streak rewards (decision SK1): the fixed loadout pays quickHands / vehicleGenerator / globalKnockdown;
 * `localChampion` is granted only by `grantStreakReward` (campaign missions) or, behind a config switch, as the
 * alternative 7-kill reward (decision FC6).
 */
export type StreakRewardKind = 'quickHands' | 'vehicleGenerator' | 'globalKnockdown' | 'localChampion';
export type PickupKind =
  | 'petrol'
  | 'diesel'
  | 'socket'
  | 'skates'
  | 'boots'
  | 'gloves'
  | 'grip'
  | 'remote'
  | 'killswitch'
  | 'okada'
  | 'voucher'
  | 'curse'
  | 'sneakers'
  | 'hotfuel'
  | 'bombpass'
  /** V2: absorbs one lethal hit (stacks with an Okada: separate layers). */
  | 'armour'
  /** V2: Square Blast tier up (3 x 3, then 5 x 5) on top of the normal plus. */
  | 'square';
export type CurseKind = 'slow' | 'inverted' | 'weakFire';

/** The readable enemy beats of the campaign tactics layer (`enemyCue` event). */
export type EnemyCueKind = 'windup' | 'recovery' | 'stagger' | 'alert' | 'investigate' | 'lost';
export type GeneratorMode = 'timed' | 'remote' | 'disabled';

/**
 * V2: generator-contact abilities. Mutually exclusive: the last one acquired replaces the previous one.
 * They act when the player tries to MOVE into a tile holding a grounded generator (no button).
 */
export type ContactAbility = 'kick' | 'punch' | 'disarm' | 'pass';
export const CONTACT_ABILITIES: readonly ContactAbility[] = ['kick', 'punch', 'disarm', 'pass'];

/** V2: seven bot levels, easiest first. Rookie is the default for a new player. */
export type Difficulty = 'rookie' | 'beginner' | 'casual' | 'standard' | 'skilled' | 'expert' | 'nightmare';
export const DIFFICULTIES: readonly Difficulty[] = [
  'rookie',
  'beginner',
  'casual',
  'standard',
  'skilled',
  'expert',
  'nightmare',
];

/** Whether Wahala Crush closes the arena (standard matches: always 'crush'; 'classic' only for tutorials/tests). */
export type MatchMode = 'classic' | 'crush';

/**
 * V2: the match ruleset. `classic` = the 2-4 player standard match (last standing, mandatory Wahala Crush);
 * the three City Rumble modes share the same simulation with different rules (src/sim/modes.ts).
 */
export type GameKind = 'classic' | 'survival' | 'deathmatch' | 'team' | 'mission' | 'raid';

/** V2: no team (free-for-all). */
export const NO_TEAM = -1;

// ---------------------------------------------------------------- entities

export interface ImmuneEntry {
  eventId: number;
  /** Tick at which this immunity lapses (Infinity-safe: use a large number for "forever"). */
  until: number;
}

export type EliminationCause =
  | { kind: 'flame'; ownerId: number; eventId: number }
  | { kind: 'vehicle'; ownerId: number; vehicleKind: VehicleKind; eventId: number }
  | { kind: 'crush'; eventId: number }
  | { kind: 'crowd'; eventId: number }
  | { kind: 'hazard'; style: StageHazardStyle; eventId: number }
  /** V2: a generator thrown in by an eliminated sideline spectator (never credited to anyone). */
  | { kind: 'spectator'; ownerId: number; eventId: number }
  /** Rumble sudden death: the full-area finishing blast, or standing down after losing the kill count. */
  | { kind: 'suddenDeath'; eventId: number }
  /** Campaign (decision CC1): health ran out through `applyCampaignHit` (melee, projectile, a hit with no lethal event of its own). */
  | { kind: 'campaign'; source: CampaignHitSource; ownerId: number | null; eventId: number };

/** V2: per-player match statistics (scoreboards, Deathmatch / Team ranking, Rumble progression). */
export interface PlayerStats {
  /** Credited eliminations (see systems/attribution.ts). */
  kills: number;
  deaths: number;
  assists: number;
  /** Tick of the latest credited elimination (tie-break: whoever reached the score first). */
  lastKillTick: number;
  /**
   * V2 (workstream C): credited eliminations in the current life (= `kills` in survival; reset on every
   * elimination). The Rumble reward ladder is indexed by it, so respawn modes restart the ladder per life.
   */
  streak: number;
}

/** V2: a recent non-lethal attack on a player (melee push/daze), kept for elimination credit. */
export interface HitRecord {
  byId: number;
  tick: number;
}

/** V2: an eliminated standard-match player on the sideline lane (systems/spectators.ts). */
export interface SpectatorState {
  /** Lane position: index into `spectatorLane(state)` (tiles just outside the board). */
  pos: number;
  /** First tick the next throw is allowed. */
  readyTick: number;
  /** Ticks until the next lane step is allowed (lane movement is grid-stepped like walking). */
  stepRemaining: number;
}

/**
 * The kill-streak rewards a fighter holds right now (decision SK1). All of it is per life: a death clears it. A
 * threshold is earned once per streak (`earned`), and each reward is consumed once.
 */
export interface StreakRewards {
  /** The kill-count thresholds already paid during this streak (so a threshold never pays twice). */
  earned: number[];
  /** QUICK HANDS is active until this tick (0 = not active). */
  quickHandsUntil: number;
  /**
   * The earned QUICK HANDS time that has NOT been used yet while the buff is not running: a death pauses the buff and
   * stores what was left here, and the respawn resumes exactly that (never a fresh payment). 0 = nothing stored.
   */
  quickHandsBank: number;
  /** When QUICK HANDS began (the HUD's duration ring). */
  quickHandsStart: number;
  /** The extra generator capacity QUICK HANDS added, taken away again when it ends. */
  quickHandsExtra: number;
  /** QUICK HANDS: a placement press that could not be done yet (dazed, tile taken ...) is kept until this tick. */
  placeQueuedUntil: number;
  /** An unused VEHICLE GENERATOR: the public vehicle it will launch (null = none). */
  vehicleGenerator: VehicleKind | null;
  /** An unused GLOBAL KNOCKDOWN. */
  knockdown: boolean;
  /** An unused LOCAL CHAMPION (a separate reward from the knockdown: range-limited, dodgeable). */
  localChampion: boolean;
}

/** A melee attack between the press and its effect (the startup). It never roots the attacker. */
export interface PendingAttack {
  skill: AttackKind;
  /** The rival it was aimed at (the effect re-checks who is in reach when it resolves). */
  targetId: number;
  resolveTick: number;
  /** The direction it was thrown in (the line a reach-2 attack checks). */
  dir: Dir;
  /** A combat-pilot punch (systems/pilotCombat.ts): resolved by the pilot rules, not the catalogue. Absent elsewhere. */
  pilot?: true;
}

/** Per-seat runtime of the Oshodi combat pilot (systems/pilotCombat.ts). */
export interface PilotCombatState {
  /** Tick until which a press is kept (-1 = none), per seat. */
  bufferedSpecial: Record<number, number>;
  bufferedPlace: Record<number, number>;
  /** A buffered place whose refusal reason has been announced. */
  placeAnnounced: Record<number, boolean>;
  /** Punches landed on each steadfast enemy (its poise count). */
  poise: Record<number, number>;
}

/** Per-enemy runtime of the Tactical Trap pilot (systems/tacticalTrap.ts). */
export interface TacticalTrapState {
  /** The human's slow chain on each enemy seat: hits counted (1 or 2 = the cap) and the tick of the first one. */
  slows: Record<number, { stacks: number; firstTick: number }>;
}

/** The attacks a fighter throws: B next to a rival = `primary`; `secondary` is chosen by the B resolver (actions.ts). */
export interface AttackLoadout {
  primary: AttackKind;
  secondary: AttackKind | null;
}

/** A LOCAL CHAMPION in progress (a time window in which the crowd throws at rivals near the owner). */
export interface LocalChampionRun {
  startTick: number;
  endTick: number;
  /** First tick the next volley of throws may be chosen. */
  nextVolleyTick: number;
  /** Rivals this use has already hit (never targeted again by this use). */
  hit: number[];
}

/** A GLOBAL KNOCKDOWN object in the air: it lands on `targetId`'s head at `landTick` (decision GK1). */
export interface PendingKnockdown {
  id: number;
  ownerId: number;
  targetId: number;
  /** Where it is thrown from: a tile just outside the board edge nearest the target (the building side). */
  fromX: number;
  fromY: number;
  landTick: number;
  /**
   * LOCAL CHAMPION throws share this projectile record: the object lands on the FIXED tile (landX, landY) chosen
   * when it was thrown (so the rival can step off it), over `throwTicks` of flight. Absent for a GLOBAL KNOCKDOWN,
   * whose object follows the rival's head.
   */
  landX?: number;
  landY?: number;
  throwTicks?: number;
}

/** What a kill-earned upgrade is for (decision AS1): one active perk per category. */
export type PerkCategory = 'range' | 'capacity' | 'speed' | 'tool' | 'blast' | 'shield' | 'detonation';

/**
 * One active kill-earned upgrade (decision AS1). `level` counts the steps it gave (the effect is undone by exactly
 * that much when it ends); every step shares `expiresAt`, which only a newer grant of THIS perk moves.
 */
export interface LifePerk {
  category: PerkCategory;
  /** The pickup that granted it (the first one for a leveled perk). */
  kind: PickupKind;
  level: number;
  /** Life slots it occupies (a major perk takes `rewards.perks.majorSlots`). */
  slots: number;
  since: number;
  expiresAt: number;
}

export interface Player {
  id: number;
  slot: number;
  name: string;
  characterId: CharacterId;
  isBot: boolean;

  // Position. `x,y` is the logical tile and is committed the moment a step starts; stepFrom* and
  // stepRemaining exist so the renderer can interpolate. See docs/ARCHITECTURE.md ("Movement model").
  x: number;
  y: number;
  facing: Dir;
  stepFromX: number;
  stepFromY: number;
  stepRemaining: number;
  stepTotal: number;

  alive: boolean;
  eliminatedTick: number | null;
  elimination: EliminationCause | null;
  /** V2: who got the credit for this player's latest elimination (null = nobody). */
  eliminatedBy: number | null;

  /** V2: team index (0 = Green, 1 = White) or NO_TEAM (-1) in free-for-all. */
  team: number;
  stats: PlayerStats;
  /** V2: recent melee attackers (pruned to `config.credit.assistWindowTicks`). */
  recentHits: HitRecord[];
  /** V2 respawn modes: tick at which this (eliminated) player re-enters, else null. */
  respawnAt: number | null;
  /** V2: lethal hits are ignored before this tick (spawn protection). */
  protectedUntil: number;
  /** V2: standard-match sideline spectator state once eliminated (null otherwise). */
  spectator: SpectatorState | null;

  // Upgrades (all reset every round).
  range: number;
  capacity: number;
  /**
   * Campaign only (decisions PR1-PR8, docs/CAMPAIGN_GAMEPLAY_BIBLE.md section 2): permanent Generator Parts upgrades that
   * raise this seat's BASE range and capacity (and its capacity cap by the same amount, so an Extra Socket still adds
   * one). Absent everywhere else (createGame drops it outside mission matches), so other states are unchanged.
   */
  loadoutBonus?: LoadoutBonus;
  /**
   * EXPERIMENTAL generator arsenal (data/arsenal.ts, systems/arsenal.ts): the configuration this seat lays. Absent = the standard
   * generator. Set only by the app between ticks in a LOCAL match, so every other state is unchanged.
   */
  arsenal?: ArsenalKind;
  speedLevel: number;
  /** V2: the equipped generator-contact ability (kick / punch / disarm / pass), or none. */
  contact: ContactAbility | null;
  /** V2: first tick another contact action may fire (anti double-fire). */
  contactReadyTick: number;
  /** LEGACY (removed from normal play in V2): carry a generator. Never granted by the normal pickup pool. */
  grip: boolean;
  remote: boolean;
  /** Disarm (Kill Switch) charges; used by the `disarm` contact ability. */
  killSwitchCharges: number;
  sneakers: boolean;
  hotFuel: boolean;
  /** V2: Armour layers (each absorbs one separate lethal hit). */
  armour: number;
  /** V2: Square Blast tier: 0 none, 1 = 3 x 3, 2 = 5 x 5 (radius from config.square.radiusByTier). */
  squareTier: number;
  mounted: boolean; // Okada
  jumpReadyTick: number;
  /** Oil slick: forced automatic steps in `dir`. */
  slide: { dir: Dir; remaining: number } | null;
  hasVoucher: boolean;
  /** The public vehicle the held voucher will launch (drawn when it was granted; meaningless without a voucher). */
  voucherKind: VehicleKind;

  carrying: number | null; // generator id
  dazedUntil: number;
  dazeImmuneUntil: number;
  /** First tick this fighter may START another melee attack (their global recovery after the last one). */
  skillReadyTick: number;
  /** Lying on the ground from a GLOBAL KNOCKDOWN until this tick (0 = not knocked down); `dazedUntil` holds them too. */
  knockedUntil: number;
  /** After getting up from a knockdown nobody can knock this fighter down again before this tick. */
  knockdownImmuneUntil: number;
  /** Kill-streak rewards held (cleared by a death). */
  streakRewards: StreakRewards;
  /** Kill-earned power upgrades currently active, with their expiry (decision AS1; cleared by a death). */
  lifePerks: LifePerk[];
  /** The tick this fighter last laid a generator (decision AS3: the short placement interval). */
  lastPlaceTick: number;
  /** A melee attack in its startup: resolves at `resolveTick` (decision CB1); null when idle. */
  attack: PendingAttack | null;
  /**
   * Per-target lockout (decision CB3): `meleeLock[victimId]` is the first tick this fighter's melee may affect
   * that victim again. Other victims are unaffected, so a chain on one opponent is impossible while a different
   * opponent stays hittable once the attacker's own recovery (`skillReadyTick`) is over.
   */
  meleeLock: Record<number, number>;
  /**
   * Team-combat experiment (`config.skills.controlGuard`): the victim's control-free window is the ticks from
   * `controlGuardFrom` (when the last daze or carry on them ends) to `controlGuardUntil`; no daze or displacement lands inside
   * it. Both absent in every other match.
   */
  controlGuardFrom?: number;
  controlGuardUntil?: number;
  /**
   * Overrides of the attacks this fighter throws (a mission / test / balance run). Empty = the character's
   * `FighterDef` (read live, `loadoutOf` in `systems/skills.ts`), so the deployed fighters need no entry.
   */
  attacks: Partial<AttackLoadout>;
  /** The attacker cannot take a step until this tick (an attack's planted wind-up or recoil; 0 = free). */
  rootedUntil: number;
  /** Walking is slower (a Sweep): `extraStepTicks` more per tile until `until`. Null = not slowed. */
  slow: { until: number; extraStepTicks: number } | null;
  /** Per-attack cooldowns (`AttackSpec.cooldownTicks`): the first tick each attack may start again; hard (not cleared by recovery). */
  attackCooldowns: Partial<Record<AttackKind, number>>;
  /** Per-attack recovery: the first tick each attack may start again after its own last hit / whiff (see `skillReadyTick`). */
  attackRecovery: Partial<Record<AttackKind, number>>;
  /** The last attack that resolved (a different attack of the loadout may follow after `skills.followUpGapTicks`). */
  lastAttack: { kind: AttackKind; endTick: number } | null;
  /** After a slow ends no attack may slow this fighter again before this tick. */
  slowImmuneUntil: number;
  /** A LOCAL CHAMPION use this fighter owns (null = none). Ends on death. */
  localChampion: LocalChampionRun | null;
  /** After a LOCAL CHAMPION hit nobody's crowd may hit this fighter again before this tick. */
  localChampionImmuneUntil: number;
  curse: { kind: CurseKind; until: number } | null;
  entryUntil: number | null; // vehicle-entry mode deadline
  immune: ImmuneEntry[];
  /** Manholes: the first tick this player may be carried through a trapdoor again. */
  teleportReadyTick: number;
  /** Manholes: set when a step onto a trapdoor began; resolved when that step completes. */
  teleportPending: { toX: number; toY: number } | null;
  /** Campaign health (docs/CAMPAIGN_EXPANSION_PLAN.md). Absent in multiplayer: the one-hit rules apply unchanged. */
  vitals?: Vitals;
  /** Campaign enemy kind (durability, attacks). Absent for players and for multiplayer bots. */
  enemyKind?: EnemyKind;
  /**
   * Campaign enemy variant (look and personality, data/enemyVariants.ts). Absent = the kind's plain behaviour. A boss
   * mission's generator-bot boss may carry one WITHOUT `enemyKind`: its look only (the Ojuelegba finale, decision FN8).
   */
  enemyVariant?: EnemyVariantId;
}

export interface Generator {
  id: number;
  ownerId: number;
  x: number;
  y: number;
  stepFromX: number;
  stepFromY: number;
  /** Snapshotted from the owner when placed. */
  range: number;
  /** Hot Fuel: flames burn through the first soft block on each arm. */
  pierce: boolean;
  /** V2 Square Blast: radius of the extra square footprint (0 = plain plus, 1 = 3 x 3, 2 = 5 x 5). */
  square: number;
  /** V2: thrown in by a sideline spectator (no elimination credit, no capacity use). */
  fromSpectator: boolean;
  mode: GeneratorMode;
  /**
   * Mode-dependent countdown in ticks: timed = fuse until detonation; remote = failsafe until
   * auto-detonation; disabled = time until the dud is cleaned away.
   */
  timer: number;
  carriedBy: number | null;
  carryBonusUsed: boolean;
  slide: { dir: Dir; stepRemaining: number } | null;
  flight: { fromX: number; fromY: number; remaining: number; total: number } | null;
  /** Flagged during a tick when something has set this generator off. */
  triggered: boolean;
  placedTick: number;
  /**
   * The timed fuse this generator was laid with, when it is not the config's (EXPERIMENTAL arsenal, data/arsenal.ts). Absent =
   * `config.generator.fuseTicks`. Read it with `generatorFuseTotal`; never assume the config value.
   */
  fuseTotal?: number;
  /**
   * V2 elimination credit: the last OTHER player who set this generator in motion or off without owning it
   * (kicked / punched it, or rammed it with their vehicle). Optional: absent = nobody.
   */
  touchedBy?: number;
  /** A VEHICLE GENERATOR's generator (decision VG2): carried by `mountedOn`, then thrown; not counted against capacity. */
  vehicleBorne?: boolean;
  /** The vehicle currently carrying this generator (it is airborne, off the ground, until released). */
  mountedOn?: number;
}

export interface Flame {
  x: number;
  y: number;
  eventId: number;
  genId: number;
  ownerId: number;
  /** Direction the flame arm travels away from its generator; null at the centre (and Square Blast tiles). */
  dir: Dir | null;
  /** V2: from a sideline spectator's generator (credited to nobody). */
  fromSpectator?: boolean;
  /** V2: a Square Blast tile (outside the plus arms) - drawn distinctly. */
  square?: boolean;
  /** From a VEHICLE GENERATOR: the owner is never caught in this blast (decision VG4). */
  ownerSafe?: boolean;
  /** City Rumble radial blast: a tile off the generator's row and column (systems/blastShape.ts). */
  radial?: boolean;
  tip: boolean;
  startTick: number;
  endTick: number;
}

/** One chain reaction. All its flames share an id; used for vehicle exposure and Okada grace. */
export interface BlastEvent {
  id: number;
  tiles: number[]; // unique tile indices covered by the whole chain
  /** V2: owner of the generator that started this chain (elimination credit for chained own blasts). */
  seedOwnerId: number;
  /**
   * V2: who set the chain off: the seed generator's `touchedBy` (kicker / puncher / vehicle owner) when
   * present, else its owner (systems/attribution.ts).
   */
  instigatorId: number;
  endTick: number;
}

export interface Pickup {
  id: number;
  x: number;
  y: number;
  kind: PickupKind;
  /** The flame event that revealed this pickup is not allowed to burn it. */
  safeEventId: number | null;
}

export interface Vehicle {
  id: number;
  ownerId: number;
  kind: VehicleKind;
  route: TilePos[];
  phase: 'warning' | 'driving' | 'crashing';
  warnRemaining: number;
  /** Ticks left of the crash/wreck animation once the vehicle has stopped for good. */
  wreckRemaining: number;
  hitPlayerIds: number[];
  /** Index into `route` of the tile the vehicle currently occupies (committed at step start). */
  index: number;
  stepRemaining: number;
  stepTotal: number;
  /** Cumulative blast exposure in flame tiles over this vehicle's journey. */
  damage: number;
  slowUntil: number;
  softBroken: number;
  playerHits: number;
  exposedEvents: number[];
  eventId: number; // id used for Okada grace against this vehicle
  startTick: number;
  /** A VEHICLE GENERATOR carrier (decision VG2): a live generator rides it and is thrown at `targetId` (never rams). */
  payload: VehiclePayload | null;
}

export interface VehiclePayload {
  generatorId: number;
  /** The rival the generator is thrown at (the nearest rival to the route; re-picked at release if they are gone). */
  targetId: number | null;
  /** The tick the generator is released (set when the vehicle starts driving). */
  releaseTick: number;
  released: boolean;
}

export interface CrowdThrow {
  id: number;
  x: number;
  y: number;
  kind: 'bottle' | 'firecracker';
  landTick: number;
}

export interface MatchState {
  phase: 'countdown' | 'playing' | 'ended';
  /** Ticks of the playing phase that have elapsed. */
  playTicks: number;
  countdownRemaining: number;
  endedTick: number | null;
  result: MatchResult | null;
  /** Rumble (decision SD1): the sudden-death round once a tied finish needs one, else null. */
  suddenDeath: SuddenDeathState | null;
}

/**
 * How a Rumble result was decided when it was not plain last-standing: the credited kill totals at time up
 * (`timeoutKills`), among the fighters eliminated together in the final contest (`simultaneousKills`), or the
 * sudden-death round (`suddenDeath`). Absent = last standing / the existing Classic results.
 */
export type WinReason = 'timeoutKills' | 'simultaneousKills' | 'suddenDeath';

export type MatchResult =
  | { kind: 'win'; winnerId: number; decidedBy?: WinReason }
  | {
      kind: 'draw';
      reason:
        | 'simultaneous'
        | 'timeout'
        | 'tie'
        /** Sudden death: the blast sequence ran out of protection and no winner could be produced. */
        | 'suddenDeathExhausted';
    }
  /** V2 Team Rumble. */
  | { kind: 'teamWin'; team: number; decidedBy?: WinReason };

/** Why a sudden-death round started. */
export type SuddenDeathCause = 'timeout' | 'simultaneous' | 'test';

/** `transition`: the title card (contenders placed, input held, protected); `countdown`: playing to the next blast. */
export type SuddenDeathStage = 'transition' | 'countdown';

export interface SuddenDeathContender {
  playerId: number;
  /** Credited kill total when the round started. */
  kills: number;
}

export interface SuddenDeathArea {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface SuddenDeathState {
  cause: SuddenDeathCause;
  stage: SuddenDeathStage;
  contenders: SuddenDeathContender[];
  startedTick: number;
  /** First tick of the countdown stage (input returns). */
  transitionEndTick: number;
  /** The compacted area the contenders were moved into (the blast still reaches every contender). */
  area: SuddenDeathArea;
  /** Blasts fired so far in this round (the sequence runs on until one side stands). */
  blastsFired: number;
  /** Tick the next blast drops (Infinity during the transition and once the sequence is exhausted). */
  nextBlastTick: number;
  /** Tick of the latest blast, for the flash. */
  lastBlastTick: number | null;
  /** A blast's hits were queued this tick; the outcome is reported after they resolve. */
  blastResolving: boolean;
  /**
   * Decision AS6: both sides still stood after blast 2, so the round is in its FINAL lethal phase - no pickups, no
   * respawns, no kill rewards, and the next blast kills through Armour and the Okada.
   */
  finalPhase: boolean;
  /** The Sudden Death TEST match only: the blast front travelling across the floor (null / absent = none, always absent elsewhere). */
  front?: SuddenDeathFront | null;
}

/**
 * A blast that travels (Sudden Death test match). Ring `r` (Chebyshev distance from the origin tile) is struck at tick
 * `startTick + r * ticksPerRing`: a contender is hit exactly when the front reaches the ring they stand in, and the
 * renderer draws these same rings, so the visible front is the lethal one.
 */
export interface SuddenDeathFront {
  blast: number;
  eventId: number;
  x: number;
  y: number;
  startTick: number;
  ticksPerRing: number;
  /** The last ring (the farthest board corner): every contender still standing is struck by then. */
  maxRing: number;
  /** Contenders already struck by this front. */
  hit: number[];
}

export interface CrushState {
  /** Tile indices in the order they will close. */
  order: number[];
  next: number;
  /** Play tick at which each tile of `order` is telegraphed; its landing is `warnTicks` later. */
  warnAt: number[];
  /** Play tick at which `order[next]` is telegraphed (derived from `warnAt`). */
  nextAtTick: number;
  /** Tiles currently warning, with the tick they land. */
  pending: { index: number; landTick: number }[];
}

export interface CrowdState {
  nextThrowTick: number;
  throws: CrowdThrow[];
}

export interface GameState {
  tick: number;
  seed: number;
  rngState: number;
  config: GameConfig;
  settings: MatchSettings;
  arenaId: string;
  width: number;
  height: number;
  /** Row-major tile kinds (Tile.*). */
  tiles: number[];
  /** Pickup hidden under each soft block (tile index -> kind). Never exposed to bots. */
  hidden: Record<number, PickupKind>;
  /**
   * City Rumble Evolution: tile indices of the arena's marked supply crates (`$` in the layout) that still
   * stand. Public: everyone sees the marking (a basic upgrade inside), not which one. An entry is live only
   * while its tile is a soft block.
   */
  supplies: number[];
  /** GLOBAL KNOCKDOWN objects in the air (decision GK1). */
  knockdowns: PendingKnockdown[];
  /** Live floor traps (tile index -> kind): early traps plus the endgame waves that have gone live. */
  floorHazards: Record<number, 'pothole' | 'oil'>;
  /** The mandatory endgame trap waves (always present in a standard match). */
  endgameTraps: EndgameTrapState;
  players: Player[];
  generators: Generator[];
  flames: Flame[];
  blasts: BlastEvent[];
  pickups: Pickup[];
  vehicles: Vehicle[];
  crush: CrushState | null;
  crowd: CrowdState | null;
  /** The arena's own environmental hazards (traffic, debris, gusts, manholes ...). Public. */
  stage: StageState;
  nextId: number;
  nextEventId: number;
  match: MatchState;
  /** V2 respawn modes: tick each arena spawn was last used for a respawn (anti spawn-camping). */
  spawnUsedAt: number[];
  /**
   * Campaign mission runtime state (src/sim/mission). ABSENT (the key does not exist) in every normal match, so a
   * normal match is byte-for-byte what it was before missions existed.
   */
  mission?: MissionState;
  /**
   * A campaign mission's SECTOR: the part of the district map it is played in, closed by barricades
   * (src/sim/mission/sector.ts). ABSENT (the key does not exist) in every match without one.
   */
  sector?: SectorState;
  /** TEAM-COMBAT EXPERIMENT: the spawn plan of a Squad Skirmish / Hold the Junction match (absent in every other match). */
  format?: FormatState;
  /** TEAM-COMBAT EXPERIMENT: Hold the Junction's zone and score (absent in every other match). */
  junction?: JunctionState;
  /** Thrown objects in flight (src/sim/systems/projectiles.ts). ABSENT in every normal match. */
  projectiles?: Projectile[];
  /** Enemy attack rate limits, calls and tactics data (campaign only). ABSENT in every normal match. */
  enemyFire?: EnemyFireState;
  /** Classic raid runtime state (src/sim/raid). ABSENT in every other match (tested byte-for-byte). */
  raid?: RaidState;
  /** The Oshodi combat pilot's runtime (buffered presses, heavy poise). ABSENT outside a pilot match. */
  pilotCombat?: PilotCombatState;
  /** The Tactical Trap pilot's runtime (slow stacks per enemy). ABSENT outside a pilot scenario. */
  tacticalTrap?: TacticalTrapState;
  /** The campaign territorial state machine (systems/territory.ts). ABSENT outside campaign tactics matches. */
  territory?: TerritoryState;
  /** The City Rumble combat test lab's runtime (systems/combatLab.ts). ABSENT until a level is picked in a local Rumble. */
  combatLab?: CombatLabState;
}

/** Combat test lab diagnostics of one seat (docs/COMBAT_TEST_LAB.md). */
export interface CombatLabStats {
  /** B presses that reached the sim (a kept press counts once). */
  presses: number;
  /** Attacks that started on a rival in reach. */
  started: number;
  /** Swings at the air (nobody in reach). */
  airSwings: number;
  hits: number;
  whiffs: number;
  /** Presses kept by the buffer (recovering or dazed) and done later. */
  kept: number;
  /** Presses that did nothing at all (the buffer ran out). */
  dropped: number;
}

export interface CombatLabState {
  /** 0 = off (the match's own rules). */
  level: 0 | 1 | 2 | 3 | 4;
  /** The match's own attack numbers, restored when the lab is switched off. */
  base: Record<AttackKind, AttackSpec>;
  stats: Record<number, CombatLabStats>;
  /** Tick until which a seat's B press is kept (absent = none). */
  buffered: Record<number, number>;
  /** True in a local Classic Battle (decision CC-F1): the Level 2 feel is part of the ruleset, not the lab (no chip, no switch). */
  classic?: true;
}

export interface TrapTile {
  index: number;
  kind: FloorHazardKind;
}

export type FloorHazardKind = 'pothole' | 'oil';

export interface EndgameTrapState {
  /** Planned tiles of each wave, from the arena data. */
  waves: TrapTile[][];
  /** Play tick each wave goes live (its warning starts `endgameWarnTicks` earlier). */
  liveAt: number[];
  /** Waves whose warning has been shown / that have gone live. */
  warned: number;
  live: number;
  /** Tiles currently telegraphed (public: drawn on the floor and seen by bots). */
  warnings: (TrapTile & { liveTick: number })[];
}

// ---------------------------------------------------------------- stage hazards

/** What a stage hazard looks like / is called (presentation and elimination credit). */
export type StageHazardStyle =
  | 'danfo' // a Danfo pulling into / reversing out of a bay (sweep)
  | 'traffic' // a bus or keke crossing a road lane (sweep)
  | 'checkpoint' // a car rushing through the checkpoint lane (sweep)
  | 'debris' // construction debris falling from the crane (strike)
  | 'power' // electrified floor zone (strike)
  | 'gust' // a wind gust on the bridge (push)
  | 'wash' // lagoon water washing over the jetty (push + douse)
  | 'merch' // market goods tumbling onto the floor (drop: new crates)
  | 'manhole' // connected trapdoors (teleport)
  | 'cargo' // V2 Apapa: a container lowered by a quay crane onto a marked zone (strike)
  | 'goods' // V2 Lagos Island: bales and cartons tumbling off a shopfront onto a marked zone (strike)
  | 'truck' // V2 Apapa: an articulated container truck racing a port road (sweep)
  | 'train'; // Oshodi Metropolis: a commuter railcar on a track lane, out of one portal and into the other (sweep)

export type StageHazardKind = 'sweep' | 'strike' | 'push' | 'drop';

/** One telegraphed (then active) stage hazard event. */
export interface StageEvent {
  id: number;
  /** Index of the hazard definition in the arena's `stageHazards`. */
  hazard: number;
  kind: StageHazardKind;
  style: StageHazardStyle;
  /** Tiles affected (sweep: the whole route in order; push: the zone; strike/drop: the target tiles). */
  tiles: number[];
  /** Push direction / sweep travel direction of the first leg. */
  dir: Dir | null;
  /** Tick the warning started and the tick the hazard becomes real. */
  warnTick: number;
  startTick: number;
  /** Tick the event is over (sweep: updated as it drives). */
  endTick: number;
  /** Event id for elimination credit and Okada grace (lethal kinds only, else 0). */
  eventId: number;
  /** Sweep progress: index into `tiles` of the tile the vehicle occupies (-1 before it enters). */
  index: number;
  stepRemaining: number;
  stepTicks: number;
  /** Sweep only: a parked vehicle pulling out of a bay at `tiles[0]` (see `StageHazardDef.depart`); absent otherwise. */
  depart?: boolean;
}

export interface StageState {
  /** Next play tick each hazard definition fires (Infinity = never / finished). */
  nextAt: number[];
  /** Events currently warning or active. */
  events: StageEvent[];
  /** Whether ordinary stage hazards run in this match (always true in real matches; off only in tutorials/tests). */
  enabled: boolean;
}

// ---------------------------------------------------------------- settings

export interface PlayerSetup {
  name: string;
  characterId: CharacterId;
  isBot: boolean;
  difficulty?: Difficulty;
  /** V2 Team Rumble: team index; omitted = assigned by the ruleset (modes.ts). */
  team?: number;
  /** Missions / tests / balance runs: replaces the attacks the character's `FighterDef` gives. */
  attacks?: Partial<AttackLoadout>;
  /** Campaign: this seat is an enemy of this kind (health and attacks come from src/sim/data/enemies.ts). */
  enemyKind?: EnemyKind;
  /** Campaign: the enemy's variant (data/enemyVariants.ts); only meaningful with `enemyKind`. */
  enemyVariant?: EnemyVariantId;
  /** Campaign: health segments for this seat (the human: 3 or 4; enemies: from their kind). Absent = one-hit rules. */
  maxHp?: number;
  /**
   * Campaign missions only: permanent upgrades for this seat (`Player.loadoutBonus`). Ignored by `createGame` unless the
   * match is a mission, so Classic, City Rumble, raids, tutorials and online can never carry one.
   */
  loadoutBonus?: LoadoutBonus;
}

/** Permanent campaign upgrade steps for one seat (each 0 or more; the campaign caps them). */
export interface LoadoutBonus {
  capacity: number;
  range: number;
}

export interface MatchSettings {
  /** V2 ruleset (see src/sim/modes.ts). Default 'classic'. */
  game: GameKind;
  /** Team Rumble: teammates can hurt each other (self-damage is ALWAYS on). Default false. */
  friendlyFire: boolean;
  /** Team Rumble: number of teams (2 = Green v White). */
  teamCount: number;
  /** Deathmatch / Team Rumble length in seconds (300 or 600); null = the arena / ruleset default. */
  durationSec: number | null;
  /**
   * Whether Wahala Crush runs. Standard matches always use 'crush' (the menus offer no switch);
   * 'classic' (no closing) exists only for tutorials and test scenarios.
   */
  mode: MatchMode;
  crowdThrows: boolean;
  /**
   * The arena's own environmental hazards (its stage identity). Always on in real matches - the menus
   * offer no switch; only tutorials and test scenarios turn them off. The mandatory endgame trap waves
   * are separate and can never be disabled.
   */
  stageHazards: boolean;
  /**
   * TEAM-COMBAT EXPERIMENT (src/sim/teamExperiment.ts): how long a fighter's own next attack waits after an attack. Absent =
   * 'baseline' (the shipped game). Chosen by the host of a LOCAL test or by the authoritative SERVER, never by an online client.
   */
  combatProfile?: CombatProfile;
  /** TEAM-COMBAT EXPERIMENT: 'rumble' (absent: the shipped team ruleset), 'squad' or 'junction'. Only meaningful with `game: 'team'`. */
  teamFormat?: TeamFormat;
}

/**
 * TEAM-COMBAT EXPERIMENT (teamExperiment.ts): A = baseline, B = same-target lockout (Punch 2.0 s), C = same-target lockout
 * (Punch 1.5 s); 'recovery25' / 'recovery40' are the first round's attacker-recovery variants, kept for comparison.
 */
export type CombatProfile = 'baseline' | 'lockout20' | 'lockout15' | 'recovery25' | 'recovery40';
/** TEAM-COMBAT EXPERIMENT: the team format of a Team match ('rumble' = the shipped 16 v 16). */
export type TeamFormat = 'rumble' | 'squad' | 'junction';

/** The plan a team format made at creation: where each competitor starts and where respawns may happen (all arena spawns). */
export interface FormatState {
  id: Exclude<TeamFormat, 'rumble'>;
  /** Competitor `i` starts on `spawns[i]`; the rest are further respawn points. */
  spawns: TilePos[];
}

/** Hold the Junction (systems/junction.ts): one capture zone, points for holding it alone. */
export interface JunctionState {
  /** Inclusive [x0, y0, x1, y1]. */
  zone: [number, number, number, number];
  /** Indices of the zone's tiles that are not concrete. */
  tiles: number[];
  targetPoints: number;
  /** Uncontested ticks each team has held the zone. */
  heldTicks: number[];
  /** Whole points per team: floor(heldTicks / ticksPerPoint). */
  points: number[];
  /** Living fighters of each team inside the zone this tick. */
  present: number[];
  /** Team holding it alone, -1 empty, -2 contested. */
  holder: number;
}

export interface GameOptions {
  seed: number;
  arenaId?: string;
  players: PlayerSetup[];
  settings?: Partial<MatchSettings>;
  config?: DeepPartial<GameConfig>;
  /** Campaign mission (src/sim/mission): seat 0 human, seat 1 the boss, seats 2... the crew. See `buildMissionGame`. */
  mission?: MissionSpec;
  /** Classic raid (src/sim/raid): the arena is the raid's own board. See `buildRaidGame`. */
  raid?: RaidSpec;
}

// ---------------------------------------------------------------- input

export type VehicleIntent =
  | { type: 'begin' }
  | { type: 'cancel' }
  | { type: 'launch'; entry: VehicleEntry; turn?: VehicleTurn }
  /** V2 one-press launch: the simulation picks the route (systems/autoVehicle.ts). */
  | { type: 'auto' };

export interface VehicleEntry {
  x: number;
  y: number;
  /** Direction of travel away from the border. */
  dir: Dir;
}
export interface VehicleTurn {
  /** Index within the straight leg at which the Keke turns. */
  atIndex: number;
  dir: Dir;
}

/**
 * One player's input for one tick. `move` is level-triggered (held); every other field is an
 * edge-triggered one-shot that the input layer sets for exactly one tick.
 */
export interface Intent {
  move?: Dir | null;
  /** Button A: place a generator (sideline spectator: throw one in). */
  place?: boolean;
  /**
   * Button A held down (not a tap). Only QUICK HANDS reads it: while active, a held A lays a generator on every
   * tile the player steps onto. Ignored otherwise.
   */
  placeHeld?: boolean;
  /**
   * V2 button B (tap): ONE deterministic context action (systems/actions.ts): melee an adjacent
   * opponent, else launch the signature vehicle (voucher), else nothing. Never two things at once.
   */
  special?: boolean;
  /** Context action: pick up / drop (Grip), punch (Gloves). */
  action?: boolean;
  disarm?: boolean;
  skill?: boolean;
  /** Button B (hold): Remote Detonator. */
  detonate?: boolean;
  vehicle?: VehicleIntent;
}

export type Intents = Record<number, Intent>;

// ---------------------------------------------------------------- events (for FX, audio, UI)

export type SimEvent =
  | { type: 'matchStarted' }
  | { type: 'matchEnded'; result: MatchResult }
  /** Hold the Junction: who holds the zone changed (a team index, -1 nobody, -2 contested). */
  | { type: 'junctionHolder'; holder: number }
  /** Hold the Junction: a team scored a whole point. */
  | { type: 'junctionPoint'; team: number; points: number }
  /** Rumble: the tied contenders are placed in the compacted area (the SUDDEN DEATH title card). */
  | {
      type: 'suddenDeathStarted';
      cause: SuddenDeathCause;
      contenders: SuddenDeathContender[];
      area: SuddenDeathArea;
      transitionEndTick: number;
    }
  /** Rumble: the countdown to blast number `blast` (1-based) is running. */
  | { type: 'suddenDeathCountdown'; blast: number; blastTick: number }
  /** Rumble: the full-area finishing blast. `survivors` were not eliminated by it (a protection layer was used). */
  | { type: 'suddenDeathBlast'; blast: number; survivors: number[]; eliminated: number[]; spread?: true }
  /** Sudden Death TEST match: a blast front leaves the origin tile (see `SuddenDeathFront`). */
  | {
      type: 'suddenDeathFront';
      blast: number;
      x: number;
      y: number;
      startTick: number;
      ticksPerRing: number;
      maxRing: number;
    }
  | { type: 'generatorPlaced'; generatorId: number; ownerId: number; x: number; y: number }
  | {
      type: 'generatorExploded';
      generatorId: number;
      ownerId: number;
      x: number;
      y: number;
      eventId: number;
      range: number;
      /** V2 Square Blast radius of this generator (0 / absent = plain plus). */
      square?: number;
      /** City Rumble: the blast was radial (systems/blastShape.ts); `range` is then its radius. */
      radial?: boolean;
    }
  | { type: 'generatorKicked'; generatorId: number }
  | { type: 'generatorCarried'; generatorId: number; playerId: number; bonus: boolean }
  | { type: 'generatorDropped'; generatorId: number; playerId: number }
  | { type: 'generatorThrown'; generatorId: number; playerId: number; toX: number; toY: number }
  | { type: 'generatorDisarmed'; generatorId: number; playerId: number }
  | { type: 'generatorDudCleaned'; generatorId: number; x: number; y: number }
  | { type: 'blockDestroyed'; x: number; y: number; by: 'flame' | 'vehicle' | 'crush' }
  | { type: 'pickupRevealed'; pickupId: number; x: number; y: number; kind: PickupKind }
  | { type: 'pickupCollected'; pickupId: number; playerId: number; kind: PickupKind; wasted: boolean }
  | { type: 'pickupBurned'; pickupId: number; x: number; y: number }
  | { type: 'pickupDropped'; pickupId: number; x: number; y: number; kind: PickupKind }
  | {
      type: 'playerEliminated';
      playerId: number;
      cause: EliminationCause;
      x: number;
      y: number;
      /** V2: credited eliminator (null = nobody: own blast, environment, teammate ...). */
      creditId: number | null;
      assistIds: number[];
    }
  /** V2: a generator-contact ability acted (kick, punch, disarm, pass-through). */
  | { type: 'contactUsed'; playerId: number; ability: ContactAbility; generatorId: number }
  /** V2: a contact ability was picked up / replaced the previous one. */
  | { type: 'contactEquipped'; playerId: number; ability: ContactAbility; replaced: ContactAbility | null }
  /** V2: button B resolved to this action. */
  | {
      type: 'specialUsed';
      playerId: number;
      action: 'melee' | 'vehicle' | 'vehicleGenerator' | 'globalKnockdown' | 'localChampion';
    }
  /** A VEHICLE GENERATOR carrier started driving: the generator's three-second fuse is running. */
  | {
      type: 'vehicleGeneratorLaunched';
      vehicleId: number;
      ownerId: number;
      kind: VehicleKind;
      generatorId: number;
      targetId: number | null;
    }
  /** The carrier let go: the generator is thrown from (fromX, fromY) to (toX, toY) at `targetId`. */
  | {
      type: 'vehicleGeneratorReleased';
      vehicleId: number;
      ownerId: number;
      generatorId: number;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      targetId: number | null;
      landTick: number;
      boomTick: number;
    }
  /** V2: a protection layer absorbed a lethal hit (Okada also emits okadaBroken). */
  | { type: 'protectionBroken'; playerId: number; layer: 'okada' | 'armour'; x: number; y: number }
  /** Campaign: one hit resolved (damage, daze, a shield absorbing it ...). Every outcome is an event: nothing is silent. */
  | {
      type: 'campaignHit';
      victimId: number;
      byId: number | null;
      source: CampaignHitSource;
      result: CampaignHitResult;
      damage: number;
      hpAfter: number;
      maxHp: number;
      dazeTicks: number;
      x: number;
      y: number;
    }
  /** Campaign: an enemy or the player ran out of health. */
  | {
      type: 'campaignDefeated';
      victimId: number;
      byId: number | null;
      source: CampaignHitSource;
      enemyKind: EnemyKind | null;
      x: number;
      y: number;
    }
  /** Raid: marked cargo, crates and barrels take damage from blasts (see raid-sim). */
  | {
      type: 'cargoHit';
      id: string;
      x: number;
      y: number;
      hpAfter: number;
      maxHp: number;
      byId: number | null;
    }
  | {
      type: 'cargoDestroyed';
      id: string;
      kind: 'cargo' | 'crate' | 'barrel';
      x: number;
      y: number;
      marked: boolean;
      byId: number | null;
    }
  | { type: 'raidDoorOpened'; id: string; x: number; y: number }
  | { type: 'raidRoomOpened'; id: string }
  | { type: 'raidWaveStarted'; index: number; total: number }
  | { type: 'raidExtractionOpened'; x: number; y: number }
  | { type: 'raidOutcome'; outcome: RaidOutcome }
  /** Raid: a conveyor shipment is telegraphed; it starts moving along `tiles` (indices) after `warnTicks`. */
  | { type: 'raidShipmentWarning'; shipmentId: string; beltId: string; tiles: number[]; warnTicks: number }
  /** Raid: the player took a side room's bonus (heal segment, Armour plate, star token). */
  | { type: 'raidBonusTaken'; roomId: string; kind: BonusKind; x: number; y: number }
  /** A thrown object left its thrower: the cue (warnTicks of telegraph) comes BEFORE it moves. */
  | {
      type: 'projectileLaunched';
      id: number;
      ownerId: number;
      kind: EnemyAttackKind;
      strong: boolean;
      fromX: number;
      fromY: number;
      path: number[];
      stepTicks: number;
      launchTick: number;
      warnTicks: number;
    }
  | {
      type: 'projectileHit';
      id: number;
      kind: EnemyAttackKind;
      victimId: number | null;
      result: CampaignHitResult | 'wall' | 'blocked' | 'expired';
      x: number;
      y: number;
    }
  /** Campaign: a lieutenant or boss called for reinforcements (the mission / raid runtime answers; nothing spawns here). */
  | {
      type: 'reinforcementCalled';
      callId: number;
      callerId: number;
      enemyKind: EnemyKind | null;
      team: number;
      x: number;
      y: number;
      count: number;
      untilTick: number;
    }
  /** V2 City Rumble: an elimination reward was granted to the credited eliminator. */
  | { type: 'rewardGranted'; playerId: number; kind: PickupKind; kills: number }
  /** V2 respawn modes. */
  | { type: 'playerRespawned'; playerId: number; x: number; y: number }
  /** V2 sideline spectator throw: lands (as a live generator) at toX/toY on landTick. */
  | {
      type: 'spectatorThrow';
      playerId: number;
      generatorId: number;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      landTick: number;
    }
  | { type: 'playerJumped'; playerId: number }
  | { type: 'okadaMounted'; playerId: number }
  | { type: 'okadaBroken'; playerId: number; x: number; y: number }
  | { type: 'skillUsed'; playerId: number; skill: AttackKind; targetId: number | null }
  /** A kill streak reached a threshold of the loadout: the reward is earned (`vehicle` for a VEHICLE GENERATOR). */
  | {
      type: 'streakRewardEarned';
      playerId: number;
      reward: StreakRewardKind;
      kills: number;
      vehicle?: VehicleKind;
    }
  /** A one-use reward was spent (VEHICLE GENERATOR launched, GLOBAL KNOCKDOWN fired). */
  | { type: 'streakRewardUsed'; playerId: number; reward: StreakRewardKind }
  /** QUICK HANDS ran out. */
  | { type: 'streakRewardEnded'; playerId: number; reward: StreakRewardKind }
  /** A death cleared rewards that were still unused. */
  | { type: 'streakRewardResumed'; playerId: number; reward: StreakRewardKind; ticksLeft: number }
  /** GLOBAL KNOCKDOWN: an object is thrown from the building side at one rival (one event per rival). */
  | {
      type: 'knockdownThrown';
      ownerId: number;
      targetId: number;
      fromX: number;
      fromY: number;
      landTick: number;
    }
  /** The object hit the rival's head: they fall and lie there until `until`. */
  | { type: 'knockdownHit'; ownerId: number; playerId: number; x: number; y: number; until: number }
  /** The rival got up. */
  | { type: 'knockdownEnded'; playerId: number }
  /** LOCAL CHAMPION began: the crowd throws at rivals near `ownerId` until `endTick`. */
  | { type: 'localChampionStarted'; ownerId: number; endTick: number }
  /** The crowd threw at `targetId`'s tile (landX, landY): the object lands on `landTick`; stepping off dodges it. */
  | {
      type: 'localChampionThrow';
      ownerId: number;
      targetId: number;
      fromX: number;
      fromY: number;
      landX: number;
      landY: number;
      landTick: number;
    }
  /** The object hit `playerId`: a short daze until `until` (no knockdown, never lethal). */
  | { type: 'localChampionHit'; ownerId: number; playerId: number; x: number; y: number; until: number }
  /** The rival stepped off the landing tile: the object hit the ground. */
  | { type: 'localChampionMissed'; ownerId: number; playerId: number; x: number; y: number }
  /** The window is over (`time`) or the owner died (`died`). */
  | { type: 'localChampionEnded'; ownerId: number; reason: 'time' | 'died' }
  /** A melee press began its startup (the telegraph: a raised fist, a braced shoulder ...). */
  | { type: 'attackStarted'; playerId: number; skill: AttackKind; targetId: number; resolveTick: number }
  /** A melee attack finished its startup: it connected (`targetId`) or whiffed (null). */
  | { type: 'attackResolved'; playerId: number; skill: AttackKind; targetId: number | null; hit: boolean }
  /** Combat pilot: an accepted punch press swings (at an enemy in reach, `targetId`, or at the air: null). */
  | { type: 'punchSwing'; playerId: number; dir: Dir; targetId: number | null }
  /** Combat pilot: a generator press that could not be done, and why (all sockets in use, the tile taken, hit-stun ...). */
  | {
      type: 'placeRefused';
      playerId: number;
      reason: 'capacity' | 'occupied' | 'stunned' | 'busy';
      x: number;
      y: number;
    }
  /**
   * Campaign tactics layer only (docs/CAMPAIGN_SECTOR_AI.md, "Telegraph contract"): one readable enemy beat for the
   * renderer and audio. `windup`: a punch on (x, y) in `dir`, or a throw from (x, y) along `dir`, lands at `untilTick`;
   * `recovery`: planted from `fromTick` to `untilTick` (the punish window); `stagger`: reeling until `untilTick` (its
   * wind-up was cut); `alert`: it spotted the human at (x, y) (`byId`: the ally whose call alerted it, else null);
   * `investigate`: it goes to look at the COARSE spot (x, y) after a noise (never the source tile); `lost`: it gave up
   * the chase and watches until `untilTick` before walking back to (x, y).
   */
  | {
      type: 'enemyCue';
      playerId: number;
      cue: EnemyCueKind;
      fromTick: number;
      untilTick: number;
      dir: Dir | null;
      x: number;
      y: number;
      byId: number | null;
    }
  /** A hit that dazed or displaced the target cut a melee startup short. */
  | { type: 'attackInterrupted'; playerId: number; byId: number }
  | { type: 'playerPushed'; playerId: number; byId: number; fromX: number; fromY: number }
  | { type: 'playerDazed'; playerId: number; byId: number | null }
  | { type: 'cursed'; playerId: number; curse: CurseKind }
  | { type: 'vehicleEntryBegan'; playerId: number }
  | { type: 'vehicleEntryCancelled'; playerId: number; reason: 'cancel' | 'timeout' }
  | { type: 'vehicleWarning'; vehicleId: number; kind: VehicleKind; ownerId: number; entry: TilePos }
  | { type: 'vehicleLaunched'; vehicleId: number; kind: VehicleKind; ownerId: number }
  | { type: 'vehicleHitPlayer'; vehicleId: number; playerId: number }
  | { type: 'vehicleHitGenerator'; vehicleId: number; generatorId: number }
  | { type: 'vehicleDamaged'; vehicleId: number; damage: number; total: number; resistance: number }
  | { type: 'vehicleDestroyed'; vehicleId: number; x: number; y: number; reason: 'blast' | 'crash' }
  | { type: 'vehicleExited'; vehicleId: number }
  | { type: 'crushWarning'; x: number; y: number; landTick: number }
  | { type: 'crushLanded'; x: number; y: number }
  | {
      type: 'crowdWarning';
      throwId: number;
      x: number;
      y: number;
      kind: 'bottle' | 'firecracker';
      landTick: number;
    }
  | { type: 'crowdLanded'; throwId: number; x: number; y: number; kind: 'bottle' | 'firecracker' }
  | { type: 'hazardTriggered'; playerId: number; kind: 'pothole' | 'oil' }
  /** A stage hazard is telegraphed (warning starts now, it becomes real at `startTick`). */
  | { type: 'stageWarning'; event: StageEvent }
  /** A stage hazard becomes real (sweep enters, strike lands, push blows, drop lands). */
  | { type: 'stageStarted'; event: StageEvent }
  | { type: 'stageEnded'; eventId: number; id: number }
  /** A sweep vehicle moved onto a tile. */
  | { type: 'stageSweepStep'; id: number; x: number; y: number }
  | { type: 'stageBlockDropped'; x: number; y: number; style: StageHazardStyle }
  | { type: 'playerTeleported'; playerId: number; fromX: number; fromY: number; toX: number; toY: number }
  | { type: 'generatorDoused'; generatorId: number }
  /** An endgame trap wave is telegraphed (wave 0 = the start of the final-30-seconds escalation). */
  | { type: 'trapsWarning'; wave: number; tiles: TrapTile[]; liveTick: number }
  /** An endgame trap wave is live. */
  | { type: 'trapsActivated'; wave: number; tiles: TrapTile[] }
  /** Campaign mission: the first playing tick of a mission match. */
  | { type: 'missionStarted'; missionId: MissionId; objective: ObjectiveKind; bossId: number }
  /** Campaign mission: phase `phase` (0-2) started, or its goal was reached (`cleared`). */
  | { type: 'missionPhase'; phase: 0 | 1 | 2; change: 'started' | 'cleared' }
  /** Campaign mission: an objective node changed state (progress / done / live / reset). */
  | {
      type: 'missionNode';
      nodeId: string;
      x: number;
      y: number;
      state: MissionNodeState;
      fraction: number;
    }
  /** Campaign mission: a strike, convoy, rail window, contingency or reinforcement is telegraphed. */
  | { type: 'missionWarning'; warning: MissionWarningView }
  /**
   * Campaign mission: a phase's objective is broken; the boss's shield is down until `untilTick` (decisions BX1-BX3).
   * Boss missions add where he restores it (`anchorX` / `anchorY`) and the blast hits he has left.
   */
  | {
      type: 'bossExposed';
      bossId: number;
      untilTick: number;
      anchorX?: number;
      anchorY?: number;
      hitsLeft?: number;
    }
  /**
   * Campaign boss mission (decision BX2): a blast (or another lethal event) reached the exposed boss: he loses one hit,
   * reels and re-shields; the next phase starts. The last hit is a `bossDefeated` instead.
   */
  | {
      type: 'bossHit';
      bossId: number;
      byId: number | null;
      hitsLeft: number;
      maxHits: number;
      x: number;
      y: number;
    }
  /** Campaign boss mission (decision BX3): the human's punch interrupted the boss's restore: the window lasts longer. */
  | { type: 'bossInterrupted'; bossId: number; byId: number; untilTick: number }
  /** Campaign mission: the boss is protected again (`phase`: a new phase / the window ran out). */
  | { type: 'bossShielded'; bossId: number; reason: 'start' | 'phase' | 'expired' }
  /** Campaign mission: the boss was eliminated while exposed (or ousted). */
  | { type: 'bossDefeated'; bossId: number; creditId: number | null; defeat: 'eliminated' | 'ousted' }
  /** Campaign mission: the final result (the match ends next). */
  | { type: 'missionOutcome'; outcome: MissionOutcome; phaseState: MissionPhaseState }
  /** Campaign mission: the HUD line changed. */
  | { type: 'missionCallout'; text: string }
  /**
   * Field mission `destroyTargets` leg: a blast hit a piece of Ring equipment (`hpAfter` 0 = destroyed; `left` = targets
   * of the leg still standing after this hit).
   */
  | {
      type: 'fieldTargetHit';
      targetId: string;
      label: string;
      x: number;
      y: number;
      hpAfter: number;
      maxHp: number;
      left: number;
      byId: number | null;
    }
  /** Mission sector: a gate barricade opened between legs (its tiles are open floor now). */
  | { type: 'sectorGateOpened'; gateId: string; tiles: number[] };
