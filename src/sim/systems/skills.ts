/**
 * Close-range, non-lethal attacks (decisions CB1-CB4, FC1-FC4). B next to a rival starts an attack; it takes effect
 * `startupTicks` later against whoever is in reach THEN (a rival who stepped away is a whiff). The catalogue
 * (`config.skills.attacks`, named in `data/attacks.ts`) has eight attacks with different trades; a fighter throws
 * the `attacks.primary` of their `FighterDef` and, when the loadout has one, a `secondary` (resolver: `actions.ts`).
 *
 * Rules shared by every attack:
 *  - nothing roots the attacker EXCEPT where the spec says so (`plantedStartup`, `whiffRootTicks`, `hitRootTicks`:
 *    the attacker cannot take a step; they can still place generators and press B);
 *  - a whiff costs `whiffRecoveryTicks`, a hit `hitRecoveryTicks` (the global recovery: after it any rival is
 *    hittable again) and an attack with a `cooldownTicks` cannot be thrown again for that long (per attack);
 *  - the same attacker cannot affect the same victim again for `targetLockoutTicks` (no chain, no stun-lock);
 *  - a hit that `interrupts` cuts a pending attack of the victim short (a fast jab beats a slow wind-up);
 *  - STEP GRACE (decision FC1): a rival who began stepping away during the startup but has not yet visually crossed
 *    half the step (`config.skills.stepGrace`) is still hit;
 *  - NOTHING here kills a multiplayer fighter: every effect is a daze, a slow or a displacement (`AttackSpec.damage` is
 *    always 0). Against a CAMPAIGN victim (one carrying `Vitals`, decision CC4) the same effects land through
 *    `applyCampaignHit`, which also takes the segments of `config.campaign.playerDamage` (a Punch 1, a Bottle Strike 2 ...).
 * Everything is ticks and the match RNG is never used, so replays are identical.
 */
import { DIRS, DIR_VEC, tileAt } from '../grid';
import type { GridView } from '../grid';
import type { AttackSpec } from '../config';
import type { AttackKind, AttackLoadout, Dir, GameState, Player, SimEvent, SkillKind } from '../types';
import { Tile } from '../types';
import { CHARACTERS } from '../data/characters';
import { defaultAttacks } from '../data/fighters';
import { campaignConfig, tacticsCombat } from '../config';
import type { CampaignHitResult } from '../campaign/types';
import { recordHit } from './attribution';
import { applyCampaignHit } from './campaignDamage';
import { pushLanding } from './pushLanding';
import { enemyAfterPunch, enemyMeleeHit } from './enemyActions';
import { ENEMY_KINDS } from '../data/enemies';
import { beginStep } from './stepping';
import { isActing, playerStepTicks, playersAt, teammates } from './queries';
import { resolvePilotPunch } from './pilotCombat';
import { labReach, labReachesSpot, labStats } from './combatLab';
import { slowExtraStepTicks, trapPunchDamage, trapSlowOnHit } from './tacticalTrap';
import { pushEnemyCue } from './enemyCues';

/** The fighter's original skill (their character's); kept for the menu and the HUD label. */
export const skillOf = (p: Pick<Player, 'characterId'>): SkillKind => CHARACTERS[p.characterId].skill;

/** The attack B throws next to a rival: an override, else the fighter's definition (their character's skill). */
export const primaryOf = (p: Pick<Player, 'characterId' | 'attacks'>): AttackKind =>
  p.attacks?.primary ?? skillOf(p);

/**
 * The attacks `p` throws: the overrides of `PlayerSetup.attacks`, else their `FighterDef` (the secondary only when
 * `config.skills.secondaryAttacks` is on: off in the deployed game, decision FC5).
 */
export function loadoutOf(
  p: Pick<Player, 'characterId' | 'attacks'>,
  config: Pick<GameState['config'], 'skills'>,
): AttackLoadout {
  const base = defaultAttacks(p.characterId, config.skills.secondaryAttacks);
  return {
    primary: p.attacks?.primary ?? base.primary,
    secondary: p.attacks && 'secondary' in p.attacks ? (p.attacks.secondary ?? null) : base.secondary,
  };
}

/** The read-only part of the state attack rules look at (an Observation qualifies, so bots use the same code). */
export type AttackView = GridView & {
  readonly tick: number;
  readonly players: readonly Readonly<Player>[];
  readonly config: GameState['config'];
};

type Attacker = Readonly<Pick<Player, 'characterId' | 'meleeLock' | 'id' | 'attacks' | 'enemyKind'>>;

/**
 * Decision EF3: the human's attack on a campaign ENEMY seat (never a multiplayer rival, never an enemy's attack) lands
 * through a fresh daze immunity when it takes a segment (without a new daze), and its per-target lockout is capped
 * by `config.campaign.vsEnemy`. False in every multiplayer match (no seat has an `enemyKind`).
 */
const humanOnEnemy = (
  attacker: Readonly<Pick<Player, 'enemyKind'>>,
  victim: Readonly<Pick<Player, 'enemyKind'>>,
): boolean => attacker.enemyKind === undefined && victim.enemyKind !== undefined;

/** Can `attacker` start `kind` (default: their primary) on `victim` right now? Lockout, immunities - not recovery. */
export function attackable(
  state: { readonly tick?: number; readonly config: GameState['config'] },
  tick: number,
  attacker: Attacker,
  victim: Readonly<
    Pick<
      Player,
      'id' | 'dazeImmuneUntil' | 'slowImmuneUntil' | 'enemyKind' | 'controlGuardFrom' | 'controlGuardUntil'
    >
  >,
  kind: AttackKind = primaryOf(attacker),
): boolean {
  if (tick < (attacker.meleeLock[victim.id] ?? 0)) return false; // the per-target lockout
  const spec = state.config.skills.attacks[kind];
  // a pure daze has nothing to do to a victim who is still immune to one (a campaign enemy still takes the segment)
  // (under the campaign tactics layer every landed hit takes its segment: decision SA8)
  const segment =
    humanOnEnemy(attacker, victim) &&
    (tacticsCombat(state.config) !== undefined || campaignConfig(state.config).playerDamage[kind] > 0);
  if (spec.dazeTicks > 0 && spec.displacementTiles === 0 && tick < victim.dazeImmuneUntil && !segment)
    return false;
  // team-combat experiment (`config.skills.controlGuard`): the control-free window after any daze or carry, whoever threw it
  // (a hit that lands WHILE the victim is still controlled stacks as in the shipped game; it only moves the window)
  if (
    state.config.skills.controlGuard &&
    (spec.dazeTicks > 0 || spec.displacementTiles > 0) &&
    tick >= (victim.controlGuardFrom ?? Infinity) &&
    tick < (victim.controlGuardUntil ?? 0)
  )
    return false;
  // ... and neither has a pure slow
  if (
    spec.slowTicks > 0 &&
    spec.dazeTicks === 0 &&
    spec.displacementTiles === 0 &&
    tick < (victim.slowImmuneUntil ?? 0)
  )
    return false;
  return true;
}

/**
 * May `kind` start now? Not while winding up, not before its own cooldown (`AttackSpec.cooldownTicks`) is over, and not
 * inside the global recovery of the last attack (`skillReadyTick`) - except a DIFFERENT attack of the loadout, which
 * waits only the short follow-up gap (`config.skills.followUpGapTicks`) and its own recovery. A fighter with one
 * attack behaves exactly as before.
 */
export const attackReady = (
  state: { readonly tick: number; readonly config: GameState['config'] },
  p: Readonly<
    Pick<Player, 'skillReadyTick' | 'attackCooldowns' | 'attackRecovery' | 'attack' | 'lastAttack'>
  >,
  kind: AttackKind,
): boolean => {
  if (p.attack !== null || state.tick < (p.attackCooldowns?.[kind] ?? 0)) return false;
  if (state.tick >= p.skillReadyTick) return true;
  const last = p.lastAttack;
  return (
    last !== null &&
    last.kind !== kind &&
    state.tick >= last.endTick + state.config.skills.followUpGapTicks &&
    state.tick >= (p.attackRecovery?.[kind] ?? 0)
  );
};

/**
 * V2 melee target: an attackable opponent (never a teammate) on the faced tile, else on another adjacent tile in
 * the fixed order up, right, down, left (when `special.meleeAnyAdjacent`). Deterministic. `ok` filters further.
 */
export function meleeTarget<P extends Readonly<Player>>(
  state: { readonly players: readonly P[]; readonly config: GameState['config'] },
  p: Readonly<Player>,
  ok: (o: P) => boolean = () => true,
): { target: P; dir: Dir } | null {
  const order: Dir[] = [
    p.facing,
    ...(state.config.special.meleeAnyAdjacent ? DIRS.filter((d) => d !== p.facing) : []),
  ];
  for (const dir of order) {
    const v = DIR_VEC[dir];
    const x = p.x + v.dx;
    const y = p.y + v.dy;
    // players in id order: the same pick every time (bots call this with their Observation)
    const target = state.players.find(
      (o) => o.alive && o.x === x && o.y === y && o.id !== p.id && !teammates(p, o) && ok(o),
    );
    if (target) return { target, dir };
  }
  return null;
}

/** The rival a PRIMARY attack by `p` could start on now (adjacent, not locked out, not pointless), or null. */
export function attackTarget<P extends Readonly<Player>>(
  state: { readonly tick: number; readonly players: readonly P[]; readonly config: GameState['config'] },
  p: Readonly<Player>,
): { target: P; dir: Dir } | null {
  return meleeTarget(state, p, (o) => attackable(state, state.tick, p, o));
}

/** A rival exactly two tiles away in the faced line with open ground between (what a reach-2 attack aims at). */
export function lineTarget<P extends Readonly<Player>>(
  state: GridView & { readonly players: readonly P[] },
  p: Readonly<Player>,
  dir: Dir,
  ok: (o: P) => boolean = () => true,
): P | null {
  const v = DIR_VEC[dir];
  if (tileAt(state, p.x + v.dx, p.y + v.dy) !== Tile.Empty) return null;
  const x = p.x + v.dx * 2;
  const y = p.y + v.dy * 2;
  return (
    state.players.find(
      (o) => o.alive && o.x === x && o.y === y && o.id !== p.id && !teammates(p, o) && ok(o),
    ) ?? null
  );
}

/** What B would throw right now: which attack, at whom, and whether it can start this tick (else B is a no-op). */
export interface AttackChoice<P extends Readonly<Player> = Readonly<Player>> {
  kind: AttackKind;
  target: P;
  dir: Dir;
  ready: boolean;
}

/**
 * The attack B starts, in the fixed order (docs/FIGHTERS_AND_ATTACKS.md section 4):
 *  1. a rival on an ADJACENT tile (faced first): the PRIMARY if it is ready, else the SECONDARY if that is ready and
 *     can hit them; neither ready = B is spent on nothing (`ready: false`, never a vehicle or a reward);
 *  2. nobody adjacent: a ready attack of REACH 2 (primary first, then secondary) on a rival exactly two tiles away
 *     in the faced line with open ground between;
 *  3. otherwise null, and the rest of B's order (rewards, vehicle voucher) applies.
 */
export function chooseAttack<P extends Readonly<Player>>(
  state: AttackView & { readonly players: readonly P[] },
  p: Readonly<Player>,
): AttackChoice<P> | null {
  const loadout = loadoutOf(p, state.config);
  const kinds: AttackKind[] = loadout.secondary ? [loadout.primary, loadout.secondary] : [loadout.primary];
  // the City Rumble combat test lab (systems/combatLab.ts): the level's reach shape and aim help, same attacks
  if (state.config.combatLab && p.enemyKind === undefined) {
    for (const kind of kinds) {
      const found = labReach(state, p, (o) => !teammates(p, o) && attackable(state, state.tick, p, o, kind));
      if (found) return { kind, target: found.target, dir: found.dir, ready: attackReady(state, p, kind) };
    }
    return null;
  }
  let claimed: AttackChoice<P> | null = null;
  for (const kind of kinds) {
    const adj = meleeTarget(state, p, (o) => attackable(state, state.tick, p, o, kind));
    if (!adj) continue;
    const choice = { kind, target: adj.target, dir: adj.dir, ready: attackReady(state, p, kind) };
    if (choice.ready) return choice;
    claimed ??= choice; // an adjacent rival claims B even while everything recovers
  }
  if (claimed) return claimed;
  // campaign tactics (decision SA8): an enemy on the human's own tile is in reach (enemies keep off it; he may not)
  if (tacticsCombat(state.config) && p.enemyKind === undefined) {
    for (const kind of kinds) {
      const inside = state.players.find(
        (o: P) =>
          o.alive &&
          o.id !== p.id &&
          o.enemyKind !== undefined &&
          o.x === p.x &&
          o.y === p.y &&
          !teammates(p, o) &&
          attackable(state, state.tick, p, o, kind),
      );
      if (inside) return { kind, target: inside, dir: p.facing, ready: attackReady(state, p, kind) };
    }
  }
  for (const kind of kinds) {
    if (state.config.skills.attacks[kind].reach < 2 || !attackReady(state, p, kind)) continue;
    const target = lineTarget(state, p, p.facing, (o) => attackable(state, state.tick, p, o, kind));
    if (target) return { kind, target, dir: p.facing, ready: true };
  }
  return null;
}

/** Legacy `skill` intent: the faced tile only. */
export function useSkill(state: GameState, p: Player, events: SimEvent[]): void {
  if (!isActing(state, p) || p.entryUntil !== null) return;
  const v = DIR_VEC[p.facing];
  const target = playersAt(state, p.x + v.dx, p.y + v.dy).find(
    (o) => o.id !== p.id && !teammates(p, o) && attackable(state, state.tick, p, o),
  );
  if (target) beginAttack(state, p, target, p.facing, events);
}

/**
 * Ticks from the press to the hit of `kind` by `p`: the catalogue's startup, or a boss mission's readable wind-up for a
 * generator-bot seat (decision BB2: `campaignTactics.botMeleeWindupTicks`, present only in a boss fight with a boss
 * balance) when that is longer. The bots plan with the same number. Everyone else: the catalogue, as before.
 */
export function meleeStartupTicks(
  config: Pick<GameState['config'], 'skills' | 'campaignTactics'>,
  p: Readonly<Pick<Player, 'isBot' | 'enemyKind'>>,
  kind: AttackKind,
): number {
  const base = config.skills.attacks[kind].startupTicks;
  const windup = config.campaignTactics?.botMeleeWindupTicks;
  return windup !== undefined && p.isBot && p.enemyKind === undefined ? Math.max(base, windup) : base;
}

/**
 * Starts `kind` (default: the primary) on `target` (already in reach in `dir`): the startup runs, the effect follows.
 * Returns whether it began (not while recovering from the last attack, on cooldown or already winding up).
 */
export function beginAttack(
  state: GameState,
  p: Player,
  target: Player,
  dir: Dir,
  events: SimEvent[],
  kind: AttackKind = primaryOf(p),
): boolean {
  if (!attackReady(state, p, kind)) return false;
  const spec = state.config.skills.attacks[kind];
  p.facing = dir;
  const pending = {
    skill: kind,
    targetId: target.id,
    resolveTick: state.tick + meleeStartupTicks(state.config, p, kind),
    dir,
  };
  p.attack = pending;
  if (spec.cooldownTicks > 0) p.attackCooldowns[kind] = state.tick + spec.cooldownTicks; // spent even if it whiffs
  if (spec.plantedStartup) p.rootedUntil = Math.max(p.rootedUntil, pending.resolveTick); // VULNERABILITY: planted
  events.push({
    type: 'attackStarted',
    playerId: p.id,
    skill: kind,
    targetId: target.id,
    resolveTick: pending.resolveTick,
  });
  if (state.config.combatLab) {
    // the lab draws every accepted swing at the press (decision CL-L4)
    events.push({ type: 'punchSwing', playerId: p.id, dir, targetId: target.id });
    const st = labStats(state, p.id);
    if (st) st.started++;
  }
  return true;
}

/**
 * Combat test lab: B with nobody in reach (and nothing else to do) swings the primary attack at the faced tile. It
 * resolves like any attack (a rival who steps into reach during the startup is hit), else whiffs: a visible miss.
 */
export function beginAirSwing(state: GameState, p: Player, events: SimEvent[]): boolean {
  const kind = primaryOf(p);
  if (!attackReady(state, p, kind)) return false;
  const spec = state.config.skills.attacks[kind];
  const pending = { skill: kind, targetId: -1, resolveTick: state.tick + spec.startupTicks, dir: p.facing };
  p.attack = pending;
  if (spec.cooldownTicks > 0) p.attackCooldowns[kind] = state.tick + spec.cooldownTicks;
  if (spec.plantedStartup) p.rootedUntil = Math.max(p.rootedUntil, pending.resolveTick);
  events.push({
    type: 'attackStarted',
    playerId: p.id,
    skill: kind,
    targetId: -1,
    resolveTick: pending.resolveTick,
  });
  events.push({ type: 'punchSwing', playerId: p.id, dir: p.facing, targetId: null });
  const st = labStats(state, p.id);
  if (st) st.airSwings++;
  return true;
}

/** Resolves every attack whose startup is over. Runs each tick after movement (a rival who stepped away is missed). */
export function updateAttacks(state: GameState, events: SimEvent[]): void {
  for (const p of state.players) {
    if (!p.attack || state.tick < p.attack.resolveTick) continue;
    if (p.attack.pilot)
      resolvePilotPunch(state, p, events); // the combat pilot's punch (decision CP2)
    else resolveAttack(state, p, events);
  }
}

function resolveAttack(state: GameState, p: Player, events: SimEvent[]): void {
  const pending = p.attack!;
  p.attack = null;
  const spec = state.config.skills.attacks[pending.skill];
  const found = p.alive && isActing(state, p) ? pickTarget(state, p, pending, spec) : null;
  if (!found) return whiff(state, p, spec, pending.skill, events);
  const { target, dir } = found;

  // a campaign enemy's punch on a player with campaign health: the harm is campaign damage (enemyActions.ts)
  if (p.enemyKind !== undefined && target.vitals !== undefined) {
    p.facing = dir;
    enemyMeleeHit(state, p, target, dir, events);
    recover(state, p, pending.skill, spec.hitRecoveryTicks);
    p.meleeLock[target.id] = state.tick + spec.targetLockoutTicks;
    enemyAfterPunch(state, p, events); // the punishable window (decision EF2)
    recordHit(state, target, p.id);
    events.push({ type: 'skillUsed', playerId: p.id, skill: pending.skill, targetId: target.id });
    events.push({
      type: 'attackResolved',
      playerId: p.id,
      skill: pending.skill,
      targetId: target.id,
      hit: true,
    });
    return;
  }

  // the campaign tactics layer: the human's landed hit on an enemy is the one tactics hit, whatever the fighter (SA8)
  if (tacticsCombat(state.config) && humanOnEnemy(p, target))
    return tacticsHit(state, p, target, pending.skill, spec, dir, events);

  // displacement: a rival who cannot be moved at all makes a push-only attack a whiff (a blocked Shove / Kick)
  const pushOnly = spec.dazeTicks === 0 && spec.slowTicks === 0;
  let landing: { x: number; y: number; tiles: number } | null = null;
  if (spec.displacementTiles > 0) {
    landing = pushLanding(state, target, DIR_VEC[dir], spec.displacementTiles);
    if (!landing && pushOnly) return whiff(state, p, spec, pending.skill, events);
  }

  p.facing = dir;
  // a counter: the victim is planted or reeling (rooted by their own Kick / Bottle Strike wind-up, a miss or a Headbutt recoil)
  const countering = spec.counterDazeTicks > 0 && target.rootedUntil > state.tick;
  const daze = spec.dazeTicks + (countering ? spec.counterDazeTicks : 0);
  // an attack that is ONLY a daze never reaches an immune rival (pickTarget); a daze that rides on a bump is skipped
  const dazes =
    daze > 0 &&
    (state.tick >= target.dazeImmuneUntil || spec.displacementTiles === 0) &&
    !(humanOnEnemy(p, target) && state.tick < target.dazeImmuneUntil) && // EF3: the segment lands, no new daze
    !(humanOnEnemy(p, target) && ENEMY_KINDS[target.enemyKind!].steadfast); // EF4: a heavy is never dazed by it
  let landed: CampaignHitResult | null = null; // set only for a campaign victim
  if (target.vitals) {
    landed = campaignMelee(
      state,
      p,
      target,
      pending.skill,
      { dir, dazeTicks: dazes ? daze : 0, landing },
      events,
    );
    if (dazes && landed !== 'invulnerable' && landed !== 'blockedArmour' && landed !== 'blockedOkada')
      target.dazeImmuneUntil = Math.max(target.dazeImmuneUntil, target.dazedUntil + spec.dazeImmunityTicks);
  } else {
    if (landing) {
      const fromX = target.x;
      const fromY = target.y;
      const carry = state.config.movement.pushStepTicks * landing.tiles;
      beginStep(target, landing.x, landing.y, carry);
      guardControl(state, target, state.tick + carry);
      events.push({ type: 'playerPushed', playerId: target.id, byId: p.id, fromX, fromY });
    }
    if (dazes) {
      target.dazedUntil = Math.max(target.dazedUntil, state.tick + daze);
      target.dazeImmuneUntil = Math.max(target.dazeImmuneUntil, target.dazedUntil + spec.dazeImmunityTicks);
      guardControl(state, target, target.dazedUntil);
      target.entryUntil = null; // a dazed player drops out of vehicle-entry mode
      events.push({ type: 'playerDazed', playerId: target.id, byId: p.id });
    }
  }
  const reached =
    landed === null || (landed !== 'invulnerable' && landed !== 'blockedArmour' && landed !== 'blockedOkada');
  if (reached && target.alive && spec.slowTicks > 0 && state.tick >= target.slowImmuneUntil) {
    const until = Math.max(target.slow?.until ?? 0, state.tick + spec.slowTicks);
    target.slow = { until, extraStepTicks: spec.slowExtraStepTicks };
    target.slowImmuneUntil = until + spec.slowImmunityTicks;
  }
  // Tactical Trap pilot (TT5): a punch of the human that reached an enemy slows it (inert without `config.tacticalTrap`)
  if (reached && state.config.tacticalTrap && humanOnEnemy(p, target)) trapSlowOnHit(state, target);
  const steadfast = humanOnEnemy(p, target) && ENEMY_KINDS[target.enemyKind!].steadfast; // EF4
  if (reached && spec.interrupts && target.attack && !steadfast) {
    target.attack = null; // a hit cuts the victim's wind-up short
    events.push({ type: 'attackInterrupted', playerId: target.id, byId: p.id });
  }
  recover(state, p, pending.skill, spec.hitRecoveryTicks);
  if (state.config.combatLab) {
    const st = labStats(state, p.id);
    if (st) st.hits++;
  }
  p.meleeLock[target.id] =
    state.tick +
    (humanOnEnemy(p, target)
      ? Math.min(spec.targetLockoutTicks, campaignConfig(state.config).vsEnemy.targetLockoutTicks)
      : spec.targetLockoutTicks);
  enemyAfterPunch(state, p, events);
  if (spec.hitRootTicks > 0) p.rootedUntil = Math.max(p.rootedUntil, state.tick + spec.hitRootTicks); // recoil
  if (!target.vitals) recordHit(state, target, p.id); // a campaign victim was recorded by campaignMelee, before the hit
  events.push({ type: 'skillUsed', playerId: p.id, skill: pending.skill, targetId: target.id });
  events.push({
    type: 'attackResolved',
    playerId: p.id,
    skill: pending.skill,
    targetId: target.id,
    hit: true,
  });
}

/**
 * THE CAMPAIGN TACTICS HIT (decision SA8, docs/CAMPAIGN_SECTOR_AI.md): the human's landed close attack on a campaign
 * enemy, the same for every fighter. It takes `punch.damage` segments (never below an armoured kind's floor: only a
 * blast finishes those), staggers an ordinary enemy (its wind-up or throw cue is cut short) unless it is still immune
 * from its last stagger, knocks it `knockbackTiles` straight back when the tile is free (into a generator's reach, never
 * onto a wall, a body or a generator) and slows it once (`slowShare` for `slowTicks`, never stacked or refreshed, then
 * resisted). A steadfast enemy (the heavy, the boss) is neither staggered nor moved. The human's recovery is capped
 * (`maxHitRecoveryTicks`) and the same enemy can be hit again only after `lockoutTicks`.
 */
function tacticsHit(
  state: GameState,
  p: Player,
  target: Player,
  kind: AttackKind,
  spec: AttackSpec,
  dir: Dir,
  events: SimEvent[],
): void {
  const t = state.config.campaignTactics!;
  const enemyKind = target.enemyKind!;
  const steadfast = ENEMY_KINDS[enemyKind].steadfast;
  p.facing = dir;
  const stagger = !steadfast && state.tick >= target.dazeImmuneUntil && t.punch.staggerTicks > 0;
  const knock =
    !steadfast &&
    t.punch.knockbackTiles > 0 &&
    pushLanding(state, target, DIR_VEC[dir], t.punch.knockbackTiles);
  recordHit(state, target, p.id); // before the hit: a defeating blow still credits correctly
  const landed = applyCampaignHit(
    state,
    {
      victimId: target.id,
      byId: p.id,
      source: 'player',
      damage: tacticsPunchDamage(state, target),
      dazeTicks: stagger ? t.punch.staggerTicks : 0,
      knockback: knock ? { dir, tiles: knock.tiles } : null,
    },
    events,
  );
  const reached = landed !== 'invulnerable' && landed !== 'blockedArmour' && landed !== 'blockedOkada';
  if (reached && target.alive) {
    if (stagger) {
      target.dazeImmuneUntil = Math.max(
        target.dazeImmuneUntil,
        target.dazedUntil + t.punch.staggerImmunityTicks,
      );
      if (target.attack) {
        target.attack = null; // the stagger cuts the wind-up short
        events.push({ type: 'attackInterrupted', playerId: target.id, byId: p.id });
      }
      pushEnemyCue(state, events, {
        playerId: target.id,
        cue: 'stagger',
        untilTick: target.dazedUntil,
        x: target.x,
        y: target.y,
        dir,
        byId: p.id,
      });
    }
    const slowing = target.slow !== null && state.tick < target.slow.until;
    if (!slowing && state.tick >= target.slowImmuneUntil && t.punch.slowTicks > 0) {
      const until = state.tick + t.punch.slowTicks;
      target.slow = {
        until,
        extraStepTicks: slowExtraStepTicks(playerStepTicks(state, target), t.punch.slowShare),
      };
      target.slowImmuneUntil = until + t.punch.slowResistTicks;
    }
  }
  recover(state, p, kind, Math.min(spec.hitRecoveryTicks, t.punch.maxHitRecoveryTicks));
  p.meleeLock[target.id] = state.tick + t.punch.lockoutTicks;
  if (spec.hitRootTicks > 0) p.rootedUntil = Math.max(p.rootedUntil, state.tick + spec.hitRootTicks); // recoil
  events.push({ type: 'skillUsed', playerId: p.id, skill: kind, targetId: target.id });
  events.push({ type: 'attackResolved', playerId: p.id, skill: kind, targetId: target.id, hit: true });
}

/** Segments a tactics hit takes from `target`: `punch.damage`, never below an armoured kind's floor (decision SA8). */
export function tacticsPunchDamage(state: Pick<GameState, 'config'>, target: Readonly<Player>): number {
  const t = tacticsCombat(state.config);
  if (!t || !target.vitals || !target.enemyKind) return 0;
  return Math.max(0, Math.min(t.punch.damage, target.vitals.hp - tacticsPunchFloor(state, target)));
}

/** The health a punch can never take an enemy below under the tactics layer: 0 (ordinary) or its armoured floor. */
export function tacticsPunchFloor(state: Pick<GameState, 'config'>, p: Readonly<Player>): number {
  const t = tacticsCombat(state.config);
  if (!t || !p.enemyKind || !t.armoured[p.enemyKind]) return 0;
  return Math.max(1, Math.ceil((p.vitals?.maxHp ?? 1) * t.punchFloorShare[p.enemyKind]));
}

/**
 * A close attack against a campaign victim (decision CC4): the attack's segments (`config.campaign.playerDamage`; an
 * enemy never takes more than `enemyMeleeDamage` from the human), its daze and its knockback all go through the one
 * `applyCampaignHit`, so the player gets one `campaignHit` event saying what the hit did and why.
 */
function campaignMelee(
  state: GameState,
  p: Player,
  target: Player,
  kind: AttackKind,
  effects: { dir: Dir; dazeTicks: number; landing: { tiles: number } | null },
  events: SimEvent[],
): CampaignHitResult {
  const cfg = campaignConfig(state.config);
  const table = cfg.playerDamage[kind];
  let damage = p.enemyKind && !target.enemyKind ? Math.min(table, cfg.enemyMeleeDamage) : table;
  // Tactical Trap pilot (TT6): the human's punch leaves an enemy its last segment(s); only a blast finishes it
  if (state.config.tacticalTrap && humanOnEnemy(p, target)) damage = trapPunchDamage(state, target, damage);
  recordHit(state, target, p.id); // before the hit: a defeating blow still credits (and assists) correctly
  return applyCampaignHit(
    state,
    {
      victimId: target.id,
      byId: p.id,
      source: p.enemyKind ? 'punch' : 'player',
      damage,
      dazeTicks: effects.dazeTicks,
      knockback: effects.landing ? { dir: effects.dir, tiles: effects.landing.tiles } : null,
    },
    events,
  );
}

/**
 * Team-combat experiment: a control effect that ends at `endTick` moves the victim's control-free window (see
 * `config.skills.controlGuard`) to start there. Inert (nothing is written) in every match without the guard.
 */
function guardControl(state: GameState, victim: Player, endTick: number): void {
  const guard = state.config.skills.controlGuard;
  if (!guard) return;
  const from = Math.max(victim.controlGuardFrom ?? 0, endTick);
  victim.controlGuardFrom = from;
  victim.controlGuardUntil = from + guard.freeTicks;
}

/** The attacker's recovery in ticks after the experiment's `recoveryScale` (identity at 1, so the deployed game is unchanged). */
export function scaledRecovery(config: Pick<GameState['config'], 'skills'>, ticks: number): number {
  const k = config.skills.recoveryScale;
  return k === 1 || ticks <= 0 ? ticks : Math.max(1, Math.round(ticks * k));
}

function recover(state: GameState, p: Player, kind: AttackKind, rawTicks: number): void {
  const ticks = scaledRecovery(state.config, rawTicks);
  p.skillReadyTick = Math.max(p.skillReadyTick, state.tick + ticks);
  p.attackRecovery[kind] = Math.max(p.attackRecovery[kind] ?? 0, state.tick + ticks);
  p.lastAttack = { kind, endTick: state.tick };
}

function whiff(state: GameState, p: Player, spec: AttackSpec, skill: AttackKind, events: SimEvent[]): void {
  recover(state, p, skill, spec.whiffRecoveryTicks);
  if (state.config.combatLab) {
    const st = labStats(state, p.id);
    if (st) st.whiffs++;
  }
  if (spec.whiffRootTicks > 0) p.rootedUntil = Math.max(p.rootedUntil, state.tick + spec.whiffRootTicks); // a committed miss
  enemyAfterPunch(state, p, events, true);
  events.push({ type: 'attackResolved', playerId: p.id, skill, targetId: null, hit: false });
}

/**
 * The direction from the attacker to `o` if `o` is in reach: on an adjacent tile, or (reach 2) two tiles away along
 * `lineDir` with open ground between. With step grace a rival who started stepping away and has not yet visually
 * crossed `maxShare` of the step still counts as standing on the tile they left (decision FC1).
 */
function reachDir(
  state: GameState,
  p: Readonly<Player>,
  o: Readonly<Player>,
  reach: number,
  lineDir: Dir,
): Dir | null {
  const spots: { x: number; y: number }[] = [{ x: o.x, y: o.y }];
  const g = state.config.skills.stepGrace;
  if (g.enabled && o.stepRemaining > 0 && o.stepTotal > 0 && o.stepRemaining / o.stepTotal > 1 - g.maxShare)
    spots.push({ x: o.stepFromX, y: o.stepFromY });
  // combat pilot (decision CP9): an enemy's punch also reaches a rival on the enemy's own tile; under the campaign
  // tactics layer the same holds both ways between the human and an enemy (enemies keep off his tile, he may not)
  const sameTile =
    (state.config.combatPilot !== undefined && p.enemyKind !== undefined) ||
    (tacticsCombat(state.config) !== undefined &&
      (p.enemyKind !== undefined) !== (o.enemyKind !== undefined));
  // combat test lab: the level's reach shape around the attack's direction (never through walls)
  const lab = state.config.combatLab !== undefined && p.enemyKind === undefined;
  for (const s of spots) {
    if (sameTile && s.x === p.x && s.y === p.y) return p.facing;
    if (lab && labReachesSpot(state, p, lineDir, s.x, s.y)) {
      const adj = DIRS.find((d) => p.x + DIR_VEC[d].dx === s.x && p.y + DIR_VEC[d].dy === s.y);
      return adj ?? lineDir;
    }
    for (const d of DIRS) if (p.x + DIR_VEC[d].dx === s.x && p.y + DIR_VEC[d].dy === s.y) return d;
    if (reach >= 2) {
      const v = DIR_VEC[lineDir];
      if (
        s.x === p.x + v.dx * 2 &&
        s.y === p.y + v.dy * 2 &&
        tileAt(state, p.x + v.dx, p.y + v.dy) === Tile.Empty
      )
        return lineDir;
    }
  }
  return null;
}

/**
 * Decision AM4: the rival on the committed tile (the attacker's tile plus the wind-up's direction), or one still under
 * half-way out of it (the step grace), the aimed one first. Nothing else: a rival who stepped to any other tile, a
 * neighbour on another side or one further along the line is missed. The attacker is planted for its wind-up.
 */
function committedTarget(
  state: GameState,
  p: Player,
  pending: NonNullable<Player['attack']>,
  ok: (o: Player) => boolean,
): { target: Player; dir: Dir } | null {
  const v = DIR_VEC[pending.dir];
  const x = p.x + v.dx;
  const y = p.y + v.dy;
  const g = state.config.skills.stepGrace;
  const on = (o: Player): boolean =>
    (o.x === x && o.y === y) ||
    (g.enabled &&
      o.stepRemaining > 0 &&
      o.stepTotal > 0 &&
      o.stepRemaining / o.stepTotal > 1 - g.maxShare &&
      o.stepFromX === x &&
      o.stepFromY === y);
  const first = state.players[pending.targetId];
  if (first && ok(first) && on(first)) return { target: first, dir: pending.dir };
  const other = state.players.find((o) => o !== first && ok(o) && on(o));
  return other ? { target: other, dir: pending.dir } : null;
}

/** The victim when the startup ends: the one aimed at if still in reach and hittable, else any other that is. */
function pickTarget(
  state: GameState,
  p: Player,
  pending: NonNullable<Player['attack']>,
  spec: AttackSpec,
): { target: Player; dir: Dir } | null {
  const ok = (o: Player): boolean =>
    o.alive && o.id !== p.id && !teammates(p, o) && attackable(state, state.tick, p, o, pending.skill);
  // decision AM4 (Classic raids): an enemy's punch lands only on the tile its wind-up telegraphed
  if (p.enemyKind !== undefined && state.config.enemyAttacks.committedMelee)
    return committedTarget(state, p, pending, ok);
  const first = state.players[pending.targetId];
  if (first && ok(first)) {
    const dir = reachDir(state, p, first, spec.reach, pending.dir);
    if (dir) return { target: first, dir };
  }
  // another rival on an adjacent tile (faced tile first, as at the press), then any in reach or still on a tile they left
  const adj = meleeTarget(state, p, (o) => o !== first && ok(o));
  if (adj) return adj;
  for (const o of state.players) {
    if (o === first || !ok(o)) continue;
    const dir = reachDir(state, p, o, spec.reach, pending.dir);
    if (dir) return { target: o, dir };
  }
  return null;
}

export { recordHit };
