/**
 * Headless bot-vs-bot match runner used by the evaluation script and the statistical tests.
 * Deterministic: the same spec always produces the same outcome.
 */
import { DIFFICULTIES, createGame, observe, setSeatArsenal, tick } from '../sim';
import type {
  ArsenalKind,
  CharacterId,
  DeepPartial,
  Difficulty,
  EliminationCause,
  GameConfig,
  Intents,
  MatchSettings,
} from '../sim';
import { createBot } from './index';
import type { Bot } from './types';

export interface MatchSpec {
  seed: number;
  /** One entry per seat (2-4 on standard arenas, up to 32 on City Rumble). */
  difficulties: Difficulty[];
  characters?: CharacterId[];
  arenaId?: string;
  settings?: Partial<MatchSettings>;
  config?: DeepPartial<GameConfig>;
  /** Optional clock (ms) to measure decide() cost and the whole tick (bots + simulation). */
  now?: () => number;
  /** Stop after this many playing ticks (default: the match runs to its end). */
  maxPlayTicks?: number;
  /** EXPERIMENTAL generator arsenal per seat (measurement only; absent = every seat lays the standard generator). */
  arsenal?: ArsenalKind[];
}

export interface SeatResult {
  difficulty: Difficulty;
  alive: boolean;
  eliminatedTick: number | null;
  cause: EliminationCause | null;
  /** Eliminated by something the bot itself caused (own generator / own vehicle). */
  suicide: boolean;
  /** A suicide that a rival made possible: it placed a generator next to the victim shortly before. */
  assisted: boolean;
  /** Seconds of play survived (the match length if it never died). */
  survivedSeconds: number;
  /** Generators this seat placed. */
  placed: number;
  /** Distinct tiles this seat stood on. */
  tilesVisited: number;
  /** Rivals eliminated by this seat's generators / vehicle. */
  kills: number;
  /** The sim's own credited eliminations and deaths over the whole match (respawn modes count every life). */
  statKills: number;
  statDeaths: number;
  /** Tile where the seat ended the match (or was eliminated). */
  x: number;
  y: number;
  /**
   * Engagement proxy (measurement only, never read by a bot): samples taken every ENGAGE_EVERY playing ticks
   * while the seat was alive, how many of them had a living opponent within ENGAGE_NEAR tiles (Manhattan),
   * and the summed distance to the nearest living opponent.
   */
  engageSamples: number;
  engageNear: number;
  engageDistSum: number;
  /** The same, counted only while at most ENGAGE_LATE fighters were left (the endgame, where camping shows). */
  lateSamples: number;
  lateNear: number;
  lateDistSum: number;
}

/** Engagement proxy sampling period (ticks) and "an opponent is close" distance (tiles). */
export const ENGAGE_EVERY = 15;
export const ENGAGE_NEAR = 6;
export const ENGAGE_LATE = 6;

export interface MatchOutcome {
  seed: number;
  winner: number | null;
  draw: boolean;
  timeout: boolean;
  /** Playing ticks elapsed. */
  ticks: number;
  seats: SeatResult[];
  /** Total ms spent in decide() per difficulty when a clock was supplied. */
  decideMs: Record<Difficulty, number>;
  decideCalls: Record<Difficulty, number>;
  /** Wall-clock ms of every playing tick (bots + simulation), when a clock was supplied. */
  tickMs: number[];
  /** Playing ticks at which the number of survivors first dropped to each value (index = survivors). */
  survivorsAt: number[];
}

const CHARACTER_CYCLE: CharacterId[] = ['streetBaller', 'lekkiBoy', 'campusQueen'];

export function runMatch(spec: MatchSpec): MatchOutcome {
  const n = spec.difficulties.length;
  const characters =
    spec.characters ?? spec.difficulties.map((_, i) => CHARACTER_CYCLE[(i + spec.seed) % 3]!);
  const state = createGame({
    seed: spec.seed,
    arenaId: spec.arenaId,
    settings: spec.settings,
    config: spec.config,
    players: spec.difficulties.map((difficulty, i) => ({
      name: `${difficulty}${i}`,
      characterId: characters[i % characters.length]!,
      isBot: true,
      difficulty,
    })),
  });
  spec.arsenal?.forEach((kind, i) => {
    if (i < state.players.length) setSeatArsenal(state, i, kind);
  });
  const bots: Bot[] = spec.difficulties.map((difficulty, i) =>
    createBot({ difficulty, seed: spec.seed * 7919 + i * 104729 + 17, playerId: i }),
  );
  const decideMs = Object.fromEntries(DIFFICULTIES.map((d) => [d, 0])) as Record<Difficulty, number>;
  const decideCalls = Object.fromEntries(DIFFICULTIES.map((d) => [d, 0])) as Record<Difficulty, number>;
  const cap = state.config.match.countdownTicks + state.config.match.durationTicks + 60;
  const intents: Intents = {};
  const placements: { owner: number; tick: number; x: number; y: number }[] = [];
  const visited = state.players.map((p) => new Set<number>([p.y * state.width + p.x]));
  const kills = state.players.map(() => 0);
  const tickMs: number[] = [];
  const survivorsAt: number[] = [];
  const engage = state.players.map(() => ({
    samples: 0,
    near: 0,
    dist: 0,
    late: 0,
    lateNear: 0,
    lateDist: 0,
  }));
  let alive = n;
  const stopAt = spec.maxPlayTicks ?? Infinity;
  // a clock that ran out in a tie goes to sudden death (decisions SD1-SD6): let it finish (it is bounded: 4 s card,
  // 60 s, 30 s, then a blast every 15 s) instead of cutting the match off with no result
  const hardCap = cap + 6 * 60 * 60;
  while (
    state.match.phase !== 'ended' &&
    (state.tick < cap || (state.match.suddenDeath != null && state.tick < hardCap)) &&
    state.match.playTicks < stopAt
  ) {
    const tickStart = spec.now?.() ?? 0;
    for (let i = 0; i < n; i++) {
      const seat = state.players[i]!;
      // the eliminated stay in play only as sideline spectators (standard matches)
      if (!seat.alive && seat.spectator === null) {
        delete intents[i];
        continue;
      }
      const t0 = spec.now?.() ?? 0;
      intents[i] = bots[i]!.decide(observe(state, i));
      if (spec.now) {
        const d = spec.difficulties[i]!;
        decideMs[d] += spec.now() - t0;
        decideCalls[d]++;
      }
    }
    for (const e of tick(state, intents)) {
      if (e.type === 'generatorPlaced')
        placements.push({ owner: e.ownerId, tick: state.tick, x: e.x, y: e.y });
      if (
        e.type === 'playerEliminated' &&
        'ownerId' in e.cause &&
        e.cause.ownerId !== null &&
        e.cause.ownerId !== e.playerId
      )
        kills[e.cause.ownerId]!++;
    }
    if (spec.now && state.match.phase !== 'countdown') tickMs.push(spec.now() - tickStart);
    let now = 0;
    for (const p of state.players) {
      if (!p.alive) continue;
      now++;
      visited[p.id]!.add(p.y * state.width + p.x);
    }
    for (let k = alive - 1; k >= now; k--) survivorsAt[k] = state.match.playTicks;
    if (state.match.phase === 'playing' && state.match.playTicks % ENGAGE_EVERY === 0)
      sampleEngagement(state, engage);
    alive = now;
  }
  const result = state.match.result;
  const playTicks = state.match.playTicks;
  const countdown = state.config.match.countdownTicks;
  return {
    seed: spec.seed,
    winner: result?.kind === 'win' ? result.winnerId : null,
    draw: result?.kind === 'draw',
    timeout: result?.kind === 'draw' && result.reason === 'timeout',
    ticks: playTicks,
    seats: state.players.map((p, i) => {
      const cause = p.elimination;
      const suicide =
        cause !== null && (cause.kind === 'flame' || cause.kind === 'vehicle') && cause.ownerId === p.id;
      const diedTick = p.eliminatedTick ?? 0;
      const assisted =
        suicide &&
        placements.some(
          (q) =>
            q.owner !== p.id &&
            q.tick >= diedTick - 240 &&
            q.tick <= diedTick &&
            Math.abs(q.x - p.x) + Math.abs(q.y - p.y) <= 4,
        );
      const survivedTicks = p.eliminatedTick === null ? playTicks : Math.max(0, p.eliminatedTick - countdown);
      return {
        difficulty: spec.difficulties[i]!,
        alive: p.alive,
        eliminatedTick: p.eliminatedTick,
        cause,
        suicide,
        assisted,
        survivedSeconds: survivedTicks / 60,
        placed: placements.filter((q) => q.owner === p.id).length,
        tilesVisited: visited[i]!.size,
        kills: kills[i]!,
        statKills: p.stats.kills,
        statDeaths: p.stats.deaths,
        x: p.x,
        y: p.y,
        engageSamples: engage[i]!.samples,
        engageNear: engage[i]!.near,
        engageDistSum: engage[i]!.dist,
        lateSamples: engage[i]!.late,
        lateNear: engage[i]!.lateNear,
        lateDistSum: engage[i]!.lateDist,
      };
    }),
    decideMs,
    decideCalls,
    tickMs,
    survivorsAt,
  };
}

/** One engagement sample per living seat: distance to the nearest living opponent (teammates excluded). */
function sampleEngagement(
  state: ReturnType<typeof createGame>,
  engage: { samples: number; near: number; dist: number; late: number; lateNear: number; lateDist: number }[],
): void {
  let living = 0;
  for (const p of state.players) if (p.alive) living++;
  for (const p of state.players) {
    if (!p.alive) continue;
    let best = Infinity;
    for (const q of state.players) {
      if (q.id === p.id || !q.alive || (p.team >= 0 && q.team === p.team)) continue;
      best = Math.min(best, Math.abs(q.x - p.x) + Math.abs(q.y - p.y));
    }
    if (best === Infinity) continue;
    const e = engage[p.id]!;
    e.samples++;
    e.dist += best;
    if (best <= ENGAGE_NEAR) e.near++;
    if (living <= ENGAGE_LATE) {
      e.late++;
      e.lateDist += best;
      if (best <= ENGAGE_NEAR) e.lateNear++;
    }
  }
}
