/** Public API of the simulation. Outer layers import from here, never from systems/ directly. */
export { createGame, createPlayer, crushSchedule, DEFAULT_SETTINGS, MAX_PLAYERS, MIN_PLAYERS } from './state';
export { tick } from './tick';
export { normaliseLoadoutBonus, seatBaseCapacity, seatBaseRange, seatMaxCapacity } from './systems/loadout';
export { DEFAULT_CONFIG, TICK_RATE, mergeConfig, mergeLayers, ticks } from './config';
export type { AttackSpec, DeepPartial, GameConfig, RewardKind, VehicleSpec } from './config';
export * from './types';
export {
  DIRS,
  DIR_VEC,
  OPPOSITE,
  inBounds,
  manhattan,
  stepPos,
  tileAt,
  tileIndex,
  tileX,
  tileY,
} from './grid';
export {
  ARENAS,
  CAMPAIGN_ARENAS,
  CAMPAIGN_ARENA_IDS,
  DEFAULT_ARENA_ID,
  EXPERIMENTAL_ARENA_IDS,
  MOBILE_TEST_ARENA_ID,
  RAID_ARENAS,
  RAID_ARENA_IDS,
  RUMBLE_ARENA_IDS,
  STANDARD_ARENA_IDS,
  getArena,
} from './arenas';
export type { CombatProfile, FormatState, JunctionState, TeamFormat } from './types';
export type {
  ArenaDef,
  ArenaInfo,
  ArenaKind,
  CoverRect,
  DistrictDef,
  DistrictLink,
  HazardSchedule,
  StageHazardDef,
} from './arenas';
export { isLethalStageEvent, laneEscapeSteps, manholePartners } from './systems/stage';
export { CHARACTERS, CHARACTER_IDS } from './data/characters';
export type { CharacterDef } from './data/characters';
export { PICKUP_DEFS } from './data/pickups';
export { VEHICLE_DEFS } from './data/vehicles';
export { SKILL_DEFS } from './data/skills';
export {
  ATTACK_AXES,
  ATTACK_DEFS,
  ATTACK_KINDS,
  controlValueSeconds,
  controlValueTicks,
  dominates,
} from './data/attacks';
export type { AttackDef } from './data/attacks';
export { defaultAttacks, fighterRoster, getFighter, isFighterId } from './data/fighters';
export type {
  ExperimentalFighterId,
  FighterCostume,
  FighterDef,
  FighterId,
  FighterStatus,
  FighterTrait,
} from './data/fighters';
export { STREAK_REWARD_DEFS, freshStreakRewards, heldStreakRewards } from './data/streaks';
export type { StreakRewardDef } from './data/streaks';
export { allowedVehicles, drawVehicle, grantStreakReward, quickHandsActive } from './systems/streaks';
export type { SkillDef } from './data/skills';
export { createRng, nextFloat, nextInt, pick, shuffle } from './rng';
export type { RngHolder } from './rng';
export {
  allBorderEntries,
  buildRoute,
  entryKey,
  listEntries,
  listKekeTurns,
  straightLeg,
} from './systems/entries';
export type { EntryView } from './systems/entries';
export { vehicleHitTiles, vehicleStepTicks } from './systems/vehicles';
export { alivePlayers, movementLocked, playerStepTicks } from './systems/queries';
export { readyToStep } from './systems/movement';
export { secondsRemaining } from './systems/match';
export { observe } from './observe';
export type { Observation } from './observe';
export { previewBlast, previewBlastParts } from './systems/explosions';
export type { BlastPart } from './systems/explosions';
export { flameHarms } from './systems/queries';
export {
  addBlastPreview,
  addLiveFlames,
  applyDangerPriority,
  emptyBlastTiles,
  blastSafetyApplies,
  blastViewer,
  labelFlame,
  labelGenerator,
} from './systems/blastSafety';
export type { BlastLabel, BlastTiles } from './systems/blastSafety';
export { previewSpecial } from './systems/actions';
export type { SpecialAction } from './systems/actions';
export { chooseAutoVehicle, scoreRoute } from './systems/autoVehicle';
export type { AutoVehicleChoice, AutoVehicleView } from './systems/autoVehicle';
export { squareFootprint } from './systems/explosions';
export {
  inDisc,
  lineBetween,
  radialFootprint,
  radialOffsets,
  radialRadius,
  radialSquareRadius,
} from './systems/blastShape';
export type { RadialOffset, RadialOptions } from './systems/blastShape';
export {
  attackReady,
  chooseAttack,
  lineTarget,
  loadoutOf,
  meleeStartupTicks,
  meleeTarget,
  primaryOf,
} from './systems/skills';
export type { AttackChoice } from './systems/skills';
export { localChampionTargets, useLocalChampion } from './systems/localChampion';
export { moveWouldAct } from './systems/contact';
export { autoRouteOptions, drivableStretch } from './systems/autoVehicle';
export { canHarm, isOpponent, teammates } from './systems/queries';
export { rankPlayers, teamStandings, timedResult } from './systems/match';
export type { TeamStanding } from './systems/match';
export { previewRewards, rewardUseful, rewardsFor } from './systems/rewards';
export {
  BLAST_RULE_BY_GAME,
  DEFAULT_TIMED_SECONDS,
  RUMBLE_MODES,
  TEAM_NAMES,
  TIMED_MINUTES,
  activeFormat,
  assignTeams,
  blastConfig,
  isRespawnMode,
  isTeamMode,
  modeConfig,
  teamHome,
} from './modes';
export { isSpawnProtected } from './systems/respawn';
export {
  ALL_COMBAT_PROFILE_IDS,
  COMBAT_PROFILES,
  COMBAT_PROFILE_IDS,
  JUNCTION_RULES,
  LOCKOUT_KINDS,
  TEAM_FORMATS,
  TEAM_MODE_PROFILE,
  junctionZone,
  parseCombatProfile,
  setCombatProfile,
  planFormat,
  profileApplies,
  profileLayer,
  walkDistances,
  zoneAnchor,
} from './teamExperiment';
export type { CombatProfileDef, FormatPlan, LockoutKind, Rect, TeamFormatDef } from './teamExperiment';
export { holderOf, inJunctionZone } from './systems/junction';
export { scaledRecovery } from './systems/skills';
export { canThrow, laneStep, spectatorLane, spectatorLanding, validLanding } from './systems/spectators';
export type { LaneTile, SpectatorView } from './systems/spectators';
export * from './mission';
export * from './campaign/types';
export * from './raid';
export { BOSS_BALANCE, CAMPAIGN_CONFIG, OSHODI_COMBAT_PILOT, campaignConfig } from './config';
export type { BossBalance } from './config';
export type { CombatPilotConfig } from './config';
export type { CampaignConfig, EnemyAwareness, EnemyMeleeSpec } from './config';
export {
  CAMPAIGN_LEVELS,
  CAMPAIGN_LEVEL_DEFS,
  DEFAULT_CAMPAIGN_LEVEL,
  campaignEnemyLevel,
  campaignTacticsLayer,
  isCampaignLevel,
  levelConfigLayer,
  levelMaxHp,
} from './campaign/levels';
export type { CampaignLevel, CampaignLevelDef } from './campaign/levels';
export { ENEMY_KINDS, ENEMY_KIND_IDS, enemyDef } from './data/enemies';
export {
  DEFAULT_VARIANT_OF_KIND,
  ENEMY_VARIANTS,
  ENEMY_VARIANT_IDS,
  isEnemyVariantId,
  variantOf,
} from './data/enemyVariants';
export type { EnemyPersonality, EnemyVariantDef, EnemyVariantId } from './data/enemyVariants';
export type { EnemyKindDef } from './data/enemies';
export {
  applyCampaignHit,
  createVitals,
  isCampaignInvulnerable,
  resetVitals,
  vitalsFor,
} from './systems/campaignDamage';
export type { CampaignHitOptions } from './systems/campaignDamage';
export { enemyHealthView, humanPlayerId, playerVitalsView } from './systems/campaignView';
export type { EnemyHealthView, PlayerVitalsView } from './systems/campaignView';
// campaign enemy attacks: projectiles, punches, group tactics (docs/CAMPAIGN_ATTACKS.md)
export { chooseThrow, enemyMeleeTarget, throwReach, updateEnemyCalls } from './systems/enemyActions';
export type { ThrowChoice } from './systems/enemyActions';
export {
  arrivalTick,
  enemyFireOf,
  launchProjectile,
  sameSide,
  throwPath,
  updateProjectiles,
} from './systems/projectiles';
export { enemyGroupDirective, findChokepoint, standoffSlots, surroundSlots } from './campaign/tactics';
export { ENEMY_ATTACK_SETS, THROWN_KINDS, thrownKindFor } from './data/enemyAttacks';
export type { EnemyAttackSet } from './data/enemyAttacks';
// the City Rumble combat test lab (temporary playtest tool, docs/COMBAT_TEST_LAB.md)
export { CLASSIC_COMBAT_PRESET, COMBAT_LAB_PRESETS } from './config';
export type { CombatLabLevel, CombatLabPreset } from './config';
export {
  applyClassicCombat,
  combatLabAllowed,
  feelPresetFor,
  labAttackSpec,
  labReach,
  setCombatLabLevel,
} from './systems/combatLab';
export type { CombatLabStats } from './types';
// the experimental generator arsenal (local-only comparison tool, docs/CAREER_ARSENAL_STAGE_A.md)
export {
  ARSENAL,
  ARSENAL_KINDS,
  arsenalFuseTicks,
  arsenalRange,
  arsenalSpecOf,
  isArsenalKind,
} from './data/arsenal';
export type { ArsenalKind, ArsenalSpec } from './data/arsenal';
export { arsenalAllowed, generatorFuseTotal, setSeatArsenal } from './systems/arsenal';
// the Sudden Death test match (temporary playtest tool, decisions SD-T)
export {
  SUDDEN_DEATH_TEST_ARENA,
  SUDDEN_DEATH_TEST_COLLAPSE_TICKS,
  SUDDEN_DEATH_TEST_CONFIG,
  SUDDEN_DEATH_TEST_CORE,
  SUDDEN_DEATH_TEST_PLAYERS,
  SUDDEN_DEATH_TEST_SETTINGS,
} from './suddenDeathTest';
export { frontRadius, frontRing } from './systems/suddenDeathFront';
export type { SuddenDeathFront } from './types';
// the Tactical Trap pilot (docs/TACTICAL_TRAP_PILOT.md): line of sight, attack phases, slow arithmetic
export { TACTICAL_TRAP_ENEMY_ATTACKS, TACTICAL_TRAP_PILOT, tacticalTrapLayer } from './config';
export type { TacticalTrapConfig, TrapPerception } from './config';
export {
  bodyTiles,
  canSeePlayer,
  canSeeTile,
  enemySeesPerson,
  inViewCone,
  traceBlocked,
} from './systems/sight';
export {
  CAMPAIGN_TACTICS,
  CAMPAIGN_TACTICS_ENEMY_ATTACKS,
  CAMPAIGN_TACTICS_LEVELS,
  NIGHT_SIGHT_LEVELS,
  RAID_TACTICS_LEVELS,
  campaignTacticsFor,
  raidTacticsFor,
  tacticsCombat,
} from './config';
export type {
  CampaignTacticsConfig,
  ClassicRaidTactics,
  NightSightConfig,
  RaidRouteStyle,
  TrapSenseSpec,
  TrapSenseTier,
} from './config';
export {
  addEnemyMind,
  callEnemyIn,
  coverTile,
  enemyLookout,
  enemyMindView,
  investigateSpot,
  noiseBand,
  resolveTerritory,
  territoryDirective,
  territoryDistance,
  updateTerritory,
} from './systems/territory';
export type { EnemyMindViewState } from './systems/territory';
export { isCalmMind, tacticsEnemyStepTicks } from './systems/enemyPace';
export { tacticsPunchDamage, tacticsPunchFloor } from './systems/skills';
export { tacticsBlastDamage } from './systems/lethality';
export type { NearRing, SightView } from './systems/sight';
export {
  enemyAttackPhase,
  kindStepTicks,
  punchFloor,
  realisedSlow,
  slowExtraStepTicks,
  windupTicks,
} from './systems/tacticalTrap';
export type { AttackPhase } from './systems/tacticalTrap';
