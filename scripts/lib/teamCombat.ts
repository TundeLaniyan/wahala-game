/**
 * Cooperative generator-combat harness for the team-combat experiment (docs/TEAM_COMBAT_EXPERIMENT.md). Plays scripted
 * traps through the REAL simulation (no rendering, no bots): one fighter lays a generator beside a rival, teammates throw
 * support attacks, the rival runs for the nearest safe tile. Shared by `scripts/team-combat-lab.ts` (the report) and
 * `tests/team-combat.test.ts` (the guards).
 *
 * Everything is a function of the spec: the same spec always plays the same way.
 */
import { createBot } from '../../src/ai';
import { DIR_VEC, createGame, observe, previewBlast, tick } from '../../src/sim';
import type { AttackKind, CombatProfile, Dir, GameState, Intents, TeamFormat } from '../../src/sim';
import { Tile } from '../../src/sim/types';

export const HZ = 60;
const DIRS: Dir[] = ['up', 'right', 'down', 'left'];

export interface TrapSpec {
  profile: CombatProfile;
  /** The attack every supporter throws (their fighter's own: Punch = push, Shove, Daze Punch); 'mixed' = the seats cycle push, daze, shove. */
  attack: AttackKind | 'mixed';
  /** Teammates who throw support attacks (the generator's owner never does). 0 = the generator alone. */
  supporters: number;
  /** 'once' = each supporter presses B once at `offset`; 'repeat' = presses B every tick from `offset` (the resolver ignores a press that cannot start). */
  presses: 'once' | 'repeat';
  /** Ticks after the generator is laid at which the supporters begin pressing. */
  offset: number;
  /**
   * 'ambush': the owner stands on the rival's left, the first two supporters already beside it (right, above), any further
   * supporter two tiles off and walking in (so a third can box the rival in, which `boxedIn` counts). 'chase': every
   * supporter starts 4 tiles away and walks in while the rival runs.
   */
  geometry: 'ambush' | 'chase';
  /** Ticks before the rival reacts (a human needs about 15-25). The rival then walks the shortest way out of the blast. */
  reaction: number;
  /** Optional extra layer (the report's "recommended alternative"): scale of every attack's per-target lockout. */
  lockoutScale?: number;
}

export interface TrapResult {
  killed: boolean;
  killTick: number | null;
  /** Support attacks that connected, in order, with the tick each landed. */
  hits: { tick: number; by: number }[];
  /** Ticks the rival could not act or walk (dazed, pushed, rooted) before the flame, out of the fuse. */
  controlTicks: number;
  /** The longest unbroken run of such ticks. */
  longestControlRun: number;
  /** Support attacks that were pressed, but the press could not start (spent on nothing). */
  idlePresses: number;
  /** True when the supporters never needed to hit twice: one hit decided it. */
  decidedByFirstHit: boolean;
  /** True when, in the last 1.5 s of the fuse, every tile beside the rival was blocked (concrete, a generator or a body): no way out. */
  boxedIn: boolean;
}

const idx = (s: GameState, x: number, y: number): number => y * s.width + x;

/** A square board of open floor on the middle of Ojuelegba: no crates, no hazards, nothing to hide behind. */
function openField(
  profile: CombatProfile,
  attack: AttackKind | 'mixed',
  supporters: number,
  lockoutScale?: number,
): GameState {
  const count = 2 + supporters;
  const s = createGame({
    seed: 11,
    arenaId: 'rumbleOjuelegba',
    players: Array.from({ length: count }, (_, i) => ({
      name: `P${i}`,
      characterId: 'streetBaller' as const,
      isBot: false,
      // the victim (the last seat) throws nothing; the supporters and the owner throw the tested attack
      attacks: {
        primary: attack === 'mixed' ? (['push', 'daze', 'shove'] as const)[i % 3]! : attack,
        secondary: null,
      },
    })),
    settings: {
      game: 'team',
      teamFormat: 'rumble',
      combatProfile: profile,
      stageHazards: false,
      friendlyFire: false,
    },
  });
  const cx = Math.floor(s.width / 2);
  const cy = Math.floor(s.height / 2);
  for (let y = cy - 8; y <= cy + 8; y++)
    for (let x = cx - 10; x <= cx + 10; x++) s.tiles[idx(s, x, y)] = Tile.Empty;
  s.hidden = {};
  s.match.phase = 'playing';
  s.match.countdownRemaining = 0;
  if (lockoutScale !== undefined && lockoutScale !== 1)
    for (const k of Object.keys(s.config.skills.attacks) as AttackKind[])
      s.config.skills.attacks[k].targetLockoutTicks = Math.round(
        s.config.skills.attacks[k].targetLockoutTicks * lockoutScale,
      );
  return s;
}

function place(s: GameState, id: number, x: number, y: number, facing: Dir): void {
  const p = s.players[id]!;
  p.x = p.stepFromX = x;
  p.y = p.stepFromY = y;
  p.stepRemaining = 0;
  p.facing = facing;
}

/** Tiles of the open field a walker may use (floor, no generator). */
const walkable = (s: GameState, x: number, y: number): boolean =>
  s.tiles[idx(s, x, y)] === Tile.Empty && !s.generators.some((g) => g.x === x && g.y === y);

/** First step of the shortest walk from the player's tile to a tile outside `danger`, or null (already safe / no way). */
function stepOut(s: GameState, id: number, danger: Set<number>): Dir | null {
  const me = s.players[id]!;
  if (!danger.has(idx(s, me.x, me.y))) return null;
  const prev = new Map<number, number>([[idx(s, me.x, me.y), -1]]);
  const queue = [idx(s, me.x, me.y)];
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    const x = i % s.width;
    const y = Math.floor(i / s.width);
    if (!danger.has(i)) {
      // walk back to the first step
      let at = i;
      while (prev.get(at) !== idx(s, me.x, me.y)) at = prev.get(at)!;
      const ax = at % s.width;
      const ay = Math.floor(at / s.width);
      return DIRS.find((d) => me.x + DIR_VEC[d].dx === ax && me.y + DIR_VEC[d].dy === ay) ?? null;
    }
    for (const d of DIRS) {
      const nx = x + DIR_VEC[d].dx;
      const ny = y + DIR_VEC[d].dy;
      if (nx < 0 || ny < 0 || nx >= s.width || ny >= s.height || !walkable(s, nx, ny)) continue;
      const j = idx(s, nx, ny);
      if (prev.has(j) || s.players.some((o) => o.alive && o.id !== id && o.x === nx && o.y === ny)) continue;
      prev.set(j, i);
      queue.push(j);
    }
  }
  return null;
}

/** The victim is 'under control' while it cannot act or is being carried by a push / slide. */
const controlled = (s: GameState, id: number, pushedUntil: number): boolean => {
  const p = s.players[id]!;
  return s.tick < p.dazedUntil || s.tick < p.rootedUntil || s.tick < pushedUntil || p.slide !== null;
};

export function runTrap(spec: TrapSpec): TrapResult {
  const s = openField(spec.profile, spec.attack, spec.supporters, spec.lockoutScale);
  const cx = Math.floor(s.width / 2);
  const cy = Math.floor(s.height / 2);
  const owner = 0;
  const victim = 1 + spec.supporters;
  const supportersIds = Array.from({ length: spec.supporters }, (_, i) => 1 + i);
  for (let id = 0; id < s.players.length; id++) {
    const p = s.players[id]!;
    p.team = id === victim ? 1 : 0;
    p.armour = id === victim ? 0 : 99; // the trap is judged on the rival only
    p.protectedUntil = 0;
  }
  place(s, victim, cx, cy, 'left');
  place(s, owner, cx - 1, cy, 'right');
  const ring: [number, number, Dir][] =
    spec.geometry === 'ambush'
      ? [
          [cx + 1, cy, 'left'],
          [cx, cy - 1, 'down'],
          [cx + 2, cy + 1, 'up'],
        ]
      : [
          [cx + 4, cy, 'left'],
          [cx, cy - 4, 'down'],
          [cx + 4, cy + 4, 'up'],
        ];
  supportersIds.forEach((id, i) => {
    const [x, y, f] = ring[i]!;
    place(s, id, x, y, f);
  });
  const out: TrapResult = {
    killed: false,
    killTick: null,
    hits: [],
    controlTicks: 0,
    longestControlRun: 0,
    idlePresses: 0,
    decidedByFirstHit: false,
    boxedIn: false,
  };
  let run = 0;
  let pushedUntil = 0;
  const startTick = s.tick;
  const horizon = startTick + 4 * HZ;
  let laidAt = -1;
  while (s.tick < horizon && s.match.phase === 'playing') {
    const t = laidAt < 0 ? 0 : s.tick - laidAt;
    const intents: Intents = {};
    for (const id of s.players.keys()) intents[id] = {};
    if (laidAt < 0) {
      intents[owner] = { place: true };
    } else {
      // the owner walks off the blast (it is not under test)
      const danger = new Set<number>();
      for (const g of s.generators) for (const i of previewBlast(s, g)) danger.add(i);
      const od = stepOut(s, owner, danger);
      if (od) intents[owner] = { move: od };
      // supporters: close in (chase) and press B
      for (const id of supportersIds) {
        const me = s.players[id]!;
        const v = s.players[victim]!;
        const intent: Intents[number] = {};
        if (Math.abs(me.x - v.x) + Math.abs(me.y - v.y) > 1) {
          // not beside the rival yet: walk toward it (a supporter who is beside it stands and presses B)
          const dx = v.x - me.x;
          const dy = v.y - me.y;
          const free = (d: Dir): boolean =>
            walkable(s, me.x + DIR_VEC[d].dx, me.y + DIR_VEC[d].dy) &&
            !s.players.some(
              (o) => o.alive && o.id !== id && o.x === me.x + DIR_VEC[d].dx && o.y === me.y + DIR_VEC[d].dy,
            );
          const pref: Dir[] =
            Math.abs(dx) >= Math.abs(dy)
              ? [dx > 0 ? 'right' : 'left', dy > 0 ? 'down' : 'up']
              : [dy > 0 ? 'down' : 'up', dx > 0 ? 'right' : 'left'];
          intent.move = pref.find(free) ?? null;
        }
        if (t >= spec.offset && (spec.presses === 'repeat' || t === spec.offset)) intent.special = true;
        intents[id] = intent;
      }
      // the rival reacts after `reaction` ticks and walks out the shortest way when it can act
      if (t >= spec.reaction) {
        const danger = new Set<number>();
        for (const g of s.generators) for (const i of previewBlast(s, g)) danger.add(i);
        const v = s.players[victim]!;
        if (s.tick >= v.dazedUntil && s.tick >= v.rootedUntil) {
          const d = stepOut(s, victim, danger);
          if (d) intents[victim] = { move: d };
        }
      }
    }
    const before = s.players.map((p) => p.attack !== null);
    const events = tick(s, intents);
    if (laidAt < 0 && s.generators.length > 0) laidAt = s.tick;
    for (const e of events) {
      if (e.type === 'attackResolved' && e.hit && e.targetId === victim)
        out.hits.push({ tick: s.tick - (laidAt < 0 ? s.tick : laidAt), by: e.playerId });
      if (e.type === 'playerPushed' && e.playerId === victim)
        pushedUntil = s.tick + s.players[victim]!.stepRemaining;
      if (e.type === 'playerEliminated' && e.playerId === victim) {
        out.killed = true;
        out.killTick = s.tick - laidAt;
      }
    }
    for (const id of supportersIds) {
      const intent = intents[id];
      if (
        intent?.special &&
        !before[id] &&
        s.players[id]!.attack === null &&
        !events.some((e) => e.type === 'attackStarted' && e.playerId === id)
      )
        out.idlePresses++;
    }
    if (laidAt >= 0 && s.players[victim]!.alive) {
      if (controlled(s, victim, pushedUntil)) {
        out.controlTicks++;
        run++;
        out.longestControlRun = Math.max(out.longestControlRun, run);
      } else run = 0;
    }
    if (laidAt >= 0 && s.tick - laidAt >= 120 && s.players[victim]!.alive) {
      const v = s.players[victim]!;
      const blocked = DIRS.every((d) => {
        const nx = v.x + DIR_VEC[d].dx;
        const ny = v.y + DIR_VEC[d].dy;
        return (
          !walkable(s, nx, ny) ||
          s.players.some((o) => o.alive && o.id !== victim && o.x === nx && o.y === ny)
        );
      });
      if (blocked) out.boxedIn = true;
    }
    if (out.killed) break;
  }
  out.decidedByFirstHit = out.killed && out.hits.length <= 1;
  return out;
}

export interface Sweep {
  /** Share of `offsets` at which the rival died (a rival who reacts after `reaction` ticks and runs the shortest way). */
  killRate: number;
  /** Whether any offset kills (the trap exists at all). */
  anyKill: boolean;
  meanHits: number;
  meanControlTicks: number;
  longestControlRun: number;
  /** Share of the kills that needed more than one connected hit. */
  killsNeedingRepeat: number;
  /** Share of the kills where the rival was boxed in by bodies (obstruction) at the end. */
  killsBoxedIn: number;
}

/** One configuration over every starting offset 0..180 ticks in steps of 6 (the whole 3 s fuse). */
export function sweep(base: Omit<TrapSpec, 'offset'>): Sweep {
  const offsets = Array.from({ length: 31 }, (_, i) => i * 6);
  const results = offsets.map((offset) => runTrap({ ...base, offset }));
  const kills = results.filter((r) => r.killed);
  return {
    killRate: kills.length / results.length,
    anyKill: kills.length > 0,
    meanHits: results.reduce((n, r) => n + r.hits.length, 0) / results.length,
    meanControlTicks: results.reduce((n, r) => n + r.controlTicks, 0) / results.length,
    longestControlRun: Math.max(...results.map((r) => r.longestControlRun)),
    killsNeedingRepeat:
      kills.length === 0 ? 0 : kills.filter((r) => !r.decidedByFirstHit).length / kills.length,
    killsBoxedIn: kills.length === 0 ? 0 : kills.filter((r) => r.boxedIn).length / kills.length,
  };
}

// ---------------------------------------------------------------- the second attack: which timer allows it?

export interface SecondAttack {
  attack: AttackKind;
  profile: CombatProfile;
  /** Ticks from the first attack's START to the same attacker's next start at the SAME rival (null: the rival is pushed out of reach and no press can start). */
  sameRival: number | null;
  /** ... at a DIFFERENT rival standing on the attacker's other side. */
  otherRival: number | null;
  /** The timer that decided `sameRival`: the largest of the three. */
  binding: 'recovery' | 'targetLockout' | 'dazeImmunity';
  recoveryTicks: number;
  lockoutTicks: number;
  /** Ticks from the hit until a pure daze can land again (daze + its immunity); 0 for an attack that does not daze. */
  dazeCycleTicks: number;
  startupTicks: number;
  /** Ticks from the START of a missed attack to the next start (startup + whiff recovery, measured). */
  afterWhiff: number | null;
}

function pressUntil(s: GameState, ticks: number, each?: (e: ReturnType<typeof tick>) => void): number[] {
  const starts: number[] = [];
  for (let i = 0; i < ticks; i++) {
    const ev = tick(s, { 0: { special: true } });
    each?.(ev);
    for (const e of ev) if (e.type === 'attackStarted' && e.playerId === 0) starts.push(s.tick);
  }
  return starts;
}

/** Real measurements through the simulation: the attacker presses B every tick, the rivals never move. */
export function secondAttack(attack: AttackKind, profile: CombatProfile): SecondAttack {
  const field = (rivals: number): GameState => {
    const s = openField(profile, attack, 2);
    const cx = Math.floor(s.width / 2);
    const cy = Math.floor(s.height / 2);
    for (const p of s.players) {
      p.armour = 99;
      p.team = p.id === 0 ? 0 : 1;
    }
    place(s, 0, cx, cy, 'right');
    place(s, 1, cx + 1, cy, 'left');
    if (rivals >= 2) place(s, 2, cx - 1, cy, 'right');
    else s.players[2]!.alive = false;
    s.players[3]!.alive = false;
    return s;
  };
  const one = pressUntil(field(1), 6 * HZ);
  const two = pressUntil(field(2), 6 * HZ);
  // a miss: the rival is taken away right after the press and put back when the swing is over
  const miss = field(1);
  const cx = miss.players[1]!.x;
  const cy = miss.players[1]!.y;
  let away = false;
  const whiffStarts: number[] = [];
  for (let i = 0; i < 6 * HZ; i++) {
    const ev = tick(miss, { 0: { special: true } });
    for (const e of ev) {
      if (e.type === 'attackStarted' && e.playerId === 0) {
        whiffStarts.push(miss.tick);
        if (whiffStarts.length === 1) {
          away = true;
          place(miss, 1, cx + 6, cy, 'left');
        }
      }
      if (e.type === 'attackResolved' && e.playerId === 0 && away) {
        away = false;
        place(miss, 1, cx, cy, 'left');
      }
    }
  }
  const spec = openField(profile, attack, 2).config.skills.attacks[attack];
  const scale = openField(profile, attack, 2).config.skills.recoveryScale;
  const recovery = Math.max(1, Math.round(spec.hitRecoveryTicks * scale));
  const cycle =
    spec.dazeTicks > 0 && spec.displacementTiles === 0 ? spec.dazeTicks + spec.dazeImmunityTicks : 0;
  const lock = spec.targetLockoutTicks;
  const binding: SecondAttack['binding'] =
    lock >= recovery && lock >= cycle ? 'targetLockout' : cycle >= recovery ? 'dazeImmunity' : 'recovery';
  return {
    attack,
    profile,
    sameRival: one.length > 1 ? one[1]! - one[0]! : null,
    otherRival: two.length > 1 ? two[1]! - two[0]! : null,
    binding,
    recoveryTicks: recovery,
    lockoutTicks: lock,
    dazeCycleTicks: cycle,
    startupTicks: spec.startupTicks,
    afterWhiff: whiffStarts.length > 1 ? whiffStarts[1]! - whiffStarts[0]! : null,
  };
}

// ---------------------------------------------------------------- the scrum: one attacker, several rivals at once

export interface Scrum {
  enemies: number;
  /** Connected hits in `seconds`. */
  hits: number;
  /** Share of the time the busiest rival could not act (dazed, rooted or being pushed). */
  worstRivalControlShare: number;
  /** Longest unbroken stretch of control on any one rival, in ticks. */
  longestRun: number;
}

/** One attacker presses B every tick against `enemies` rivals standing on its sides (1-3), for `seconds`. */
export function scrum(attack: AttackKind, profile: CombatProfile, enemies: 1 | 2 | 3, seconds = 12): Scrum {
  const s = openField(profile, attack, 3);
  const cx = Math.floor(s.width / 2);
  const cy = Math.floor(s.height / 2);
  for (const p of s.players) {
    p.armour = 99;
    p.team = p.id === 0 ? 0 : 1;
    p.protectedUntil = 0;
  }
  place(s, 0, cx, cy, 'right');
  const spots: [number, number, Dir][] = [
    [cx + 1, cy, 'left'],
    [cx - 1, cy, 'right'],
    [cx, cy - 1, 'down'],
  ];
  for (let i = 1; i <= 3; i++) {
    if (i <= enemies) place(s, i, spots[i - 1]![0], spots[i - 1]![1], spots[i - 1]![2]);
    else s.players[i]!.alive = false;
  }
  const pushedUntil = [0, 0, 0, 0];
  const run = [0, 0, 0, 0];
  const worst = [0, 0, 0, 0];
  const total = [0, 0, 0, 0];
  let hits = 0;
  for (let i = 0; i < seconds * HZ; i++) {
    for (const e of tick(s, { 0: { special: true } })) {
      if (e.type === 'attackResolved' && e.playerId === 0 && e.hit) hits++;
      if (e.type === 'playerPushed') pushedUntil[e.playerId] = s.tick + s.players[e.playerId]!.stepRemaining;
    }
    // the rivals stand where they are put back: a pushed rival is returned beside the attacker once its push is over
    for (let id = 1; id <= enemies; id++) {
      const p = s.players[id]!;
      const c = controlled(s, id, pushedUntil[id]!);
      if (c) {
        total[id]!++;
        run[id]!++;
        worst[id] = Math.max(worst[id]!, run[id]!);
      } else {
        run[id] = 0;
        if (p.x !== spots[id - 1]![0] || p.y !== spots[id - 1]![1])
          if (p.stepRemaining === 0) place(s, id, spots[id - 1]![0], spots[id - 1]![1], spots[id - 1]![2]);
      }
    }
  }
  return {
    enemies,
    hits,
    worstRivalControlShare: Math.max(...total.slice(1, enemies + 1)) / (seconds * HZ),
    longestRun: Math.max(...worst),
  };
}

// ---------------------------------------------------------------- whole bot matches

export interface BotMatch {
  format: 'rumble' | 'squad' | 'junction';
  profile: CombatProfile;
  seed: number;
  seconds: number;
  /** Elimination counts and assists summed over the teams. */
  kills: number;
  assists: number;
  /** Eliminations that had at least one assist credited (teamwork). */
  killsPerMinute: number;
  /** Winning team, or null for a draw / no result. */
  winner: number | null;
  draw: boolean;
  /** Final team scores (points in Hold the Junction, eliminations otherwise). */
  scores: number[];
  /** Hold the Junction: share of the match the zone was held, contested and empty. */
  held: number;
  contested: number;
  empty: number;
  /** Melee: connected hits and the share of fighter-seconds spent dazed. */
  meleeHits: number;
  controlShare: number;
  /** Eliminations by a generator whose owner was a teammate of someone who dazed or pushed the victim in the 3 s before (a trap). */
  trapKills: number;
}

const CHARS = ['streetBaller', 'lekkiBoy', 'campusQueen'] as const;

/** One whole team match played by Standard bots through the real sim; stage hazards off, so only the team rules differ. */
export function botMatch(
  format: TeamFormat,
  profile: CombatProfile,
  seed: number,
  arenaId = 'rumbleOjuelegba',
): BotMatch {
  const n = format === 'junction' ? 8 : format === 'squad' ? 16 : 16;
  const s = createGame({
    seed,
    arenaId,
    players: Array.from({ length: n }, (_, i) => ({
      name: `B${i}`,
      characterId: CHARS[(i + seed) % CHARS.length]!,
      isBot: true,
      difficulty: 'standard' as const,
    })),
    settings: {
      game: 'team',
      teamFormat: format,
      combatProfile: profile,
      stageHazards: false,
      durationSec: format === 'squad' ? 180 : format === 'junction' ? 240 : 180,
    },
  });
  const bots = s.players.map((_, i) =>
    createBot({ difficulty: 'standard', seed: seed * 7919 + i * 104729 + 17, playerId: i }),
  );
  const intents: Intents = {};
  let meleeHits = 0;
  let controlTicks = 0;
  let held = 0;
  let contested = 0;
  let empty = 0;
  let playing = 0;
  const lastControl = new Map<number, { tick: number; byTeam: number }>();
  let trapKills = 0;
  const cap = s.config.match.countdownTicks + s.config.match.durationTicks + 60 * 60;
  while (s.match.phase !== 'ended' && s.tick < cap + 60 * 60 * 5) {
    for (let i = 0; i < n; i++) intents[i] = bots[i]!.decide(observe(s, i));
    const ev = tick(s, intents);
    for (const e of ev) {
      if (e.type === 'attackResolved' && e.hit) meleeHits++;
      if ((e.type === 'playerDazed' || e.type === 'playerPushed') && e.byId !== null) {
        const by = s.players[e.byId];
        if (by) lastControl.set(e.playerId, { tick: s.tick, byTeam: by.team });
      }
      const ownerId = e.type === 'playerEliminated' && 'ownerId' in e.cause ? e.cause.ownerId : null;
      if (e.type === 'playerEliminated' && ownerId !== null && ownerId !== e.playerId) {
        const lc = lastControl.get(e.playerId);
        const owner = s.players[ownerId];
        if (lc && owner && s.tick - lc.tick <= 180 && lc.byTeam === owner.team) trapKills++;
      }
    }
    if (s.match.phase === 'playing') {
      playing++;
      for (const p of s.players) if (p.alive && s.tick < p.dazedUntil) controlTicks++;
      if (s.junction) {
        if (s.junction.holder >= 0) held++;
        else if (s.junction.holder === -2) contested++;
        else empty++;
      }
    }
  }
  const teams = Math.max(...s.players.map((p) => p.team)) + 1;
  const kills = Array.from({ length: teams }, (_, t) =>
    s.players.filter((p) => p.team === t).reduce((a, p) => a + p.stats.kills, 0),
  );
  const r = s.match.result;
  return {
    format,
    profile,
    seed,
    seconds: playing / HZ,
    kills: kills.reduce((a, b) => a + b, 0),
    assists: s.players.reduce((a, p) => a + p.stats.assists, 0),
    killsPerMinute: (kills.reduce((a, b) => a + b, 0) / Math.max(1, playing / HZ)) * 60,
    winner: r?.kind === 'teamWin' ? r.team : null,
    draw: r?.kind === 'draw',
    scores: s.junction ? [...s.junction.points] : kills,
    held: playing ? held / playing : 0,
    contested: playing ? contested / playing : 0,
    empty: playing ? empty / playing : 0,
    meleeHits,
    controlShare: controlTicks / Math.max(1, playing * n),
    trapKills,
  };
}
