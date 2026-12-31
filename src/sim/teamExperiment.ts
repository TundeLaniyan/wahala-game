/**
 * TEAM-COMBAT EXPERIMENT (branch `claude/wahala-team-combat-experiment-v1`, docs/TEAM_COMBAT_EXPERIMENT.md, decisions TC1-TC8).
 *
 * Two independent, opt-in switches on top of the existing Team ruleset. Both default to the deployed game, and nothing
 * here changes Free-for-All, Last Player Standing or the 16 v 16 Team Deathmatch unless a match asks for it:
 *
 *  - COMBAT PROFILE (A / B / C): how long a fighter's OWN next attack waits after an attack resolves. Only the attacker's
 *    hit / whiff recovery is scaled (`config.skills.recoveryScale`); the startup, reach, control effects, per-target
 *    lockout and every immunity stay exactly as shipped. The server (never a client) picks it for an online match.
 *  - TEAM FORMAT: 'rumble' (the deployed 16 v 16: no plan), 'squad' (SQUAD SKIRMISH: four squads of four on the City Rumble
 *    stage) or 'junction' (HOLD THE JUNCTION: two teams of four contesting one capture zone).
 *
 * This module is pure data and pure planning (spawns, teams, the zone) from an arena's layout; the rules that run every
 * tick are `systems/junction.ts`. Nothing here draws a random number, so a plan is a function of the stage alone.
 */
import type { ArenaDef } from './arenas/types';
import { DEFAULT_CONFIG } from './config';
import type { DeepPartial, GameConfig } from './config';
import type { CombatProfile, GameState, MatchSettings, TeamFormat, TilePos } from './types';

export type { CombatProfile, TeamFormat };

// ---------------------------------------------------------------- the combat profile

/** The three attacks whose SAME-TARGET lockout the experiment tunes (the fighters' own Punch, Shove and Daze Punch). */
export type LockoutKind = 'push' | 'shove' | 'daze';
export const LOCKOUT_KINDS: readonly LockoutKind[] = ['push', 'shove', 'daze'];

export interface CombatProfileDef {
  id: CombatProfile;
  /** The letter the founder's test card uses; null for a first-round variant kept for comparison only. */
  letter: 'A' | 'B' | 'C' | null;
  name: string;
  /** Multiplier on the attacker's own recovery after a hit or a miss (1 = shipped). */
  recoveryScale: number;
  /**
   * The same attacker may not affect the same victim again for this long after a hit, per attack, in ticks (the shipped
   * `targetLockoutTicks`: Punch 180, Shove 180, Daze Punch 240). The lockout is per attacker and per victim: a teammate
   * has a lockout of their own, which is why the shared safeguard below exists.
   */
  lockoutTicks: Readonly<Record<LockoutKind, number>>;
  /** The shared per-victim control guard (`config.skills.controlGuard`, systems/skills.ts), or null for none. */
  controlGuard: { freeTicks: number } | null;
  summary: string;
}

/** What the shipped game uses (config.ts): the numbers a baseline match and a switch back to A restore. */
const SHIPPED_LOCKOUT: Readonly<Record<LockoutKind, number>> = {
  push: DEFAULT_CONFIG.skills.attacks.push.targetLockoutTicks,
  shove: DEFAULT_CONFIG.skills.attacks.shove.targetLockoutTicks,
  daze: DEFAULT_CONFIG.skills.attacks.daze.targetLockoutTicks,
};

export const COMBAT_PROFILES: Readonly<Record<CombatProfile, CombatProfileDef>> = {
  baseline: {
    id: 'baseline',
    letter: 'A',
    name: 'A: Baseline',
    recoveryScale: 1,
    lockoutTicks: SHIPPED_LOCKOUT,
    controlGuard: null,
    summary:
      'The shipped game. Punch 3.0 s, Shove 3.0 s, Daze Punch 4.0 s before you can hit the same rival again.',
  },
  lockout20: {
    id: 'lockout20',
    letter: 'B',
    name: 'B: Balanced lockout',
    recoveryScale: 1,
    lockoutTicks: { push: 120, shove: 150, daze: 180 },
    controlGuard: { freeTicks: 30 },
    summary:
      'Same rival again after: Punch 2.0 s, Shove 2.5 s, Daze Punch 3.0 s. Startup, reach, daze, recovery and immunity are unchanged.',
  },
  lockout15: {
    id: 'lockout15',
    letter: 'C',
    name: 'C: Aggressive lockout',
    recoveryScale: 1,
    lockoutTicks: { push: 90, shove: 120, daze: 150 },
    controlGuard: { freeTicks: 30 },
    summary:
      'Same rival again after: Punch 1.5 s, Shove 2.0 s, Daze Punch 2.5 s. Startup, reach, daze, recovery and immunity are unchanged.',
  },
  // the first round (docs/TEAM_COMBAT_EXPERIMENT.md): only the attacker's own recovery is shorter; kept so it can be compared
  recovery25: {
    id: 'recovery25',
    letter: null,
    name: 'Recovery -25% (round 1)',
    recoveryScale: 0.75,
    lockoutTicks: SHIPPED_LOCKOUT,
    controlGuard: null,
    summary: 'Round 1: your next attack is ready a quarter sooner. Lockouts are unchanged.',
  },
  recovery40: {
    id: 'recovery40',
    letter: null,
    name: 'Recovery -40% (round 1)',
    recoveryScale: 0.6,
    lockoutTicks: SHIPPED_LOCKOUT,
    controlGuard: null,
    summary: 'Round 1: your next attack is ready 40% sooner. Lockouts are unchanged.',
  },
};

/** The three profiles the founder's cards offer: A, B, C. */
export const COMBAT_PROFILE_IDS: readonly CombatProfile[] = ['baseline', 'lockout20', 'lockout15'];
/** Every profile the simulation accepts, the round-1 recovery variants included (a server or a link may still name them). */
export const ALL_COMBAT_PROFILE_IDS = Object.keys(COMBAT_PROFILES) as CombatProfile[];

/** The profile a letter ("a" / "B") or an id ("lockout20", "recovery25") names, or null. Used by the Test Lab and the debug handle. */
export function parseCombatProfile(text: string | null | undefined): CombatProfile | null {
  if (!text) return null;
  const t = text.trim().toLowerCase();
  for (const id of ALL_COMBAT_PROFILE_IDS) if (t === id) return id;
  for (const id of COMBAT_PROFILE_IDS) if (t === COMBAT_PROFILES[id].letter!.toLowerCase()) return id;
  return null;
}

/**
 * The config a profile sets, as a layer over a Team Rumble's own: every number the profile owns, EXPLICIT (so the same layer
 * also takes a running match back to the shipped numbers). `modeConfig` leaves the baseline out, so a baseline match's config
 * is identical to one with no profile at all.
 */
export function profileLayer(profile: CombatProfile): DeepPartial<GameConfig> {
  const p = COMBAT_PROFILES[profile];
  const attacks: Record<string, { targetLockoutTicks: number }> = {};
  for (const k of LOCKOUT_KINDS) attacks[k] = { targetLockoutTicks: p.lockoutTicks[k] };
  return { skills: { recoveryScale: p.recoveryScale, attacks } };
}

/** Is `settings` a match the profiles may change: a Team Rumble, and nothing else (never Free-for-All, Survival or the campaign)? */
export const profileApplies = (settings: Pick<MatchSettings, 'game'>): boolean => settings.game === 'team';

/**
 * Switches a RUNNING local match to `profile`, between ticks (the Test Lab's "without rebuilding"). An attack already
 * recovering keeps the number it started with and a lockout already running keeps its end tick; the next one uses the new
 * numbers. Local only: an online match's profile is chosen by the server at creation and no client path reaches this.
 * Returns false (nothing changed) for a campaign mission, a raid, a match that is not a Team Rumble or one that plays the
 * Combat Lab.
 */
export function setCombatProfile(state: GameState, profile: CombatProfile): boolean {
  const s = state.settings;
  if (state.mission || state.raid || state.combatLab?.level) return false;
  if (!profileApplies(s)) return false;
  s.combatProfile = profile;
  const p = COMBAT_PROFILES[profile];
  const skills = state.config.skills;
  skills.recoveryScale = p.recoveryScale;
  for (const k of LOCKOUT_KINDS) skills.attacks[k].targetLockoutTicks = p.lockoutTicks[k];
  if (p.controlGuard) skills.controlGuard = { ...p.controlGuard };
  else delete skills.controlGuard;
  return true;
}

// ---------------------------------------------------------------- the team format

export interface TeamFormatDef {
  id: TeamFormat;
  name: string;
  teams: number;
  perTeam: number;
  /** Competitors in the match (humans + bots). 0 = the caller's choice (the deployed Team Deathmatch). */
  fighters: number;
  /** Match length when the settings name none (the deployed team game keeps the game's own default). */
  durationSec: number | null;
  summary: string;
}

const JUNCTION_RULES_DURATION = 240;

export const TEAM_FORMATS: Readonly<Record<TeamFormat, TeamFormatDef>> = {
  rumble: {
    id: 'rumble',
    name: 'Team Deathmatch 16 v 16',
    teams: 2,
    perTeam: 16,
    fighters: 0,
    durationSec: null,
    summary: 'The shipped team game: two big teams, most eliminations wins.',
  },
  squad: {
    id: 'squad',
    name: 'Squad Skirmish',
    teams: 4,
    perTeam: 4,
    fighters: 16,
    durationSec: 180,
    summary: 'Four squads of four: three allies, twelve opponents. Most squad eliminations wins.',
  },
  junction: {
    id: 'junction',
    name: 'Hold the Junction',
    teams: 2,
    perTeam: 4,
    fighters: 8,
    durationSec: JUNCTION_RULES_DURATION,
    summary: 'Four against four for one capture zone. Hold it alone to score; contested, nobody scores.',
  },
};

/**
 * The same-target lockout the two team modes play by default (decision RC3): B, "balanced", with its shared control-free window.
 * Squad Skirmish and Hold the Junction ONLY: the 16 v 16 Team Deathmatch, Free-for-All, Survival and the campaign stay on the
 * shipped lockout. Online the server decides and can roll back to the baseline without a client change (`RUMBLE_TEAM_LOCKOUT=baseline`).
 */
export const TEAM_MODE_PROFILE: CombatProfile = 'lockout20';

/** The numbers of Hold the Junction (one object, so a tuning pass is one edit and one decision). */
export const JUNCTION_RULES = {
  /** Points that win at once (1 point per full second a team holds the zone ALONE). */
  targetPoints: 60,
  /** Match length when the settings name none. */
  durationSec: JUNCTION_RULES_DURATION,
  /** Side of the square capture zone, in tiles. */
  zoneSize: 5,
  /** The zone must have at least this many tiles that are not concrete. */
  zoneMinOpen: 21,
  /** Ticks of uncontested presence that make one point. */
  ticksPerPoint: 60,
} as const;

/** Inclusive tile rectangle [x0, y0, x1, y1]. */
export type Rect = readonly [number, number, number, number];

/** What a format decides before the match starts: who spawns where, on which team, and the zone. */
export interface FormatPlan {
  format: Exclude<TeamFormat, 'rumble'>;
  /** Spawn of competitor `i` (a subset of the arena's own spawns, so every one is cleared and safe). */
  spawns: TilePos[];
  /** Team of competitor `i`. */
  teams: number[];
  /** Hold the Junction only: the capture zone. */
  zone?: Rect;
  /** Every arena spawn the format may use for respawns, the starting ones first. */
  respawnSpawns: TilePos[];
}

/** See `centreOf`: exported for the tests that measure the two teams' distances. */
export const zoneAnchor = centreOf;

export const formatFighters = (format: TeamFormat): number => TEAM_FORMATS[format].fighters;

const open = (arena: ArenaDef, x: number, y: number): boolean => {
  const c = arena.layout[y]?.[x];
  return c !== undefined && c !== '#';
};

/** Walking distance (tiles, crates ignored) from `from` over every non-concrete tile; -1 where unreachable. */
export function walkDistances(arena: ArenaDef, from: TilePos): number[] {
  const w = arena.layout[0]?.length ?? 0;
  const h = arena.layout.length;
  const out = new Array<number>(w * h).fill(-1);
  if (!open(arena, from.x, from.y)) return out;
  const queue: number[] = [from.y * w + from.x];
  out[queue[0]!] = 0;
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    const x = i % w;
    const y = Math.floor(i / w);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || !open(arena, nx, ny)) continue;
      const j = ny * w + nx;
      if (out[j] !== -1) continue;
      out[j] = out[i]! + 1;
      queue.push(j);
    }
  }
  return out;
}

/**
 * The capture zone: the `zoneSize` square nearest the middle of the board with enough open, non-road floor. Road tiles
 * (`=`) are the stage's traffic lanes (lethal sweeps), so a zone never takes more than one road tile in five.
 */
export function junctionZone(arena: ArenaDef): Rect {
  const w = arena.layout[0]!.length;
  const h = arena.layout.length;
  const s = JUNCTION_RULES.zoneSize;
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  let best: { r: Rect; score: number } | null = null;
  for (let y0 = 1; y0 + s <= h - 1; y0++) {
    for (let x0 = 1; x0 + s <= w - 1; x0++) {
      let openTiles = 0;
      let roads = 0;
      for (let y = y0; y < y0 + s; y++)
        for (let x = x0; x < x0 + s; x++) {
          if (!open(arena, x, y)) continue;
          openTiles++;
          if (arena.layout[y]![x] === '=') roads++;
        }
      if (openTiles < JUNCTION_RULES.zoneMinOpen || roads > 5) continue;
      const score = Math.abs(x0 + (s - 1) / 2 - cx) + Math.abs(y0 + (s - 1) / 2 - cy);
      if (!best || score < best.score) best = { r: [x0, y0, x0 + s - 1, y0 + s - 1], score };
    }
  }
  if (!best) throw new Error(`${arena.id}: no room for a capture zone`);
  return best.r;
}

/** The open tile of the zone nearest its middle (the middle itself can be concrete): where walking distances are measured from. */
function centreOf(arena: ArenaDef, r: Rect): TilePos {
  const mx = (r[0] + r[2]) / 2;
  const my = (r[1] + r[3]) / 2;
  let best: TilePos | null = null;
  let bestD = Infinity;
  for (let y = r[1]; y <= r[3]; y++)
    for (let x = r[0]; x <= r[2]; x++) {
      if (!open(arena, x, y)) continue;
      const d = Math.abs(x - mx) + Math.abs(y - my);
      if (d < bestD) {
        bestD = d;
        best = { x, y };
      }
    }
  return best!;
}

/** Squad Skirmish: sixteen of the stage's spawns in four clusters (the four board quadrants), four per squad. */
function planSquad(arena: ArenaDef): FormatPlan {
  const w = arena.layout[0]!.length;
  const h = arena.layout.length;
  const anchors: TilePos[] = [
    { x: Math.round(w * 0.25), y: Math.round(h * 0.75) }, // squad 0 (the human's): south-west, like every Rumble stage
    { x: Math.round(w * 0.75), y: Math.round(h * 0.25) },
    { x: Math.round(w * 0.75), y: Math.round(h * 0.75) },
    { x: Math.round(w * 0.25), y: Math.round(h * 0.25) },
  ];
  const free = arena.spawns.map((s, i) => ({ s, i }));
  const squads: TilePos[][] = anchors.map(() => []);
  // fair draft: every round each squad takes the free spawn nearest its anchor
  for (let round = 0; round < 4; round++)
    anchors.forEach((a, k) => {
      let bestAt = 0;
      let bestD = Infinity;
      free.forEach((f, j) => {
        const d = Math.abs(f.s.x - a.x) + Math.abs(f.s.y - a.y);
        if (d < bestD || (d === bestD && f.i < free[bestAt]!.i)) {
          bestD = d;
          bestAt = j;
        }
      });
      squads[k]!.push(free.splice(bestAt, 1)[0]!.s);
    });
  const spawns = squads.flat();
  const teams = squads.flatMap((q, k) => q.map(() => k));
  return {
    format: 'squad',
    spawns,
    teams,
    respawnSpawns: [...spawns, ...free.map((f) => f.s)],
  };
}

/**
 * Hold the Junction: the zone near the middle, a west team and an east team of four, each on the spawns about `ring` walking
 * tiles from the zone, chosen so both teams are the same walking distance away on average (the search below).
 */
function planJunction(arena: ArenaDef): FormatPlan {
  const zone = junctionZone(arena);
  const c = centreOf(arena, zone);
  const dist = walkDistances(arena, c);
  const w = arena.layout[0]!.length;
  const walk = (p: TilePos): number => dist[p.y * w + p.x]!;
  const reachable = arena.spawns.filter((s) => walk(s) > 0);
  const ring = 14;
  const west = reachable
    .filter((s) => s.x < c.x)
    .sort((a, b) => Math.abs(walk(a) - ring) - Math.abs(walk(b) - ring));
  const east = reachable
    .filter((s) => s.x >= c.x)
    .sort((a, b) => Math.abs(walk(a) - ring) - Math.abs(walk(b) - ring));
  if (west.length < 4 || east.length < 4) throw new Error(`${arena.id}: too few spawns around the zone`);
  const pool = 8;
  const combos = (list: TilePos[]): TilePos[][] => {
    const top = list.slice(0, pool);
    const out: TilePos[][] = [];
    for (let a = 0; a < top.length; a++)
      for (let b = a + 1; b < top.length; b++)
        for (let c2 = b + 1; c2 < top.length; c2++)
          for (let d = c2 + 1; d < top.length; d++) out.push([top[a]!, top[b]!, top[c2]!, top[d]!]);
    return out;
  };
  const mean = (g: TilePos[]): number => g.reduce((n, s) => n + walk(s), 0) / g.length;
  const spread = (g: TilePos[]): number => Math.max(...g.map(walk)) - Math.min(...g.map(walk));
  let best: { w: TilePos[]; e: TilePos[]; cost: number } | null = null;
  for (const gw of combos(west))
    for (const ge of combos(east)) {
      // the two teams the same distance away (fairness first), close to the ring, and not strung out
      const cost =
        Math.abs(mean(gw) - mean(ge)) * 10 +
        Math.abs(Math.min(...gw.map(walk)) - Math.min(...ge.map(walk))) * 4 +
        Math.abs(Math.max(...gw.map(walk)) - Math.max(...ge.map(walk))) * 2 +
        Math.abs(mean(gw) - ring) +
        Math.abs(mean(ge) - ring) +
        (spread(gw) + spread(ge)) * 0.5;
      if (!best || cost < best.cost) best = { w: gw, e: ge, cost };
    }
  const wGroup = best!.w;
  const eGroup = best!.e;
  // the human is seat 0, team 0 (Green) on the west side, matching the other stages' south-west start
  const spawns = [...wGroup, ...eGroup];
  const used = new Set(spawns.map((s) => `${s.x},${s.y}`));
  const rest = reachable.filter((s) => !used.has(`${s.x},${s.y}`)).sort((a, b) => walk(a) - walk(b));
  return {
    format: 'junction',
    spawns,
    teams: [0, 0, 0, 0, 1, 1, 1, 1],
    zone,
    respawnSpawns: [...spawns, ...rest.slice(0, 12)],
  };
}

/** The plan of a format on a stage, or null for the shipped 'rumble' format. Deterministic: a function of the layout only. */
export function planFormat(format: TeamFormat, arena: ArenaDef): FormatPlan | null {
  if (format === 'squad') return planSquad(arena);
  if (format === 'junction') return planJunction(arena);
  return null;
}
