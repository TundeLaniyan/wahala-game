/**
 * The simulation pipeline. `tick` advances a GameState by exactly one fixed step.
 * The order of the stages below is part of the game rules; see docs/ARCHITECTURE.md.
 */
import type { GameState, Intent, Intents, Player, SimEvent } from './types';
import { dropLoot } from './systems/drops';
import { resolveExplosions } from './systems/explosions';
import {
  detonateRemote,
  performAction,
  tryDisarm,
  tryPlaceGenerator,
  updateGeneratorMotion,
  updateGeneratorTimers,
} from './systems/generators';
import { applyLethalHits, collectFlameHits } from './systems/lethality';
import type { LethalHit } from './systems/lethality';
import { evaluateMatchEnd } from './systems/match';
import { updateMovement } from './systems/movement';
import { burnPickups, collectPickups } from './systems/pickups';
import { updateAttacks, useSkill } from './systems/skills';
import {
  applyBlastExposure,
  expireEntryModes,
  handleVehicleIntent,
  updateVehicles,
} from './systems/vehicles';
import { updateCrowd } from './systems/crowd';
import { updateCrush } from './systems/crush';
import { updateEndgameTraps, updateFloorHazards } from './systems/hazards';
import { armTeleports, updateStage } from './systems/stage';
import { resolveRewardSpecial, resolveSpecial, retryKeptSpecial } from './systems/actions';
import { isPilotHuman, pilotIntents, pilotPending } from './systems/pilotCombat';
import { updateLifePerks } from './systems/lifePerks';
import { grantRewards } from './systems/rewards';
import { scheduleRespawns, updateRespawns } from './systems/respawn';
import { updateJunction } from './systems/junction';
import { updateSpectators } from './systems/spectators';
import { suddenDeathHoldsInput, updateSuddenDeath } from './systems/suddenDeath';
import { updateKnockdowns } from './systems/knockdown';
import { updateLocalChampion } from './systems/localChampion';
import { grantStreakRewards, quickHandsPlacement, updateStreaks } from './systems/streaks';
import { missionAfterEliminations, updateMission } from './mission/runtime';
import { updateEnemyCalls } from './systems/enemyActions';
import { updateTerritory } from './systems/territory';
import { updateProjectiles } from './systems/projectiles';
import { raidAfterEliminations, updateRaid } from './raid/runtime';

export function tick(state: GameState, rawIntents: Intents = {}): SimEvent[] {
  const intents: Intents = suddenDeathHoldsInput(state) ? {} : rawIntents; // the SUDDEN DEATH title card
  const events: SimEvent[] = [];
  state.tick++;

  if (state.match.phase === 'ended') {
    settle(state);
    return events;
  }
  if (state.match.phase === 'countdown') {
    state.match.countdownRemaining--;
    if (state.match.countdownRemaining <= 0) {
      state.match.phase = 'playing';
      events.push({ type: 'matchStarted' });
    }
    return events;
  }

  state.match.playTicks++;
  updateRespawns(state, events);
  updateLifePerks(state);
  updateStreaks(state, events);
  updateKnockdowns(state, events);
  updateLocalChampion(state, events);
  expireEntryModes(state, events);
  applyIntents(state, intents, events);
  updateMovement(state, intents, events);
  updateAttacks(state, events);
  updateProjectiles(state, events); // campaign enemies' thrown objects (absent in a normal match)
  updateEnemyCalls(state, events);
  if (state.territory) updateTerritory(state, events); // campaign tactics: the territorial state machine
  updateSpectators(state, intents, events);
  updateFloorHazards(state, events);
  armTeleports(state);
  updateGeneratorMotion(state, events);
  collectPickups(state, events);
  updateGeneratorTimers(state, events);

  const hits: LethalHit[] = [];
  updateVehicles(state, hits, events);
  updateCrush(state, hits, events);
  updateEndgameTraps(state, events);
  updateCrowd(state, hits, events);
  updateStage(state, hits, events);
  if (state.mission) updateMission(state, events);
  if (state.raid) updateRaid(state, events);
  updateSuddenDeath(state, hits, events);
  resolveExplosions(state, events);
  burnPickups(state, events);
  hits.push(...collectFlameHits(state));

  const eliminated = withCampaignDefeats(state, applyLethalHits(state, hits, events));
  grantRewards(state, events);
  grantStreakRewards(state, events);
  if (state.mission) missionAfterEliminations(state, eliminated, events);
  if (state.raid) raidAfterEliminations(state, eliminated, events);
  scheduleRespawns(state, eliminated);
  applyBlastExposure(state, events);
  dropLoot(state, eliminated, events);
  expire(state);
  if (state.junction) updateJunction(state, events); // Hold the Junction: who holds the zone (absent in every other match)
  evaluateMatchEnd(state, events);
  return events;
}

/**
 * The ids to treat as eliminated this tick: `applyLethalHits`' list plus the campaign human when an enemy attack
 * (a punch, a thrown object, a belt) defeated them. Those defeats go through `applyCampaignHit` -> `eliminate()` in an
 * earlier system of the tick, never through `applyLethalHits`, so without this the human was down with no respawn
 * scheduled and no life spent (the "DOWN - Back in 1" freeze). `eliminate()` stamps `eliminatedTick`, so "defeated this
 * tick" is read from the player, once: an id already in the list is never added twice (idempotent). Multiplayer seats
 * have no `vitals` and are never added, so every non-campaign match is unchanged.
 */
function withCampaignDefeats(state: GameState, eliminated: number[]): number[] {
  for (const p of state.players) {
    if (p.alive || !p.vitals || p.enemyKind !== undefined || p.eliminatedTick !== state.tick) continue;
    if (!eliminated.includes(p.id)) eliminated.push(p.id);
  }
  return eliminated;
}

function applyIntents(state: GameState, intents: Intents, events: SimEvent[]): void {
  for (const p of state.players) {
    const intent = intents[p.id];
    if (!p.alive) continue;
    if (!intent) {
      quickHandsPlacement(state, p, {}, events); // a kept press is done as soon as it can be
      if (isPilotHuman(state, p) && pilotPending(state, p.id)) pilotTurn(state, p, {}, events);
      if (state.combatLab) retryKeptSpecial(state, p, events); // the combat test lab's kept B press
      continue;
    }
    if (intent.vehicle) handleVehicleIntent(state, p, intent.vehicle, events);
    if (intent.detonate) detonateRemote(state, p);
    if (intent.disarm) tryDisarm(state, p, events);
    if (intent.action) performAction(state, p, events);
    if (intent.skill) useSkill(state, p, events);
    // the Oshodi combat pilot's human: B and A go through the pilot (its punch, a short press buffer; CP2-CP5)
    if (isPilotHuman(state, p) && p.streakRewards.quickHandsUntil <= state.tick) {
      pilotTurn(state, p, intent, events);
      continue;
    }
    if (intent.special) resolveSpecial(state, p, events);
    else if (state.combatLab) retryKeptSpecial(state, p, events); // the combat test lab's kept B press
    if (p.streakRewards.quickHandsUntil > state.tick) quickHandsPlacement(state, p, intent, events);
    else if (intent.place) tryPlaceGenerator(state, p, events);
  }
}

function pilotTurn(state: GameState, p: Player, intent: Intent, events: SimEvent[]): void {
  pilotIntents(state, p, intent, events, () => resolveRewardSpecial(state, p, events) !== null);
}

/** Drops flames and blast records whose time is up. */
function expire(state: GameState): void {
  state.flames = state.flames.filter((f) => f.endTick > state.tick + 1);
  state.blasts = state.blasts.filter((b) => b.endTick > state.tick + 1);
}

/** After the match ends the world is frozen except for purely visual countdowns. */
function settle(state: GameState): void {
  for (const p of state.players) if (p.stepRemaining > 0) p.stepRemaining--;
  state.flames = state.flames.filter((f) => f.endTick > state.tick);
  state.blasts = state.blasts.filter((b) => b.endTick > state.tick);
}
