/**
 * City Rumble online wire protocol, version 1 (docs/CITY_RUMBLE_ONLINE.md section 4).
 *
 * Transport: one secure WebSocket per client (Colyseus room connection). Control messages are small objects (Colyseus
 * encodes them as MessagePack); game state travels as binary `deflate-raw(pack(...))` frames built ONCE per room and
 * sent to every client.
 *
 * The client sends INTENT ONLY: which direction is held, whether A is held, and which buttons were pressed. It never
 * sends a position, a hit, an elimination, a score, a result, a team or a seed; the validator below rejects anything
 * but the exact input shape. The server applies inputs to its own simulation at its next tick.
 */
import type { Dir, GameKind, MatchSettings, PlayerSetup, SimEvent } from '../sim';
import type { Patch } from './delta';
import type { PublicState } from './publicState';

export const NET_PROTOCOL = 1;
export const TICK_RATE = 60;

/** Message type names (Colyseus `type` strings). */
export const MSG = {
  // client -> server
  input: 'in',
  ping: 'ping',
  resync: 'resync',
  ready: 'ready',
  start: 'start',
  rematch: 'rematch',
  settings: 'settings',
  /** A preset quick signal (chat / ping / emote id from `SIGNALS`); never free text. */
  signal: 'sig',
  /** Opt-in beta telemetry (`TelemetryMsg`): only a founder-controlled test session reads it; every other room ignores it. */
  telemetry: 'tele',
  /** Optional match feedback (`FeedbackMsg`): like telemetry, only a founder-controlled test session reads it. */
  feedback: 'fdbk',
  // server -> client
  welcome: 'welcome',
  lobby: 'lobby',
  keyframe: 'kf',
  frames: 'fr',
  pong: 'pong',
  results: 'results',
  notice: 'notice',
  /** A relayed quick signal (`SignalInMsg`). */
  signalIn: 'sigr',
} as const;

// ---------------------------------------------------------------- client -> server

/** One-shot buttons as a bit mask (each is applied once, at the server's next tick). */
export const BUTTON = {
  place: 1, // A tap: generator
  special: 2, // B tap: the one deterministic context special
  detonate: 4, // A / B hold: remote detonator
} as const;
export const BUTTON_MASK = BUTTON.place | BUTTON.special | BUTTON.detonate;

const DIRS: readonly Dir[] = ['up', 'down', 'left', 'right'];

/**
 * The input message. Sent when the held state changes or a button is pressed (not every tick).
 *  s: sequence number (strictly increasing per connection; the server drops stale / duplicate ones)
 *  m: the held direction, or null
 *  h: A is held (QUICK HANDS lays on every tile while held)
 *  b: one-shot button mask (BUTTON)
 */
export interface InputMsg {
  s: number;
  m: Dir | null;
  h: boolean;
  b: number;
}

export type InputError = 'shape' | 'field' | 'range';

/** Strict validation of an untrusted input message: exact keys, exact types, bounded values. */
export function validateInput(
  raw: unknown,
): { ok: true; value: InputMsg } | { ok: false; error: InputError } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, error: 'shape' };
  const o = raw as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length !== 4 || !('s' in o && 'm' in o && 'h' in o && 'b' in o))
    return { ok: false, error: 'field' };
  const { s, m, h, b } = o;
  if (typeof s !== 'number' || !Number.isInteger(s) || s < 0 || s > 0x7fffffff)
    return { ok: false, error: 'range' };
  if (m !== null && !(typeof m === 'string' && (DIRS as readonly string[]).includes(m)))
    return { ok: false, error: 'range' };
  if (typeof h !== 'boolean') return { ok: false, error: 'range' };
  if (typeof b !== 'number' || !Number.isInteger(b) || b < 0 || (b & ~BUTTON_MASK) !== 0)
    return { ok: false, error: 'range' };
  return { ok: true, value: { s, m: m as Dir | null, h, b } };
}

export interface PingMsg {
  /** Client clock (ms) echoed back in the pong. */
  c: number;
}

export function validatePing(raw: unknown): PingMsg | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (Object.keys(o).length !== 1 || typeof o.c !== 'number' || !Number.isFinite(o.c)) return null;
  return { c: o.c };
}

// ---------------------------------------------------------------- server -> client

/** Everything a client needs to rebuild the match's static parts (config, arena) locally. Public only: no seed. */
export interface MatchDescriptor {
  protocol: number;
  matchId: string;
  arenaId: string;
  settings: Partial<MatchSettings> & { game: GameKind };
  /** One entry per seat, in seat order. Bots are labelled (`isBot`) and named as bots. */
  players: PlayerSetup[];
  /**
   * Seat -> outfit look id, only for players whose signed ticket says they own it. Purely cosmetic: never in the simulation or the
   * hash. Optional: absent when nobody wears one, and on older servers.
   */
  looks?: Record<number, string>;
  /** Server ticks per frames message. */
  sendEvery: number;
  /** A canonical hash of the public state is attached every this many ticks. */
  hashEvery: number;
}

export interface WelcomeMsg {
  descriptor: MatchDescriptor | null;
  /** Your seat in the match (null while in the lobby or as a spectator). */
  seat: number | null;
  /** Secret, single-use reconnection credential is handled by Colyseus (`reconnectionToken`); never logged. */
  roomCode: string;
}

/** Keyframe payload (binary): the whole public state at tick `t`. */
export interface KeyframePayload {
  t: number;
  s: PublicState;
}

/** One tick: [tick, patch-or-null, events-or-null]. Applied as `predict(replica); applyPatch(replica, patch)`. */
export type TickFrame = [number, Patch | null, SimEvent[] | null];

/** Frames payload (binary): consecutive ticks, plus an optional [tick, canonicalHash] desync check. */
export interface FramesPayload {
  f: TickFrame[];
  h?: [number, number];
}

export interface PongMsg {
  c: number;
  /** Server tick when the ping was handled. */
  t: number;
}

/** Server-trusted results, derived from the server's own simulation only. */
export interface ResultsMsg {
  matchId: string;
  tick: number;
  winnerSeat: number | null;
  winnerTeam: number | null;
  draw: boolean;
  /** Final state hash (lets every client confirm it saw the same match). */
  stateHash: number;
  /** Team matches: what the mode counts for each team (eliminations, or zone points), best first. */
  teamScores?: { team: number; score: number }[];
  players: {
    seat: number;
    name: string;
    isBot: boolean;
    team: number | null;
    placement: number;
    /**
     * The PERSONAL numbers (what a future ranking / XP / achievement layer reads). For a human seat they count only
     * time the HUMAN controlled the fighter: nothing a replacement bot did while they were away. For a server-bot seat
     * (`isBot`) they are the simulation's totals. The match outcome (winner, team score, Sudden Death, `placement`) is
     * decided by the simulation, which counts every credited kill, and is NOT affected by this split.
     */
    kills: number;
    deaths: number;
    assists: number;
    /**
     * Human seats only (all optional: absent on bots and on older servers). What the replacement bot did on this seat:
     * `kills + botKills` is the simulation's total for the seat.
     */
    botKills?: number;
    botDeaths?: number;
    botAssists?: number;
    /** Seconds a replacement bot controlled the seat. */
    autopilotSeconds?: number;
    /** Seconds the seat stood without any controller (the grace period, or the whole window under policy `idle`). */
    absentSeconds?: number;
    /** How many times the human's connection dropped during the match. */
    drops?: number;
    /** True when a bot (not the human) was in control when the match ended. */
    controlledByBotAtEnd?: boolean;
  }[];
}

// ---------------------------------------------------------------- lobby (rooms, codes, names)

/** Room codes: 6 characters, no 0 / O / 1 / I / L (easy to read aloud and to type). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
/** A room holds up to this many humans, and a match always has this many seats (bots fill the rest). */
export const MAX_HUMANS = 32;
export const MATCH_SEATS = 32;
/**
 * How long a public (matchmaking) room waits for more humans after the first one joined, in seconds (founder decision,
 * docs/DECISIONS.md PIS1): then it starts and bots fill the empty seats. It starts earlier when 32 humans are in. The server
 * default and the entry screen's wording share this one number; only the test-fast server mode may shorten it.
 */
export const PUBLIC_WAIT_SECONDS = 30;

const ROOM_CODE_RE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

/** Normalises what a player typed (case, spaces) and returns the code, or null if it cannot be one. */
export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return ROOM_CODE_RE.test(code) ? code : null;
}

/** WebSocket close codes (4000 range) the server uses for its own decisions. 4000-4003 and 4010 belong to Colyseus. */
export const CLOSE = {
  /** Too many invalid messages in a short time. */
  abuse: 4400,
  /** The client stopped reading (its unsent output grew past the limit), or the server is too busy to run its match. */
  overload: 4401,
  /** Nobody touched the lobby for a long time: the room was closed. */
  idle: 4402,
} as const;

export const PLAYER_NAME_MIN = 2;
export const PLAYER_NAME_MAX = 24;
const NAME_RE = /^[\p{L}\p{M}\p{N} _.'-]+$/u;
/** Characters that draw nothing (zero-width and soft hyphens, variation selectors, Hangul fillers, ...): an invisible name part. */
const INVISIBLE_RE = /\p{Default_Ignorable_Code_Point}/u;
const LATIN_RE = /\p{Script=Latin}/u;
/** Scripts whose letters are routinely used to imitate Latin ones (mixing them with Latin is how a name is spoofed). */
const LOOKALIKE_SCRIPT_RE = /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}\p{Script=Cherokee}]/u;

/**
 * A player display name (guest nickname): 2-24 characters (code points) of letters, digits, space and `_ . ' -`, trimmed,
 * NFKC-normalised (full-width and compatibility forms become plain ones), with runs of spaces collapsed and at least one
 * letter or digit. Control, zero-width, bidi-control and format characters, emoji and markup are not in the allowed set, so
 * they are rejected. A name may not mix Latin letters with Cyrillic / Greek / Armenian / Cherokee ones (look-alike spoofing),
 * and may not read as a server bot ("BOT ..." is how filler bots are labelled). Returns the cleaned name, or null.
 */
export function validatePlayerName(raw: unknown): string | null {
  return checkPlayerName(raw).name;
}

export type NameProblem =
  'type' | 'short' | 'long' | 'chars' | 'letters' | 'marks' | 'mixed-script' | 'bot-like' | 'reserved';

/** The same check with the reason it failed (the entry screen words it; the server only needs the verdict). */
export function checkPlayerName(
  raw: unknown,
): { name: string; problem: null } | { name: null; problem: NameProblem } {
  if (typeof raw !== 'string') return { name: null, problem: 'type' };
  if (raw.length > 128) return { name: null, problem: 'long' };
  const name = raw.normalize('NFKC').trim().replace(/ {2,}/g, ' ');
  const length = [...name].length;
  if (length < PLAYER_NAME_MIN) return { name: null, problem: 'short' };
  if (length > PLAYER_NAME_MAX) return { name: null, problem: 'long' };
  if (!NAME_RE.test(name) || INVISIBLE_RE.test(name)) return { name: null, problem: 'chars' };
  if (!/[\p{L}\p{N}]/u.test(name)) return { name: null, problem: 'letters' };
  if (/\p{M}{4,}/u.test(name)) return { name: null, problem: 'marks' }; // no stacked combining marks (Yoruba tone + dot-below needs 2)
  if (LATIN_RE.test(name) && LOOKALIKE_SCRIPT_RE.test(name)) return { name: null, problem: 'mixed-script' };
  if (looksLikeBot(name)) return { name: null, problem: 'bot-like' };
  if (looksReserved(name)) return { name: null, problem: 'reserved' };
  return { name, problem: null };
}

/** Look-alike letters (Cyrillic / Greek, a few full-width leftovers) folded onto the Latin letter they imitate. */
const CONFUSABLES: Record<string, string> = {
  '\u0430': 'a',
  '\u0432': 'b',
  '\u0435': 'e',
  '\u043e': 'o',
  '\u0440': 'p',
  '\u0441': 'c',
  '\u0443': 'y',
  '\u0445': 'x',
  '\u0456': 'i',
  '\u0458': 'j',
  '\u0455': 's',
  '\u043a': 'k',
  '\u043c': 'm',
  '\u043d': 'h',
  '\u0442': 't',
  '\u04bb': 'h',
  '\u03b1': 'a',
  '\u03b2': 'b',
  '\u03b5': 'e',
  '\u03b9': 'i',
  '\u03ba': 'k',
  '\u03bd': 'v',
  '\u03bf': 'o',
  '\u03c1': 'p',
  '\u03c4': 't',
  '\u03c5': 'u',
  '\u03c7': 'x',
  '\u0131': 'i',
  '\u0142': 'l',
};

/**
 * The comparison form of a name: case-folded, accents and marks removed, look-alike letters folded to Latin, separators
 * removed. Two names with the same skeleton read the same to a person ("Ada", "ADA", "Аda" with a Cyrillic A).
 */
export function nameSkeleton(name: string): string {
  const base = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  let out = '';
  for (const ch of base) out += CONFUSABLES[ch] ?? ch;
  return out.replace(/[ _.'-]/g, '');
}

/** True when a name reads as "BOT" or "BOT <something>" (also with look-alike letters or 0 for o): reserved for server bots. */
export function looksLikeBot(name: string): boolean {
  const key = nameSkeleton(name).replace(/0/g, 'o');
  const parts = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[ _.'-]+/);
  const first = parts.find((x) => x !== '') ?? '';
  const firstKey = [...first]
    .map((c) => CONFUSABLES[c] ?? c)
    .join('')
    .replace(/0/g, 'o');
  return key === 'bot' || firstKey === 'bot';
}

/**
 * QUICK PLAY mode (decision FU2S-C1): the player chooses Free-for-All or Team Rumble BEFORE matchmaking, and the server only
 * ever puts players who chose the same mode into the same public room (rooms are filtered by it). Free-for-All is the
 * Deathmatch ruleset, Team Rumble the Team ruleset. A public room's settings are the server's: nobody (not even the first
 * player in it) can change its mode, stage or friendly-fire switch.
 */
export type QuickMode = 'ffa' | 'team';
export const QUICK_MODES: readonly QuickMode[] = ['ffa', 'team'];
export const DEFAULT_QUICK_MODE: QuickMode = 'ffa';

export function parseQuickMode(raw: unknown): QuickMode | null {
  return raw === 'ffa' || raw === 'team' ? raw : null;
}

export const quickModeGame = (mode: QuickMode): RoomSettings['game'] =>
  mode === 'team' ? 'team' : 'deathmatch';
export const gameQuickMode = (game: RoomSettings['game']): QuickMode => (game === 'team' ? 'team' : 'ffa');

/**
 * The temporary guest session id a page makes for itself (random, kept in memory only, never stored): the server keys its
 * per-player limits on it, with a generous per-address ceiling as the backstop only (many phones share one carrier address).
 */
export const GUEST_ID_RE = /^[A-Za-z0-9_-]{16,43}$/;

/**
 * Refusals that are about the SERVER and not about the request (decision FU2S-C3), carried in an error message so every
 * client can show plain words and a retry time: `server_busy;retry=20;The servers are full ...`.
 *  - `server_busy`: capacity (rooms, running matches, connections, load): try again in `retry` seconds;
 *  - `rate_limited`: this player asked too often: wait `retry` seconds;
 *  - `room_unavailable`: the code does not name a room that can be joined (wrong, full, closed or already started: one
 *    answer for all of them, so a code cannot be probed).
 */
export type BusyCode = 'server_busy' | 'rate_limited' | 'room_unavailable';
export const BUSY_CODES: readonly BusyCode[] = ['server_busy', 'rate_limited', 'room_unavailable'];

export function encodeBusy(code: BusyCode, retryAfterSec: number, text: string): string {
  return `${code};retry=${Math.max(0, Math.ceil(retryAfterSec))};${text}`;
}

export function parseBusy(message: unknown): { code: BusyCode; retryAfterSec: number; text: string } | null {
  if (typeof message !== 'string') return null;
  const m = /(?:^|\b)(server_busy|rate_limited|room_unavailable);retry=(\d{1,5});(.*)$/s.exec(message);
  return m ? { code: m[1] as BusyCode, retryAfterSec: Number(m[2]), text: m[3]!.trim() } : null;
}

/**
 * Names that speak for the game or the server (decision FU2S-C4). A word of the first set anywhere in a name (as a whole word,
 * also spelled with look-alike letters, leet digits or spread over spaces: "Adm1n", "Аdmin" with a Cyrillic A, "A d m i n"),
 * or any of the second set as the WHOLE name, is refused. Trailing digits do not help ("Admin2"). Honest names that merely
 * contain such a word inside another ("Systemic", "Hostess", "Modupe") are fine.
 */
const RESERVED_ANYWHERE = new Set([
  'admin',
  'administrator',
  'sysadmin',
  'moderator',
  'system',
  'staff',
  'official',
  'support',
  'server',
  'gamemaster',
  'wahalateam',
  'teamwahala',
  'wahalastaff',
  'wahalaadmin',
  'wahalaofficial',
  'wahalasupport',
]);
const RESERVED_WHOLE = new Set([
  'mod',
  'mods',
  'host',
  'owner',
  'developer',
  'gm',
  'root',
  'wahala',
  'null',
  'undefined',
  'anonymous',
]);

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't' };

function reservedForms(skeleton: string): string[] {
  const stripped = skeleton.replace(/\d+$/, '');
  const leet = (x: string): string => x.replace(/[013457]/g, (c) => LEET[c]!);
  return [skeleton, stripped, leet(skeleton), leet(stripped)];
}

/** True when a name reads as the game, a moderator, the server or staff (see RESERVED_*). Used by `checkPlayerName`. */
export function looksReserved(name: string): boolean {
  const whole = nameSkeleton(name);
  if (reservedForms(whole).some((f) => RESERVED_WHOLE.has(f) || RESERVED_ANYWHERE.has(f))) return true;
  const tokens = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .split(/[ _.'-]+/)
    .filter((t) => t !== '');
  return tokens.some((t) => reservedForms(nameSkeleton(t)).some((f) => RESERVED_ANYWHERE.has(f)));
}

export type LobbyPhase = 'lobby' | 'countdown' | 'playing' | 'results';

/** Match settings a room is configured with (public: nothing secret in here). */
export interface RoomSettings {
  arenaId: string;
  game: 'survival' | 'deathmatch' | 'team';
  durationSec: number;
  botDifficulty: string;
  /**
   * Team Rumble only (ignored in the other modes): teammates' blasts hurt each other. Defaults to OFF, exactly like the
   * offline game (decisions WD2, TB1-TB4). Optional: older servers omit it, which means off.
   */
  friendlyFire?: boolean;
  /**
   * Team Rumble only (ignored in the other modes): how the teams are made (decision RC2). `rumble` = the 16 v 16 Team Deathmatch,
   * `squad` = SQUAD SKIRMISH (four squads of four, 16 fighters), `junction` = HOLD THE JUNCTION (4 v 4 for one zone, 8 fighters).
   * Optional: absent means `rumble`. The host of a private room picks it; the combat profile (same-target lockout) is never here:
   * only the server chooses it.
   */
  teamFormat?: 'rumble' | 'squad' | 'junction';
}

export interface LobbyMemberView {
  name: string;
  characterId: string;
  ready: boolean;
  isHost: boolean;
  /** Seat in the running / finished match; null before a match starts. */
  seat: number | null;
  /** False while a playing member's connection is down (their seat stands for the grace period, then a bot plays it). */
  connected: boolean;
  /**
   * Optional (older servers omit it): true while a replacement bot plays this member's seat, i.e. the connection is
   * down and the grace period is over. The UI can show "a bot is playing for X"; reconnecting clears it.
   */
  botControlled?: boolean;
  /**
   * Optional (guest-only servers omit it): the seat was admitted with a signed platform ticket, so `name` is the player's
   * platform nickname and `playerId` is real. A guest is never verified, whatever name they type.
   */
  verified?: boolean;
  /**
   * Only for a verified member: the immutable platform player id (an opaque random UUID, never a name). It is what the
   * client needs to mute / block / report that player through the platform API. Guests have none.
   */
  playerId?: string;
}

/**
 * Lobby state, sent to every client on each change (never carries session ids or reconnection tokens).
 * `you` is the receiving client's index in `members`, so it can tell which row is its own.
 */
/**
 * Present only in a founder-controlled TEST SESSION room (docs/ops/CONTROL_CENTRE.md): the host of the test, not a player, starts the
 * match, so the lobby shows who is still awaited. Counts only; no identity beyond what `members` already shows.
 */
export interface ControlledLobbyView {
  /** Humans the test is meant to have (the preset's human count, the founder included when they play). */
  target: number;
  /** Server bots that fill the rest when the test starts with exactly the target. */
  botsExpected: number;
  /** The preset's name ("Gameplay Test") or `Custom test`. */
  label: string;
  /** The server asks for a short, opt-in performance report from each player (`MSG.telemetry`). */
  telemetry: boolean;
}

export interface LobbyMsg {
  code: string;
  phase: LobbyPhase;
  private: boolean;
  members: LobbyMemberView[];
  settings: RoomSettings;
  /** Time left of the pre-match countdown when this message was sent, else null. */
  countdownMs: number | null;
  /** Time left before a public lobby starts by itself when this message was sent, else null. */
  autoStartMs: number | null;
  /** Seats the server fills with bots when the match starts. */
  botsToFill: number;
  /** The countdown is over but the server is at its match capacity: the match starts as soon as a slot is free. */
  waitingForSlot?: boolean;
  /** Set only in a controlled test session (see `ControlledLobbyView`). */
  controlled?: ControlledLobbyView;
  you: number | null;
}

/** A human-readable refusal or warning for one client (never needed to keep playing). */
export interface NoticeMsg {
  code: string;
  message: string;
}

/** Client -> server: toggle the ready mark. */
export interface ReadyMsg {
  ready: boolean;
}

export function validateReady(raw: unknown): ReadyMsg | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (Object.keys(o).length !== 1 || typeof o.ready !== 'boolean') return null;
  return { ready: o.ready };
}

/** `start` and `rematch` carry no payload: nothing, null or an empty object. */
export function validateEmptyMsg(raw: unknown): boolean {
  if (raw === undefined || raw === null) return true;
  return typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length === 0;
}

/** Client -> server (host only): change some of the room settings. Values are checked against the allowed sets by the room. */
export type SettingsMsg = Partial<RoomSettings>;

const SETTINGS_KEYS = [
  'arenaId',
  'game',
  'durationSec',
  'botDifficulty',
  'friendlyFire',
  'teamFormat',
] as const;

export function validateSettingsMsg(raw: unknown): SettingsMsg | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length === 0 || keys.length > SETTINGS_KEYS.length) return null;
  const out: SettingsMsg = {};
  for (const k of keys) {
    if (!(SETTINGS_KEYS as readonly string[]).includes(k)) return null;
  }
  if ('arenaId' in o) {
    if (typeof o.arenaId !== 'string' || o.arenaId.length < 1 || o.arenaId.length > 48) return null;
    out.arenaId = o.arenaId;
  }
  if ('game' in o) {
    if (o.game !== 'survival' && o.game !== 'deathmatch' && o.game !== 'team') return null;
    out.game = o.game;
  }
  if ('durationSec' in o) {
    if (typeof o.durationSec !== 'number' || !Number.isInteger(o.durationSec)) return null;
    if (o.durationSec < 1 || o.durationSec > 3600) return null;
    out.durationSec = o.durationSec;
  }
  if ('botDifficulty' in o) {
    if (typeof o.botDifficulty !== 'string' || o.botDifficulty.length < 1 || o.botDifficulty.length > 24)
      return null;
    out.botDifficulty = o.botDifficulty;
  }
  if ('friendlyFire' in o) {
    if (typeof o.friendlyFire !== 'boolean') return null;
    out.friendlyFire = o.friendlyFire;
  }
  if ('teamFormat' in o) {
    if (o.teamFormat !== 'rumble' && o.teamFormat !== 'squad' && o.teamFormat !== 'junction') return null;
    out.teamFormat = o.teamFormat;
  }
  return out;
}

// ---------------------------------------------------------------- quick signals (presets only; decision MP-SIG)

/**
 * The preset vocabulary a match may relay. COPIED as data from `player-platform/src/comms/catalogue.ts` (the platform owns
 * the catalogue; a test keeps the two lists identical). `where`: `lobby` = while the room waits (the party's gathering),
 * `match` = to everybody during a match, `team` = to teammates only during a Team match (and to nobody in Free-for-All).
 * There is NO free text in this protocol, and no message can carry anything but one of these ids.
 */
export const SIGNAL_DEFS: readonly {
  id: string;
  kind: 'chat' | 'ping' | 'emote';
  where: readonly ('lobby' | 'match' | 'team')[];
}[] = [
  { id: 'chat.ready', kind: 'chat', where: ['lobby', 'match', 'team'] },
  { id: 'chat.lets_go', kind: 'chat', where: ['lobby', 'match', 'team'] },
  { id: 'chat.wait', kind: 'chat', where: ['lobby'] },
  { id: 'chat.good_luck', kind: 'chat', where: ['lobby', 'match', 'team'] },
  { id: 'chat.nice', kind: 'chat', where: ['lobby', 'match', 'team'] },
  { id: 'chat.thanks', kind: 'chat', where: ['lobby', 'match', 'team'] },
  { id: 'chat.sorry', kind: 'chat', where: ['lobby', 'match', 'team'] },
  { id: 'chat.gg', kind: 'chat', where: ['lobby', 'match', 'team'] },
  { id: 'chat.rematch', kind: 'chat', where: ['lobby'] },
  { id: 'chat.help', kind: 'chat', where: ['team'] },
  { id: 'ping.attack', kind: 'ping', where: ['team'] },
  { id: 'ping.defend', kind: 'ping', where: ['team'] },
  { id: 'ping.danger', kind: 'ping', where: ['team'] },
  { id: 'ping.regroup', kind: 'ping', where: ['team'] },
  { id: 'ping.go_here', kind: 'ping', where: ['team'] },
  { id: 'ping.on_my_way', kind: 'ping', where: ['team'] },
  { id: 'emote.wave', kind: 'emote', where: ['lobby', 'match', 'team'] },
  { id: 'emote.cheer', kind: 'emote', where: ['lobby', 'match', 'team'] },
  { id: 'emote.laugh', kind: 'emote', where: ['lobby', 'match', 'team'] },
  { id: 'emote.shrug', kind: 'emote', where: ['lobby', 'match', 'team'] },
  { id: 'emote.salute', kind: 'emote', where: ['lobby', 'match', 'team'] },
];

export const SIGNAL_IDS: readonly string[] = SIGNAL_DEFS.map((d) => d.id);

/** Client -> server: exactly `{ id }`. */
export interface SignalMsg {
  id: string;
}

export function validateSignalMsg(raw: unknown): SignalMsg | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (Object.keys(o).length !== 1 || typeof o.id !== 'string' || !SIGNAL_IDS.includes(o.id)) return null;
  return { id: o.id };
}

/**
 * Server -> client: a relayed signal. `seat` is the SENDER's seat in the running match, or null while the room is a lobby
 * (then `name` identifies the sender). `x`, `y` are the sender's tile for a ping (the server attaches them; a client can never
 * send a position), else null. `tick` is the server tick (null in the lobby).
 */
export interface SignalInMsg {
  id: string;
  seat: number | null;
  name: string;
  x: number | null;
  y: number | null;
  tick: number | null;
}

// ---------------------------------------------------------------- opt-in beta telemetry (controlled test sessions only)

/** Device class a client reports about itself: coarse on purpose (no user agent string, no model, no address). */
export const TELEMETRY_DEVICES = ['phone', 'tablet', 'desktop', 'other'] as const;
export const TELEMETRY_BROWSERS = ['safari', 'chrome', 'firefox', 'edge', 'other'] as const;
/** At most one report every this many ms is read; the client sends one about every 10 s. */
export const TELEMETRY_MIN_INTERVAL_MS = 4000;
/** A frame at least this long counts as a main-thread stall. */
export const STALL_FRAME_MS = 100;

/**
 * Client -> server, only after the player ticked "share performance details with the test host" and only into a controlled test session.
 * Low frequency, small and bounded: the server clamps nothing it cannot validate (a bad report is counted and dropped).
 */
export interface TelemetryMsg {
  /** Average frames per second over the window, and the 95th-percentile frame time in ms. */
  fps: number;
  frameP95Ms: number;
  /** Round-trip time to the match server over the window: median, 95th percentile, jitter (mean absolute difference of neighbours), samples. */
  rttP50Ms: number;
  rttP95Ms: number;
  jitterMs: number;
  rttSamples: number;
  /** How long the match page took from the first request to the first frame, once (ms); 0 when unknown. */
  loadMs: number;
  /** Errors the page caught since the last report (counted, never sent). */
  errors: number;
  /** Frames that took `STALL_FRAME_MS` or longer in the window (the page's main thread stalled), and the longest of them in ms. */
  stalls: number;
  stallMaxMs: number;
  device: (typeof TELEMETRY_DEVICES)[number];
  browser: (typeof TELEMETRY_BROWSERS)[number];
}

const finite = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

export function validateTelemetry(raw: unknown): TelemetryMsg | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const keys = [
    'fps',
    'frameP95Ms',
    'rttP50Ms',
    'rttP95Ms',
    'jitterMs',
    'rttSamples',
    'loadMs',
    'errors',
    'stalls',
    'stallMaxMs',
    'device',
    'browser',
  ];
  if (Object.keys(o).length !== keys.length || !keys.every((k) => k in o)) return null;
  if (
    !finite(o.fps, 0, 1000) ||
    !finite(o.frameP95Ms, 0, 60_000) ||
    !finite(o.rttP50Ms, 0, 60_000) ||
    !finite(o.rttP95Ms, 0, 60_000) ||
    !finite(o.jitterMs, 0, 60_000) ||
    !finite(o.rttSamples, 0, 100_000) ||
    !finite(o.loadMs, 0, 600_000) ||
    !finite(o.errors, 0, 100_000) ||
    !finite(o.stalls, 0, 100_000) ||
    !finite(o.stallMaxMs, 0, 60_000)
  )
    return null;
  if (!(TELEMETRY_DEVICES as readonly unknown[]).includes(o.device)) return null;
  if (!(TELEMETRY_BROWSERS as readonly unknown[]).includes(o.browser)) return null;
  return {
    fps: o.fps,
    frameP95Ms: o.frameP95Ms,
    rttP50Ms: o.rttP50Ms,
    rttP95Ms: o.rttP95Ms,
    jitterMs: o.jitterMs,
    rttSamples: Math.round(o.rttSamples),
    loadMs: o.loadMs,
    errors: Math.round(o.errors),
    stalls: Math.round(o.stalls),
    stallMaxMs: o.stallMaxMs,
    device: o.device as TelemetryMsg['device'],
    browser: o.browser as TelemetryMsg['browser'],
  };
}

// ---------------------------------------------------------------- optional match feedback (controlled test sessions only)

export const FEEDBACK_SMOOTH = ['yes', 'some_lag', 'lot_of_lag'] as const;
export const FEEDBACK_COMMENT_MAX = 280;
export const FEEDBACK_MATCH_ID_MAX = 64;
/** A second feedback from the same player within this time is dropped; otherwise the latest one wins. */
export const FEEDBACK_MIN_INTERVAL_MS = 2000;

/** Client -> server, only from the results screen of a controlled test session, only when the player presses Send. */
export interface FeedbackMsg {
  /** The match it is about (`ResultsMsg.matchId`). The server links it to the match record and never stores the id in a report. */
  matchId: string;
  /** Overall, 1 (bad) to 5 (great). */
  rating: number;
  smooth: (typeof FEEDBACK_SMOOTH)[number];
  controlsOk: boolean;
  /** Plain text, may be empty. Untrusted: whoever renders it must escape it. */
  comment: string;
}

/** Plain one-line text: line breaks and tabs become spaces; control characters and bidirectional overrides are removed. */
export function cleanComment(text: string): string {
  return text
    .replace(/[\t\n\v\f\r\u0085\u2028\u2029]+/g, ' ')
    .replace(/[\p{Cc}\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/gu, '')
    .trim();
}

export function validateFeedback(raw: unknown): FeedbackMsg | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const keys = ['matchId', 'rating', 'smooth', 'controlsOk', 'comment'];
  if (Object.keys(o).length !== keys.length || !keys.every((k) => k in o)) return null;
  const { matchId, rating, smooth, controlsOk, comment } = o;
  if (typeof matchId !== 'string' || matchId.length < 1 || matchId.length > FEEDBACK_MATCH_ID_MAX)
    return null;
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) return null;
  if (!(FEEDBACK_SMOOTH as readonly unknown[]).includes(smooth)) return null;
  if (typeof controlsOk !== 'boolean') return null;
  if (typeof comment !== 'string' || comment.length > FEEDBACK_COMMENT_MAX) return null;
  return {
    matchId,
    rating,
    smooth: smooth as FeedbackMsg['smooth'],
    controlsOk,
    comment: cleanComment(comment),
  };
}
