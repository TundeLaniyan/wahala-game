/**
 * Validation of everything a client can put into room / join options, and the server's own runtime configuration.
 * Pure (no Colyseus import): unit-testable, and the single place where "what may a client ask for" is decided.
 */
import {
  CHARACTER_IDS,
  DIFFICULTIES,
  RUMBLE_ARENA_IDS,
  TEAM_MODE_PROFILE,
  parseCombatProfile,
} from '../../../src/sim';
import type { CharacterId, CombatProfile, Difficulty, TeamFormat } from '../../../src/sim';
import {
  DEFAULT_QUICK_MODE,
  GUEST_ID_RE,
  MATCH_SEATS,
  PUBLIC_WAIT_SECONDS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  parseQuickMode,
  quickModeGame,
  validatePlayerName,
} from '../../../src/net/protocol';
import type { QuickMode, RoomSettings } from '../../../src/net/protocol';
import { DEFAULT_LIMITS, UNLIMITED_LIMITS, loadLimits } from './limits';
import type { LimitsConfig } from './limits';

export type RumbleGameKind = RoomSettings['game'];

/** The team formats a private room's host may pick (Team Rumble only). */
export const TEAM_FORMAT_IDS: readonly TeamFormat[] = ['rumble', 'squad', 'junction'];
export const GAME_KINDS: readonly RumbleGameKind[] = ['survival', 'deathmatch', 'team'];
export const DEFAULT_ARENA_ID = 'rumbleOshodi';
export const DEFAULT_GAME: RumbleGameKind = 'deathmatch';
export const DEFAULT_DURATION_SEC = 300;
export const DEFAULT_DIFFICULTY: Difficulty = 'standard';
/** Match lengths players may pick. */
export const ALLOWED_DURATIONS: readonly number[] = [180, 300];

/** Server-side knobs. Production values by default; tests relax only what `fast` allows. */
export type DropPolicy = 'bot' | 'idle';
export const DROP_POLICIES: readonly DropPolicy[] = ['bot', 'idle'];

/**
 * The team-combat experiment a server may run (docs/TEAM_COMBAT_EXPERIMENT.md, decision TC7): the team FORMAT and the
 * recovery PROFILE of every Team Rumble this server builds. Chosen by the operator (`RUMBLE_TEAM_EXPERIMENT`), never by a
 * client: no room option, join option or settings message can carry it.
 */
export interface TeamExperiment {
  format: TeamFormat;
  profile: CombatProfile;
}

/**
 * The same-target lockout of SQUAD SKIRMISH and HOLD THE JUNCTION on this server (`RUMBLE_TEAM_LOCKOUT`, decision RC3): `balanced`
 * (the default: profile B with its shared control-free window) or `baseline` (the shipped lockout: the rollback, no client change
 * needed, because the profile travels in the match descriptor). A client can never send it, and no other mode reads it.
 */
export type TeamLockout = 'baseline' | 'balanced';
export const TEAM_LOCKOUTS: readonly TeamLockout[] = ['baseline', 'balanced'];
export const lockoutProfile = (l: TeamLockout): CombatProfile =>
  l === 'balanced' ? TEAM_MODE_PROFILE : 'baseline';

export function parseTeamLockout(raw: string | undefined): TeamLockout {
  const v = raw?.trim().toLowerCase();
  if (!v) return DEFAULT_TEAM_LOCKOUT;
  const known = TEAM_LOCKOUTS.find((l) => l === v);
  // a mistyped rollback must not silently keep the experimental rule
  if (!known) throw new Error(`RUMBLE_TEAM_LOCKOUT must be one of ${TEAM_LOCKOUTS.join(', ')}`);
  return known;
}
export const DEFAULT_TEAM_LOCKOUT: TeamLockout = 'balanced';

export interface RuntimeConfig {
  /** `RUMBLE_TEAM_LOCKOUT`: the lockout of the two team modes (`balanced` by default, `baseline` = rollback). */
  teamLockout: TeamLockout;
  /** `RUMBLE_TEAM_EXPERIMENT` ("squad", "junction:C", "rumble:B"); null = the shipped rules. Refused in production. */
  teamExperiment: TeamExperiment | null;
  /**
   * The reserved window, counted from the moment the drop is noticed: the human may take back THE SAME fighter until it
   * ends; then the seat belongs to a bot for the rest of the match.
   */
  reconnectSeconds: number;
  /**
   * Grace period after a human's connection drops mid-match (`RUMBLE_GRACE_SECONDS`, 0..60): the fighter just stands
   * where it is, no bot yet. After it, `dropPolicy` decides. A grace longer than the window simply means the bot only
   * arrives when the window ends.
   */
  graceSeconds: number;
  /**
   * What happens to a dropped seat once the grace period is over (`RUMBLE_DROP_POLICY`): `bot` = a bot plays the
   * fighter without pausing the match for anyone; `idle` = it keeps standing until the reconnection window ends (then a
   * bot takes it for good either way).
   */
  dropPolicy: DropPolicy;
  /**
   * Liveness of a connection (`RUMBLE_PING_INTERVAL_MS`, `RUMBLE_PING_MAX_RETRIES`): the transport pings every
   * `pingIntervalMs` and terminates a socket that missed `pingMaxRetries` pongs in a row. Colyseus' own default is 3 s x 2
   * (6 s), which a phone whose page stalls on the first frame of a big arena (or a busy test machine) can exceed; a
   * dropped socket is not a lost player (the reserved window brings them back), but a longer tolerance avoids needless
   * drops. A really dead connection is still noticed within `interval x retries` (default 12 s).
   */
  pingIntervalMs: number;
  pingMaxRetries: number;
  /** Pre-match countdown. */
  countdownMs: number;
  /**
   * Public lobbies start by themselves this long after the first human joins, and bots fill the empty seats (decision PIS1:
   * 30 s, `PUBLIC_WAIT_SECONDS`). Fixed by the server: a client's `autoStartSec` is only honoured in test-fast mode
   * (otherwise anybody could open a public room that starts at once or never).
   */
  defaultAutoStartSec: number;
  /**
   * Test-only (`RUMBLE_TEST_FAST=1`): also accept any integer `durationSec` in 5..300. Never enabled in production
   * paths: with it off, only `ALLOWED_DURATIONS` are accepted.
   */
  fast: boolean;
  /** Fixed simulation rate. */
  tickRate: number;
  /** Max simulation ticks run in one timer callback (the rest is dropped and counted). */
  maxCatchUpTicks: number;
  /** Capacity and abuse limits (decision FU2S-C3, `limits.ts`). */
  limits: LimitsConfig;
}

export const DEFAULT_GRACE_SECONDS = 5;
export const MAX_GRACE_SECONDS = 60;

export const DEFAULT_RUNTIME: RuntimeConfig = {
  teamLockout: DEFAULT_TEAM_LOCKOUT,
  teamExperiment: null,
  reconnectSeconds: 30,
  graceSeconds: DEFAULT_GRACE_SECONDS,
  dropPolicy: 'bot',
  pingIntervalMs: 3000,
  pingMaxRetries: 4,
  countdownMs: 3000,
  defaultAutoStartSec: PUBLIC_WAIT_SECONDS,
  fast: false,
  tickRate: 60,
  maxCatchUpTicks: 6,
  limits: DEFAULT_LIMITS,
};

function positiveNumber(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

/** `squad`, `junction:C`, `rumble:lockout20` ... (a bare profile such as `B` keeps the shipped 16 v 16); anything else = null. */
export function parseTeamExperiment(raw: string | undefined): TeamExperiment | null {
  const text = raw?.trim().toLowerCase();
  if (!text) return null;
  const [first = '', second] = text.split(':');
  const format = (['rumble', 'squad', 'junction'] as const).find((f) => f === first);
  const profile = parseCombatProfile(second ?? (format ? undefined : first));
  if (!format && !profile) return null;
  if (second !== undefined && !profile) return null;
  return { format: format ?? 'rumble', profile: profile ?? 'baseline' };
}

function parseDropPolicy(raw: string | undefined): DropPolicy {
  const v = raw?.trim().toLowerCase();
  return (DROP_POLICIES as readonly (string | undefined)[]).includes(v)
    ? (v as DropPolicy)
    : DEFAULT_RUNTIME.dropPolicy;
}

/**
 * Reads `RUMBLE_RECONNECT_SECONDS`, `RUMBLE_GRACE_SECONDS` (0..60), `RUMBLE_DROP_POLICY` (`bot` | `idle`),
 * `RUMBLE_TEST_FAST` and (only with fast mode) `RUMBLE_COUNTDOWN_MS` / `RUMBLE_AUTOSTART_SEC`.
 * Invalid values fall back to the defaults.
 */
export function loadRuntimeConfig(env: Record<string, string | undefined> = process.env): RuntimeConfig {
  const fast = env.RUMBLE_TEST_FAST === '1';
  const teamExperiment = parseTeamExperiment(env.RUMBLE_TEAM_EXPERIMENT);
  // the test-only mode must be impossible in production: refuse here, at configuration time, not only at server start
  assertProductionSafe({ ...DEFAULT_RUNTIME, fast, teamExperiment }, env.NODE_ENV !== 'production');
  return {
    ...DEFAULT_RUNTIME,
    fast,
    teamExperiment,
    teamLockout: parseTeamLockout(env.RUMBLE_TEAM_LOCKOUT),
    reconnectSeconds: positiveNumber(
      env.RUMBLE_RECONNECT_SECONDS,
      DEFAULT_RUNTIME.reconnectSeconds,
      fast ? 0.1 : 1,
      3600,
    ),
    graceSeconds: positiveNumber(env.RUMBLE_GRACE_SECONDS, DEFAULT_GRACE_SECONDS, 0, MAX_GRACE_SECONDS),
    pingIntervalMs: Math.round(
      positiveNumber(env.RUMBLE_PING_INTERVAL_MS, DEFAULT_RUNTIME.pingIntervalMs, 500, 30_000),
    ),
    pingMaxRetries: Math.round(
      positiveNumber(env.RUMBLE_PING_MAX_RETRIES, DEFAULT_RUNTIME.pingMaxRetries, 1, 20),
    ),
    dropPolicy: parseDropPolicy(env.RUMBLE_DROP_POLICY),
    countdownMs: fast
      ? positiveNumber(env.RUMBLE_COUNTDOWN_MS, DEFAULT_RUNTIME.countdownMs, 0, 60_000)
      : 3000,
    defaultAutoStartSec: fast
      ? positiveNumber(env.RUMBLE_AUTOSTART_SEC, DEFAULT_RUNTIME.defaultAutoStartSec, 0, 600)
      : DEFAULT_RUNTIME.defaultAutoStartSec,
    // RUMBLE_LIMITS=off (load / soak harnesses driving many rooms from one address) exists only in the test-fast mode,
    // which production refuses above: there is no way to switch the limits off on a production server
    limits: fast && env.RUMBLE_LIMITS === 'off' ? UNLIMITED_LIMITS : loadLimits(env),
  };
}

/**
 * Refuses a configuration that must never run in production (decision FU2S-C4): the test-only fast mode (short countdown,
 * odd match lengths, a client-chosen public wait). `development` is `NODE_ENV !== 'production'`.
 */
export function assertProductionSafe(runtime: RuntimeConfig, development: boolean): void {
  if (!development && runtime.fast)
    throw new Error(
      'RUMBLE_TEST_FAST is a test-only mode and cannot run with NODE_ENV=production: unset it (startup refused)',
    );
  if (!development && runtime.teamExperiment)
    throw new Error(
      'RUMBLE_TEAM_EXPERIMENT is a test-only experiment and cannot run with NODE_ENV=production: unset it (startup refused)',
    );
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

function asRecord(raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

const isUnset = (v: unknown): boolean => v === undefined || v === null;

export function isValidDuration(sec: unknown, rt: RuntimeConfig): sec is number {
  if (typeof sec !== 'number' || !Number.isInteger(sec)) return false;
  return ALLOWED_DURATIONS.includes(sec) || (rt.fast && sec >= 5 && sec <= 300);
}

/** Validates a (possibly partial) settings patch against the allowed values. Unknown / mistyped values are errors. */
export function parseSettingsPatch(raw: unknown, rt: RuntimeConfig): Parsed<Partial<RoomSettings>> {
  const o = asRecord(raw);
  const out: Partial<RoomSettings> = {};
  if (!isUnset(o.arenaId)) {
    if (typeof o.arenaId !== 'string' || !RUMBLE_ARENA_IDS.includes(o.arenaId)) return fail('unknown arena');
    out.arenaId = o.arenaId;
  }
  if (!isUnset(o.game)) {
    if (typeof o.game !== 'string' || !(GAME_KINDS as readonly string[]).includes(o.game)) {
      return fail('unknown game mode');
    }
    out.game = o.game as RumbleGameKind;
  }
  if (!isUnset(o.durationSec)) {
    if (!isValidDuration(o.durationSec, rt)) return fail('invalid duration');
    out.durationSec = o.durationSec;
  }
  if (!isUnset(o.botDifficulty)) {
    if (
      typeof o.botDifficulty !== 'string' ||
      !(DIFFICULTIES as readonly string[]).includes(o.botDifficulty)
    ) {
      return fail('unknown bot difficulty');
    }
    out.botDifficulty = o.botDifficulty;
  }
  if (!isUnset(o.friendlyFire)) {
    if (typeof o.friendlyFire !== 'boolean') return fail('friendlyFire must be a boolean');
    out.friendlyFire = o.friendlyFire;
  }
  if (!isUnset(o.teamFormat)) {
    if (typeof o.teamFormat !== 'string' || !(TEAM_FORMAT_IDS as readonly string[]).includes(o.teamFormat))
      return fail('unknown team format');
    out.teamFormat = o.teamFormat as TeamFormat;
  }
  return { ok: true, value: out };
}

export function defaultSettings(): RoomSettings {
  return {
    arenaId: DEFAULT_ARENA_ID,
    game: DEFAULT_GAME,
    durationSec: DEFAULT_DURATION_SEC,
    botDifficulty: DEFAULT_DIFFICULTY,
    friendlyFire: false,
  };
}

/** Settings with no leftover: a team format only exists in a Team match, and the 16 v 16 is the absence of one. */
export function normalizeSettings(s: RoomSettings): RoomSettings {
  // Squad and Junction have no friendly fire: a value left over from Team Deathmatch must not follow the host into them
  if (s.game === 'team' && s.teamFormat && s.teamFormat !== 'rumble') return { ...s, friendlyFire: false };
  const { teamFormat: _dropped, ...rest } = s;
  return rest;
}

export interface RoomOptions {
  private: boolean;
  settings: RoomSettings;
  autoStartSec: number;
  /** Public rooms only: the QUICK PLAY mode the room was opened for (rooms are matched by it). */
  mode: QuickMode;
}

/** Options of the player who creates a room: `{ private?, arenaId?, game?, durationSec?, botDifficulty?, friendlyFire?, autoStartSec? }`. */
export function parseRoomOptions(raw: unknown, rt: RuntimeConfig): Parsed<RoomOptions> {
  const o = asRecord(raw);
  let isPrivate = false;
  if (!isUnset(o.private)) {
    if (typeof o.private !== 'boolean') return fail('private must be a boolean');
    isPrivate = o.private;
  }
  const patch = parseSettingsPatch(o, rt);
  if (!patch.ok) return patch;
  let mode: QuickMode = DEFAULT_QUICK_MODE;
  if (!isUnset(o.mode)) {
    const m = parseQuickMode(o.mode);
    if (m === null) return fail('unknown mode');
    mode = m;
  }
  let autoStartSec = rt.defaultAutoStartSec;
  if (!isUnset(o.autoStartSec)) {
    const v = o.autoStartSec;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 600) return fail('invalid autoStartSec');
    // the public wait is the server's rule (30 s): a client's value only counts in the test-only fast mode
    if (rt.fast) autoStartSec = v;
  }
  // A PUBLIC room's settings are the server's: only its QUICK PLAY mode comes from the player (FFA = Deathmatch, Team =
  // Team Rumble; friendly fire off like offline), the stage, length and bot level are the defaults, and nobody in the room
  // can change them. The test-only fast mode keeps honouring a client's values so tests can shorten matches.
  const settings: RoomSettings =
    isPrivate || rt.fast
      ? { ...defaultSettings(), ...patch.value }
      : { ...defaultSettings(), game: quickModeGame(mode) };
  if (!isPrivate && rt.fast && isUnset(o.game)) settings.game = quickModeGame(mode);
  return {
    ok: true,
    value: { private: isPrivate, settings: normalizeSettings(settings), autoStartSec, mode },
  };
}

/** A guest session id (`gid`) sent by the client, when well formed. */
export function parseGuestId(raw: unknown): string | null {
  return typeof raw === 'string' && GUEST_ID_RE.test(raw) ? raw : null;
}

export interface JoinOptions {
  name: string;
  characterId: CharacterId;
}

/** Options of a joining player: `{ name, characterId? }`. A bad name is rejected; an unknown character falls back. */
export function parseJoinOptions(raw: unknown): Parsed<JoinOptions> {
  const o = asRecord(raw);
  const name = validatePlayerName(o.name);
  if (name === null) return fail("invalid name (2-24 letters, digits, spaces, _ . ' -)");
  const characterId = (CHARACTER_IDS as readonly string[]).includes(o.characterId as string)
    ? (o.characterId as CharacterId)
    : CHARACTER_IDS[0]!;
  return { ok: true, value: { name, characterId } };
}

/** Random room code generator; `random(n)` returns an integer in [0, n) (crypto.randomInt in production). */
export function makeRoomCode(random: (maxExclusive: number) => number): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[random(ROOM_CODE_ALPHABET.length)]!;
  return code;
}

export { MATCH_SEATS };
