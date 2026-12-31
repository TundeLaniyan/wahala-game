/**
 * The founder-controlled TEST SESSION (docs/ops/CONTROL_CENTRE.md): pure rules, no Colyseus import, no I/O, injected clock.
 *
 * One testing room is opened by the founder's control plane (never by a player); inside it the founder, not a player, decides when the
 * match starts. The same authoritative engine, protocol, tickets and bot code as every other room. This file owns:
 *  - the five capacity presets and the validated custom combinations (humans + bots <= 32),
 *  - whether a start is allowed (`evaluateStart`): the intended humans connected AND ready, or an explicit founder override,
 *  - the evidence record of the session: opaque member ids, an event log, match records with the ACTUAL human / bot counts, and
 *    the opt-in client telemetry. Nothing here holds a name, an e-mail address, a session id or a room code in a place a report reads.
 */
import { DIFFICULTIES, RUMBLE_ARENA_IDS } from '../../../src/sim';
import type { Difficulty } from '../../../src/sim';
import { FEEDBACK_MIN_INTERVAL_MS, MATCH_SEATS, TELEMETRY_MIN_INTERVAL_MS } from '../../../src/net/protocol';
import type { FeedbackMsg, LobbyPhase, ResultsMsg, TelemetryMsg } from '../../../src/net/protocol';
import { ALLOWED_DURATIONS, DEFAULT_DIFFICULTY } from './options';
import type { Parsed } from './options';

export type TestEvidence = 'real' | 'simulated';
export type TestMode = 'deathmatch' | 'team';

export interface TestPreset {
  id: string;
  label: string;
  humans: number;
  bots: number;
}

/** The five capacities, always 32 competitors in all. Human counts include the founder when they play. */
export const TEST_PRESETS: readonly TestPreset[] = [
  { id: 'connectivity', label: 'Connectivity Test', humans: 2, bots: 30 },
  { id: 'gameplay', label: 'Gameplay Test', humans: 4, bots: 28 },
  { id: 'stability', label: 'Network Stability Test', humans: 8, bots: 24 },
  { id: 'performance', label: 'Performance Test', humans: 16, bots: 16 },
  { id: 'capacity', label: 'Full Capacity Test', humans: 32, bots: 0 },
];

export const CUSTOM_PRESET_ID = 'custom';
export const DEFAULT_TEST_DURATION_SEC = 180; // three minutes
export const DEFAULT_TEST_DIFFICULTY: Difficulty = DEFAULT_DIFFICULTY; // "Standard": the game's normal bot level
/** The newest event log entries kept; a session of several matches stays far below this. */
export const EVENT_LOG_MAX = 4000;

export interface TestSessionConfig {
  /** A preset id, or `custom`. */
  preset: string;
  label: string;
  /** Humans the test is meant to have (the founder included when they play) and the server bots that fill the rest. */
  humans: number;
  bots: number;
  mode: TestMode;
  /** `random` = the server draws a stage when the match starts (the draw is recorded); else a Rumble stage id. */
  arena: string;
  durationSec: number;
  difficulty: Difficulty;
  friendlyFire: boolean;
  /**
   * What the "humans" are. `real` = people on their own devices; `simulated` = the headless load harness (network clients written for the
   * test). The founder states it when the session opens and every record carries it, so simulated runs can never pass for acceptance.
   */
  evidence: TestEvidence;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const unset = (v: unknown): boolean => v === undefined || v === null;
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

export function presetById(id: string): TestPreset | undefined {
  return TEST_PRESETS.find((p) => p.id === id);
}

/**
 * Validates the body of "open / change the test session". Either `preset` (one of the five) or `humans` (+ optional `bots`) for a custom
 * combination; the total must be 2..32 with at least one human. Every other field has a default and a closed set of values.
 */
export function parseTestConfig(raw: unknown, opts: { fast?: boolean } = {}): Parsed<TestSessionConfig> {
  if (!isRecord(raw)) return fail('the test configuration must be an object');
  let humans: number;
  let bots: number;
  let preset: string;
  let label: string;
  if (!unset(raw.preset)) {
    if (typeof raw.preset !== 'string') return fail('preset must be a text');
    if (raw.preset === CUSTOM_PRESET_ID) {
      const c = parseCustom(raw);
      if (!c.ok) return c;
      ({ humans, bots } = c.value);
      preset = CUSTOM_PRESET_ID;
      label = 'Custom test';
    } else {
      const p = presetById(raw.preset);
      if (!p) return fail('unknown preset');
      // a preset is exact: it cannot be quietly altered by extra numbers
      if (!unset(raw.humans) && raw.humans !== p.humans)
        return fail('this preset has a fixed number of humans');
      if (!unset(raw.bots) && raw.bots !== p.bots) return fail('this preset has a fixed number of bots');
      ({ humans, bots } = p);
      preset = p.id;
      label = p.label;
    }
  } else {
    const c = parseCustom(raw);
    if (!c.ok) return c;
    ({ humans, bots } = c.value);
    preset = CUSTOM_PRESET_ID;
    label = 'Custom test';
  }
  let mode: TestMode = 'deathmatch';
  if (!unset(raw.mode)) {
    if (raw.mode !== 'deathmatch' && raw.mode !== 'team') return fail('mode must be deathmatch or team');
    mode = raw.mode;
  }
  let arena = 'random';
  if (!unset(raw.arena)) {
    if (typeof raw.arena !== 'string' || (raw.arena !== 'random' && !RUMBLE_ARENA_IDS.includes(raw.arena)))
      return fail('unknown arena');
    arena = raw.arena;
  }
  let durationSec = DEFAULT_TEST_DURATION_SEC;
  if (!unset(raw.durationSec)) {
    const fastOk =
      opts.fast === true &&
      typeof raw.durationSec === 'number' &&
      Number.isInteger(raw.durationSec) &&
      raw.durationSec >= 5 &&
      raw.durationSec <= 300;
    if (typeof raw.durationSec !== 'number' || !(ALLOWED_DURATIONS.includes(raw.durationSec) || fastOk))
      return fail(`duration must be one of ${ALLOWED_DURATIONS.join(', ')} seconds`);
    durationSec = raw.durationSec;
  }
  let difficulty: Difficulty = DEFAULT_TEST_DIFFICULTY;
  if (!unset(raw.difficulty)) {
    if (typeof raw.difficulty !== 'string' || !(DIFFICULTIES as readonly string[]).includes(raw.difficulty))
      return fail('unknown bot difficulty');
    difficulty = raw.difficulty as Difficulty;
  }
  let friendlyFire = false;
  if (!unset(raw.friendlyFire)) {
    if (typeof raw.friendlyFire !== 'boolean') return fail('friendlyFire must be true or false');
    friendlyFire = raw.friendlyFire;
  }
  let evidence: TestEvidence = 'real';
  if (!unset(raw.evidence)) {
    if (raw.evidence !== 'real' && raw.evidence !== 'simulated')
      return fail('evidence must be real or simulated');
    evidence = raw.evidence;
  }
  return {
    ok: true,
    value: { preset, label, humans, bots, mode, arena, durationSec, difficulty, friendlyFire, evidence },
  };
}

function parseCustom(raw: Record<string, unknown>): Parsed<{ humans: number; bots: number }> {
  const h = raw.humans;
  if (typeof h !== 'number' || !Number.isInteger(h) || h < 1 || h > MATCH_SEATS)
    return fail(`humans must be a whole number from 1 to ${MATCH_SEATS}`);
  let bots = MATCH_SEATS - h; // a custom test fills the board to 32 unless the founder says otherwise
  if (!unset(raw.bots)) {
    const b = raw.bots;
    if (typeof b !== 'number' || !Number.isInteger(b) || b < 0)
      return fail('bots must be a whole number, 0 or more');
    bots = b;
  }
  if (h + bots > MATCH_SEATS) return fail(`humans + bots cannot be more than ${MATCH_SEATS}`);
  if (h + bots < 2) return fail('a match needs at least 2 fighters');
  return { ok: true, value: { humans: h, bots } };
}

// ------------------------------------------------------------------------------------------------------------ start rule

export interface StartMember {
  connected: boolean;
  ready: boolean;
}

export interface StartOptions {
  /** The founder explicitly starts with FEWER humans than the target (bots fill the seats). Never the default. */
  allowFewer?: boolean;
  /** The founder explicitly starts although a connected player has not pressed Ready. Never the default. */
  allowUnready?: boolean;
}

export type StartRefusal =
  'not_in_lobby' | 'no_humans' | 'over_target' | 'waiting_for_humans' | 'not_ready' | 'another_match_running';

export interface StartDecision {
  ok: boolean;
  /** Why not (a machine code the panel turns into words) and a plain sentence. */
  refusal?: StartRefusal;
  message: string;
  /** What the match would be (or is), computed from who is actually in the room right now. */
  humans: number;
  bots: number;
  belowTarget: boolean;
  readyCount: number;
  connectedCount: number;
}

/**
 * Whether the founder may start the match now, and with exactly how many humans and bots. The rule is deliberately strict: a test
 * selected for 16 humans does not start with 4 and get reported as a 16-human success. The two overrides are explicit, per start, and
 * the match record keeps what really happened (`belowTarget`, the actual counts).
 */
export function evaluateStart(
  cfg: Pick<TestSessionConfig, 'humans' | 'bots'>,
  phase: LobbyPhase,
  members: readonly StartMember[],
  opts: StartOptions = {},
  otherMatchRunning = false,
): StartDecision {
  const humans = members.length;
  const connectedCount = members.filter((m) => m.connected).length;
  const readyCount = members.filter((m) => m.ready).length;
  const bots = Math.max(0, Math.min(cfg.bots + Math.max(0, cfg.humans - humans), MATCH_SEATS - humans));
  const base = { humans, bots, belowTarget: humans < cfg.humans, readyCount, connectedCount };
  const no = (refusal: StartRefusal, message: string): StartDecision => ({
    ok: false,
    refusal,
    message,
    ...base,
  });
  if (phase !== 'lobby')
    return no('not_in_lobby', 'The test is not in the lobby: return to the lobby first.');
  if (otherMatchRunning)
    return no(
      'another_match_running',
      'Another match is running on this server: wait until it ends (one test match at a time).',
    );
  if (humans < 1) return no('no_humans', 'Nobody is in the test lobby yet.');
  if (humans > cfg.humans)
    return no(
      'over_target',
      `${humans - cfg.humans} more player(s) are in the lobby than this test expects (${cfg.humans}). Remove them or choose a bigger test.`,
    );
  if (humans < cfg.humans && !opts.allowFewer)
    return no(
      'waiting_for_humans',
      `Waiting for ${cfg.humans - humans} more player(s): ${humans} of ${cfg.humans} are here. You can start with fewer on purpose, but it will be recorded as incomplete.`,
    );
  if (!opts.allowUnready && readyCount < humans)
    return no('not_ready', `${humans - readyCount} player(s) have not pressed Ready yet.`);
  return { ok: true, message: 'Ready to start.', ...base };
}

// ------------------------------------------------------------------------------------------------------------ evidence

export type SessionEventKind =
  | 'session_opened'
  | 'session_changed'
  | 'session_closed'
  | 'member_joined'
  | 'member_left'
  | 'member_ready'
  | 'member_dropped'
  | 'member_reconnected'
  | 'member_bot_takeover'
  | 'member_removed'
  | 'start_refused'
  | 'countdown_started'
  | 'countdown_cancelled'
  | 'match_started'
  | 'match_finished'
  | 'match_failed'
  | 'returned_to_lobby'
  | 'telemetry_error';

export interface SessionEvent {
  n: number;
  /** ISO time. */
  at: string;
  kind: SessionEventKind;
  /** The opaque member id (`m3`) the event is about, when it is about one. */
  member?: string;
  data?: Record<string, string | number | boolean | null>;
}

export interface MemberTelemetrySummary {
  reports: number;
  fps: number | null;
  fpsMin: number | null;
  frameP95Ms: number | null;
  rttP50Ms: number | null;
  rttP95Ms: number | null;
  jitterMs: number | null;
  loadMs: number | null;
  errors: number;
  stalls: number;
  stallMaxMs: number;
  device: TelemetryMsg['device'] | null;
  browser: TelemetryMsg['browser'] | null;
}

/** Who won, without a name: a person's seat, a bot's seat, a team or nobody. */
export interface MatchOutcome {
  draw: boolean;
  winnerKind: 'human' | 'bot' | 'team' | null;
  winnerTeam: number | null;
}

export function outcomeOf(
  r: Pick<ResultsMsg, 'draw' | 'winnerSeat' | 'winnerTeam' | 'players'>,
): MatchOutcome {
  if (r.draw) return { draw: true, winnerKind: null, winnerTeam: null };
  if (r.winnerTeam !== null) return { draw: false, winnerKind: 'team', winnerTeam: r.winnerTeam };
  const w = r.players.find((p) => p.seat === r.winnerSeat);
  return { draw: false, winnerKind: w ? (w.isBot ? 'bot' : 'human') : null, winnerTeam: null };
}

/** One player's optional feedback on one match: the opaque member id and the answers, nothing else. */
export interface FeedbackEntry extends Omit<FeedbackMsg, 'matchId'> {
  member: string;
}

export interface MatchRecord {
  /** 1, 2, ... within this session. */
  n: number;
  startedAt: string;
  endedAt: string | null;
  /** What the test was meant to be, and what it really was when the match began. */
  targetHumans: number;
  humansAtStart: number;
  botsAtStart: number;
  belowTarget: boolean;
  startOverride: { allowFewer: boolean; allowUnready: boolean };
  mode: TestMode;
  arena: string;
  arenaWasRandom: boolean;
  durationSec: number;
  difficulty: Difficulty;
  evidence: TestEvidence;
  /** The most humans connected at one moment during the match, and how many were connected when it ended. */
  peakConnectedHumans: number;
  connectedAtEnd: number | null;
  drops: number;
  reconnects: number;
  botTakeovers: number;
  /** True when the server's own simulation reached its end and sent the results; false while running or if it was cut short. */
  completed: boolean;
  /** Match length the simulation reached, in ticks (60 per second), when it finished. */
  endTick: number | null;
  /** Fighters in the results table. */
  resultRows: number | null;
  /** Everybody was sent back to the lobby afterwards, and the room stayed usable. */
  returnedToLobby: boolean;
  failure: string | null;
  friendlyFire: boolean;
  /** Set when the match finished with a results table. */
  outcome: MatchOutcome | null;
  /** Latest feedback of each player who sent one. It never changes a verdict. */
  feedback: FeedbackEntry[];
}

export interface SessionMemberView {
  /** `m1`, `m2` ...: stable for this session, meaningless outside it. */
  id: string;
  name: string;
  ready: boolean;
  connected: boolean;
  botControlled: boolean;
  verified: boolean;
  seat: number | null;
  drops: number;
  reconnects: number;
  telemetry: MemberTelemetrySummary | null;
}

export interface MemberRoomState {
  sessionId: string;
  name: string;
  ready: boolean;
  connected: boolean;
  botControlled: boolean;
  verified: boolean;
  seat: number | null;
}

interface Acc {
  n: number;
  fpsSum: number;
  fpsMin: number;
  last: TelemetryMsg | null;
  firstLoadMs: number | null;
  errors: number;
  stalls: number;
  stallMaxMs: number;
  rttP50: number[];
  rttP95: number[];
  at: number;
}

export class TestSession {
  readonly id: string;
  readonly createdAt: string;
  config: TestSessionConfig;
  readonly matches: MatchRecord[] = [];
  private readonly events: SessionEvent[] = [];
  private nextEvent = 1;
  private readonly ids = new Map<string, string>();
  private nextMember = 1;
  private readonly memberStats = new Map<string, { drops: number; reconnects: number }>();
  private readonly tele = new Map<string, Acc>();
  private current: MatchRecord | null = null;
  telemetryRejected = 0;
  feedbackRejected = 0;
  /** The room's match id (it contains the room code) -> match number. Kept out of every record. */
  private readonly matchIds = new Map<string, number>();
  private readonly feedbackAt = new Map<string, number>();

  constructor(
    id: string,
    config: TestSessionConfig,
    private readonly clock: () => Date = () => new Date(),
  ) {
    this.id = id;
    this.config = config;
    this.createdAt = clock().toISOString();
    this.record('session_opened', undefined, {
      preset: config.preset,
      humans: config.humans,
      bots: config.bots,
    });
  }

  /** The stable opaque id of a room member (created on first use). */
  memberId(sessionId: string): string {
    let id = this.ids.get(sessionId);
    if (!id) {
      id = `m${this.nextMember++}`;
      this.ids.set(sessionId, id);
      this.memberStats.set(id, { drops: 0, reconnects: 0 });
    }
    return id;
  }

  /** The room session id behind an opaque member id (for the founder's "remove this player"), or undefined. */
  sessionOf(memberId: string): string | undefined {
    for (const [s, m] of this.ids) if (m === memberId) return s;
    return undefined;
  }

  record(kind: SessionEventKind, member?: string, data?: SessionEvent['data']): SessionEvent {
    const e: SessionEvent = {
      n: this.nextEvent++,
      at: this.clock().toISOString(),
      kind,
      ...(member !== undefined ? { member } : {}),
      ...(data !== undefined ? { data } : {}),
    };
    this.events.push(e);
    if (this.events.length > EVENT_LOG_MAX) this.events.splice(0, this.events.length - EVENT_LOG_MAX);
    return e;
  }

  eventsAfter(n: number, limit = 500): { events: SessionEvent[]; last: number } {
    const events = this.events.filter((e) => e.n > n).slice(0, limit);
    return { events, last: events.length ? events[events.length - 1]!.n : n };
  }

  get running(): MatchRecord | null {
    return this.current;
  }

  /** The founder changed the configuration (lobby only; the room checks). */
  reconfigure(config: TestSessionConfig): void {
    this.config = config;
    this.record('session_changed', undefined, {
      preset: config.preset,
      humans: config.humans,
      bots: config.bots,
    });
  }

  noteDrop(sessionId: string): void {
    const id = this.memberId(sessionId);
    this.memberStats.get(id)!.drops++;
    if (this.current) this.current.drops++;
    this.record('member_dropped', id);
  }

  noteReconnect(sessionId: string): void {
    const id = this.memberId(sessionId);
    this.memberStats.get(id)!.reconnects++;
    if (this.current) this.current.reconnects++;
    this.record('member_reconnected', id);
  }

  noteBotTakeover(sessionId: string): void {
    const id = this.memberId(sessionId);
    if (this.current) this.current.botTakeovers++;
    this.record('member_bot_takeover', id);
  }

  /** Called whenever the room's connection picture changes while a match runs: keeps the peak. */
  noteConnected(count: number): void {
    if (this.current && count > this.current.peakConnectedHumans) this.current.peakConnectedHumans = count;
  }

  startMatch(args: {
    humans: number;
    bots: number;
    arena: string;
    arenaWasRandom: boolean;
    override: { allowFewer: boolean; allowUnready: boolean };
    connected: number;
  }): MatchRecord {
    const c = this.config;
    const rec: MatchRecord = {
      n: this.matches.length + 1,
      startedAt: this.clock().toISOString(),
      endedAt: null,
      targetHumans: c.humans,
      humansAtStart: args.humans,
      botsAtStart: args.bots,
      belowTarget: args.humans < c.humans,
      startOverride: args.override,
      mode: c.mode,
      arena: args.arena,
      arenaWasRandom: args.arenaWasRandom,
      durationSec: c.durationSec,
      difficulty: c.difficulty,
      evidence: c.evidence,
      peakConnectedHumans: args.connected,
      connectedAtEnd: null,
      drops: 0,
      reconnects: 0,
      botTakeovers: 0,
      completed: false,
      endTick: null,
      resultRows: null,
      returnedToLobby: false,
      failure: null,
      friendlyFire: c.friendlyFire,
      outcome: null,
      feedback: [],
    };
    this.matches.push(rec);
    this.current = rec;
    this.record('match_started', undefined, {
      match: rec.n,
      humans: rec.humansAtStart,
      bots: rec.botsAtStart,
      target: rec.targetHumans,
      belowTarget: rec.belowTarget,
    });
    return rec;
  }

  finishMatch(args: {
    endTick: number;
    resultRows: number;
    connectedAtEnd: number;
    matchId?: string;
    outcome?: MatchOutcome;
  }): void {
    const m = this.current;
    if (!m) return;
    m.endedAt = this.clock().toISOString();
    m.completed = true;
    m.endTick = args.endTick;
    m.resultRows = args.resultRows;
    m.connectedAtEnd = args.connectedAtEnd;
    m.outcome = args.outcome ?? null;
    if (args.matchId !== undefined) this.matchIds.set(args.matchId, m.n);
    this.current = null;
    this.record('match_finished', undefined, { match: m.n, endTick: args.endTick, rows: args.resultRows });
  }

  failMatch(reason: string, connectedAtEnd: number): void {
    const m = this.current;
    if (!m) return;
    m.endedAt = this.clock().toISOString();
    m.failure = reason;
    m.connectedAtEnd = connectedAtEnd;
    this.current = null;
    this.record('match_failed', undefined, { match: m.n, reason });
  }

  /** The room went back to the lobby after the last match (the founder's "return to lobby"). */
  returnedToLobby(): void {
    const m = this.matches[this.matches.length - 1];
    if (m && m.endedAt !== null) m.returnedToLobby = true;
    this.record('returned_to_lobby');
  }

  // ---------------------------------------------------------------- feedback

  /**
   * Stores one player's feedback on a finished match of this session (latest wins). False, and counted, when the match is unknown or
   * it came too soon after the previous one.
   */
  addFeedback(sessionId: string, f: FeedbackMsg, nowMs: number): boolean {
    const id = this.memberId(sessionId);
    const match = this.matches[(this.matchIds.get(f.matchId) ?? 0) - 1];
    if (!match || nowMs - (this.feedbackAt.get(id) ?? -Infinity) < FEEDBACK_MIN_INTERVAL_MS) {
      this.feedbackRejected++;
      return false;
    }
    this.feedbackAt.set(id, nowMs);
    const entry: FeedbackEntry = {
      member: id,
      rating: f.rating,
      smooth: f.smooth,
      controlsOk: f.controlsOk,
      comment: f.comment,
    };
    const i = match.feedback.findIndex((x) => x.member === id);
    if (i < 0) match.feedback.push(entry);
    else match.feedback[i] = entry;
    return true;
  }

  // ---------------------------------------------------------------- telemetry

  /** Stores one opt-in report; false when it came too soon after the previous one from the same member (dropped). */
  addTelemetry(sessionId: string, t: TelemetryMsg, nowMs: number): boolean {
    const id = this.memberId(sessionId);
    let a = this.tele.get(id);
    if (a && nowMs - a.at < TELEMETRY_MIN_INTERVAL_MS) {
      this.telemetryRejected++;
      return false;
    }
    if (!a) {
      a = {
        n: 0,
        fpsSum: 0,
        fpsMin: Infinity,
        last: null,
        firstLoadMs: null,
        errors: 0,
        stalls: 0,
        stallMaxMs: 0,
        rttP50: [],
        rttP95: [],
        at: -Infinity,
      };
      this.tele.set(id, a);
    }
    a.n++;
    a.at = nowMs;
    a.fpsSum += t.fps;
    if (t.fps > 0) a.fpsMin = Math.min(a.fpsMin, t.fps);
    a.last = t;
    if (a.firstLoadMs === null && t.loadMs > 0) a.firstLoadMs = t.loadMs;
    a.errors += t.errors;
    a.stalls += t.stalls;
    a.stallMaxMs = Math.max(a.stallMaxMs, t.stallMaxMs);
    if (t.rttSamples > 0) {
      a.rttP50.push(t.rttP50Ms);
      a.rttP95.push(t.rttP95Ms);
      if (a.rttP50.length > 360) {
        a.rttP50.shift();
        a.rttP95.shift();
      }
    }
    return true;
  }

  telemetryOf(memberId: string): MemberTelemetrySummary | null {
    const a = this.tele.get(memberId);
    if (!a || !a.last) return null;
    const med = (v: number[]): number | null => {
      if (!v.length) return null;
      const s = [...v].sort((x, y) => x - y);
      return round1(s[Math.floor((s.length - 1) / 2)]!);
    };
    const worst = (v: number[]): number | null => (v.length ? round1(Math.max(...v)) : null);
    return {
      reports: a.n,
      fps: round1(a.fpsSum / a.n),
      fpsMin: Number.isFinite(a.fpsMin) ? round1(a.fpsMin) : null,
      frameP95Ms: round1(a.last.frameP95Ms),
      rttP50Ms: med(a.rttP50),
      rttP95Ms: worst(a.rttP95),
      jitterMs: round1(a.last.jitterMs),
      loadMs: a.firstLoadMs,
      errors: a.errors,
      stalls: a.stalls,
      stallMaxMs: a.stallMaxMs,
      device: a.last.device,
      browser: a.last.browser,
    };
  }

  // ---------------------------------------------------------------- view

  members(room: readonly MemberRoomState[]): SessionMemberView[] {
    return room.map((m) => {
      const id = this.memberId(m.sessionId);
      const st = this.memberStats.get(id)!;
      return {
        id,
        name: m.name,
        ready: m.ready,
        connected: m.connected,
        botControlled: m.botControlled,
        verified: m.verified,
        seat: m.seat,
        drops: st.drops,
        reconnects: st.reconnects,
        telemetry: this.telemetryOf(id),
      };
    });
  }
}

const round1 = (x: number): number => Math.round(x * 10) / 10;

/** The arena a random test match draws: seeded by the caller's `pick` (the room passes crypto.randomInt in production). */
export function drawArena(pick: (n: number) => number): string {
  return RUMBLE_ARENA_IDS[pick(RUMBLE_ARENA_IDS.length)]!;
}
