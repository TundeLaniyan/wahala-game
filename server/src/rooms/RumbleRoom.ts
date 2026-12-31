/**
 * The Colyseus room of one City Rumble lobby + match.
 *
 * Colyseus is used for what it is good at: matchmaking, room codes, WebSocket sessions, reconnection tokens and room
 * lifetime. There is NO Colyseus state: game state travels only as our binary frames (`MSG.keyframe` / `MSG.frames`,
 * `deflate-raw(pack(...))`, compressed once per message for everybody). Control messages are small plain objects.
 * The authoritative simulation is `RumbleMatch`, stepped by our own fixed 60 Hz `TickLoop` (not Colyseus' patch rate).
 *
 * What a client may send is exactly: input (`in`), `ping`, `resync`, `ready`, `start` / `rematch` / `settings` (host
 * only). Anything else is counted and ignored; a client that sends too many invalid messages is disconnected.
 */
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { CloseCode, ErrorCode, Room, ServerError, matchMaker } from '@colyseus/core';
import type { Client } from '@colyseus/core';
import { pack } from '../../../src/net/pack';
import {
  CLOSE,
  MATCH_SEATS,
  MAX_HUMANS,
  MSG,
  SIGNAL_DEFS,
  encodeBusy,
  gameQuickMode,
  parseQuickMode,
} from '../../../src/net/protocol';
import type {
  NoticeMsg,
  PongMsg,
  ResultsMsg,
  RoomSettings,
  SignalInMsg,
  WelcomeMsg,
} from '../../../src/net/protocol';
import {
  validateTelemetry,
  validateFeedback,
  validatePlayerName,
  validateSignalMsg,
  validateEmptyMsg,
  validateInput,
  validatePing,
  validateReady,
  validateSettingsMsg,
} from '../../../src/net/protocol';
import { BusyError } from '../core/guard';
import type { Guard, Who } from '../core/guard';
import { Lobby } from '../core/Lobby';
import type { LobbyResult } from '../core/Lobby';
import type { PlatformLink } from '../core/platform';
import type { Verified } from '../core/platform';
import { RoomMetrics } from '../core/metrics';
import type { MetricsRegistry, RoomMetricsSnapshot } from '../core/metrics';
import {
  DEFAULT_RUNTIME,
  makeRoomCode,
  parseGuestId,
  parseJoinOptions,
  parseRoomOptions,
  lockoutProfile,
  parseSettingsPatch,
} from '../core/options';
import type { RuntimeConfig, TeamExperiment } from '../core/options';
import { RumbleMatch } from '../core/RumbleMatch';
import type { SeatSpec } from '../core/RumbleMatch';
import { TEAM_FORMATS } from '../../../src/sim';
import { TickLoop } from '../core/TickLoop';
import { matchSourceOf } from '../core/matchSource';
import type { MatchSource } from '../core/matchSource';
import type { TestRegistry } from '../core/testRegistry';
import { drawArena, evaluateStart, outcomeOf } from '../core/testSession';
import type { QuickMatchConfig, QuickRoomView } from '../core/quickMatch';
import { DEFAULT_DIFFICULTY } from '../core/options';
import type {
  MatchRecord,
  SessionMemberView,
  StartDecision,
  StartOptions,
  TestSession,
  TestSessionConfig,
} from '../core/testSession';

/** More than this many invalid messages inside the window gets the client disconnected. */
export const INVALID_LIMIT = 20;
export const INVALID_WINDOW_MS = 10_000;
/** A client may ask for a fresh keyframe at most this often. */
export const RESYNC_MIN_INTERVAL_MS = 1000;
/** Hard backstop on any client's message rate (a real client sends inputs on change plus one ping a second). */
/**
 * Colyseus' own per-second cut-off (it force-closes the socket). Only a last-resort backstop: an honest mobile client
 * can deliver several seconds of queued messages at once after a TCP stall (measured: 9 of 32 clients were cut off at
 * 120/s on the bad-mobile profile). Real flood control is the sustained-rate check below.
 */
const MAX_MESSAGES_PER_SECOND = 1000;
/** Flooding = more than this many messages over FLOOD_WINDOW_MS (an average of 120/s; an honest client sends <= ~31/s). */
export const FLOOD_LIMIT = 600;
export const FLOOD_WINDOW_MS = 5000;
/** A finished match keeps its room this long waiting for a rematch. */
const RESULTS_LINGER_MS = 10 * 60 * 1000;
const CODE_ATTEMPTS = 64;
/** Preset signals: a burst of this many, then one per `SIGNAL_REFILL_MS` (excess is dropped, never punished). */
export const SIGNAL_BURST = 4;
export const SIGNAL_REFILL_MS = 1000;
/** How long the platform's answer about who may hear whom is trusted before it is asked again. */
export const FILTER_REFRESH_MS = 30_000;

interface Peer {
  client: Client;
  who: Who;
  seat: number | null;
  bytesOut: number;
  messagesIn: number;
  invalid: number;
  invalidAt: number[];
  lastResyncAt: number;
  kicked: boolean;
  /** Preset-signal rate limit (token bucket). */
  signalTokens: number;
  signalAt: number;
  /** Sustained-rate flood detection: messages since `floodSince`. */
  floodCount: number;
  floodSince: number;
}

export interface RoomDeps {
  runtime: RuntimeConfig;
  metrics: MetricsRegistry;
  /** Admission control of this process (capacity, budget, per-client limits). */
  guard: Guard;
  /** The optional link to the player platform (tickets are verified before the room sees a join; results are reported from here). */
  platform?: PlatformLink;
  /** Room codes currently in use by this process (checked before the matchmaker's own lookup). */
  usedCodes: Set<string>;
  /** The founder-controlled test session, when the control plane is enabled (docs/ops/CONTROL_CENTRE.md). */
  tests?: TestRegistry;
  /** QUICK MATCH (docs/ops/HOSTED_QUICK_MATCH.md): the casual room the server itself opens for guests. Absent / disabled = no such room. */
  quick?: QuickMatchConfig;
  log?: (message: string) => void;
}

/** What the control plane sees of the test room: everything it needs, nothing secret about a player. */
export interface TestRoomView {
  id: string;
  createdAt: string;
  config: TestSessionConfig;
  phase: string;
  roomCode: string;
  countdownMs: number | null;
  waitingForSlot: boolean;
  members: SessionMemberView[];
  counts: {
    target: number;
    connected: number;
    ready: number;
    inRoom: number;
    extra: number;
    botsExpected: number;
    botsIfStartedNow: number;
    disconnected: number;
  };
  start: { strict: StartDecision; fewer: StartDecision };
  running: MatchRecord | null;
  matches: MatchRecord[];
  telemetryRejected: number;
  room: RoomMetricsSnapshot;
}

/** What logs and metrics call a room: the first 8 hex digits of the code's SHA-256 (the code itself is a secret). */
export const roomTag = (code: string): string => createHash('sha256').update(code).digest('hex').slice(0, 8);

/** Who asked, as the matchmaking wrapper stamped it into the options (`_who`); a call with none is server-internal. */
export function whoOf(options: unknown): Who {
  const o = (typeof options === 'object' && options !== null ? options : {}) as {
    _who?: { ip?: unknown; gid?: unknown };
  };
  const w = o._who;
  if (!w || typeof w.ip !== 'string') return { ip: 'internal', gid: null, internal: true };
  return { ip: w.ip, gid: parseGuestId(w.gid) };
}

/**
 * A seat admitted with a verified ticket shows the PLATFORM nickname whatever name the client typed (identity is separate from the
 * editable display name), so that is the name the join options are validated with. Guests: unchanged.
 */
export function withVerifiedName(options: unknown): unknown {
  const o = typeof options === 'object' && options !== null ? (options as Record<string, unknown>) : null;
  const acct = o?._acct as { name?: unknown } | undefined;
  return o && acct && typeof acct.name === 'string' ? { ...o, name: acct.name } : options;
}

/** A guard refusal becomes the error the client's SDK throws (HTTP 503 / 429, the message carries code + retry time). */
export function toServerError(e: unknown): unknown {
  if (e instanceof BusyError)
    return new ServerError(
      e.busy === 'rate_limited' ? 429 : 503,
      encodeBusy(e.busy, e.retryAfterSec, e.message),
    );
  return e;
}

/** Only an unexpected drop may reconnect: our own kicks, consented leaves and server shutdown (4000 range) may not. */
export function isReconnectableClose(code: number | undefined): boolean {
  if (code === undefined) return true;
  if (code === CloseCode.MAY_TRY_RECONNECT) return true;
  return !(code >= 4000 && code <= 4999);
}

export class RumbleRoom extends Room {
  /** Replaced per server by `createRumbleRoomClass`. */
  protected deps: RoomDeps | null = null;

  private rt: RuntimeConfig = DEFAULT_RUNTIME;
  private code = '';
  private lobby!: Lobby;
  private match: RumbleMatch | null = null;
  private loop: TickLoop | null = null;
  private readonly peers = new Map<string, Peer>();
  private readonly metrics = new RoomMetrics();
  private housekeeping: NodeJS.Timeout | null = null;
  private lingerTimer: NodeJS.Timeout | null = null;
  private lastResults: ResultsMsg | null = null;
  /** The latest deflated keyframe, shared by every peer that needs one on the same tick. */
  private keyframeCache: { matchId: string; tick: number; bytes: Uint8Array } | null = null;
  private matchCount = 0;
  private disposed = false;
  /** Short hash of the room code: what logs and metrics call the room (a code is a secret for a private room). */
  private tag = '';
  private isPublic = false;
  /** Last time a person did something in the lobby (not a ping, not a game input). */
  private lastActivityAt = performance.now();
  private slotNoticeAt = -Infinity;
  private guardStarted = false;
  /** Makes a platform match id unique per ROOM instance (room codes are reused over time; the platform's first report wins). */
  private readonly nonce = randomBytes(4).toString('hex');
  private matchStartedAt = '';
  /** Who may receive whose preset signals, from the platform's filter (verified senders only), refreshed every 30 s. */
  private filterCache = new Map<string, { senderAllowed: boolean; recipients: Set<string> }>();
  private filterAt = -Infinity;
  /** Set only in a founder-controlled test session. */
  private session: TestSession | null = null;
  /** A casual QUICK MATCH room, opened by this server's own manager (never by a client, never by the control plane). */
  private quick: QuickMatchConfig | null = null;
  private pendingStart: {
    override: { allowFewer: boolean; allowUnready: boolean };
    arena: string;
    random: boolean;
  } | null = null;

  /** Validates join options before a seat is reserved (and before an empty room could be created for nothing). */
  static override async onAuth(_token: string, options: unknown): Promise<unknown> {
    const parsed = parseJoinOptions(withVerifiedName(options));
    if (!parsed.ok) throw new ServerError(ErrorCode.APPLICATION_ERROR, parsed.error);
    return parsed.value;
  }

  // ---------------------------------------------------------------- lifecycle

  override async onCreate(options: unknown): Promise<void> {
    const deps = this.deps;
    if (!deps) throw new ServerError(ErrorCode.APPLICATION_ERROR, 'room is not configured');
    this.rt = deps.runtime;
    const parsed = parseRoomOptions(options, this.rt);
    if (!parsed.ok) throw new ServerError(ErrorCode.APPLICATION_ERROR, parsed.error);
    const opts = parsed.value;

    const who = whoOf(options);
    this.code = await this.pickCode(deps);
    this.roomId = this.code;
    this.tag = roomTag(this.code);
    try {
      deps.guard.roomCreating(this.code, who);
    } catch (e) {
      deps.usedCodes.delete(this.code);
      throw toServerError(e);
    }
    this.guardStarted = true;
    this.isPublic = !opts.private;
    this.lastActivityAt = performance.now();
    this.maxClients = MAX_HUMANS;
    this.autoDispose = true;
    this.patchRate = null; // no Colyseus state: nothing to patch
    this.maxMessagesPerSecond = MAX_MESSAGES_PER_SECOND;
    if (opts.private) await this.setPrivate(true);
    // the QUICK PLAY mode is what public rooms are matched on (`filterBy`); the room's own metadata carries it
    await this.setMetadata({ mode: opts.mode });

    // a casual QUICK MATCH room: only the server's own manager can ask for one (`_quick` is stripped from every client's options and
    // the call must carry no `_who`). It is reachable like a private room (by its code, with a platform ticket, nothing else) but behaves
    // like a public lobby: nobody hosts it, its settings are the server's, it starts by itself and closes after the results.
    const quick = this.quickConfigFor(options);
    this.quick = quick;
    this.lobby = new Lobby(
      {
        maxHumans: quick ? quick.maxHumans : MAX_HUMANS,
        seats: MATCH_SEATS,
        isPrivate: quick ? false : opts.private,
        autoStartMs: quick ? quick.fillSec * 1000 : opts.autoStartSec * 1000,
        countdownMs: this.rt.countdownMs,
        settings: quick
          ? {
              ...opts.settings,
              game: 'deathmatch',
              durationSec: quick.durationSec,
              friendlyFire: false,
              botDifficulty: DEFAULT_DIFFICULTY,
            }
          : opts.settings,
      },
      () => performance.now(),
    );
    // an empty casual lobby stays open for the next player; once somebody has joined it follows the usual rule (it goes when the last leaves)
    if (quick) this.autoDispose = false;
    this.attachTestSession(options);
    this.registerMessages();
    this.housekeeping = setInterval(() => this.lobbyTick(), 50);
    deps.metrics.register(this.code, () => this.snapshot());
    deps.log?.(`room ${this.tag} created (${opts.private ? 'private' : `public ${opts.mode}`})`);
  }

  private async pickCode(deps: RoomDeps): Promise<string> {
    for (let i = 0; i < CODE_ATTEMPTS; i++) {
      const code = makeRoomCode((n) => randomInt(n));
      if (deps.usedCodes.has(code)) continue;
      deps.usedCodes.add(code); // reserved synchronously: two rooms created at once cannot pick the same code
      if (matchMaker.getLocalRoomById(code) === undefined && !(await matchMaker.getRoomById(code)))
        return code;
      deps.usedCodes.delete(code);
    }
    throw new ServerError(ErrorCode.APPLICATION_ERROR, 'could not allocate a room code');
  }

  private quickConfigFor(options: unknown): QuickMatchConfig | null {
    const q = this.deps?.quick;
    if (!q?.enabled) return null;
    const flag = (options as { _quick?: unknown } | null)?._quick;
    return flag === true && whoOf(options).internal ? q : null;
  }

  /** What the QUICK MATCH manager sees of this room (null for every other room). */
  quickView(): QuickRoomView | null {
    if (!this.quick || this.disposed) return null;
    const phase = this.lobby.phase;
    return {
      code: this.code,
      phase: phase === 'lobby' || phase === 'countdown' || phase === 'playing' ? phase : 'results',
      humans: this.lobby.humanCount,
      maxHumans: this.quick.maxHumans,
    };
  }

  /** The manager closes an EMPTY casual lobby (an organised test opened, or the feature was switched off). */
  quickCloseIfEmpty(): void {
    if (this.quick && this.lobby.humanCount === 0 && this.lobby.phase === 'lobby') void this.disconnect();
  }

  /**
   * A room opened by the control plane is the founder's test room. Only a server-internal creation can say so (`_test` is stripped from every
   * client's options and the call must carry no `_who`), and only for the session id the registry itself issued.
   */
  private attachTestSession(options: unknown): void {
    const id = (options as { _test?: unknown } | null)?._test;
    if (typeof id !== 'string' || !whoOf(options).internal) return;
    const session = this.deps?.tests?.claim(id, this.code) ?? null;
    if (!session) throw new ServerError(ErrorCode.APPLICATION_ERROR, 'no such test session');
    this.session = session;
    // the room outlives its players (everybody may leave and come back): only the founder's `close` ends a test room
    this.autoDispose = false;
    this.applyTestConfig(session.config);
    this.deps?.guard.setExclusive(this.code);
  }

  private applyTestConfig(c: TestSessionConfig): void {
    this.lobby.configureControlled(
      { humans: c.humans, bots: c.bots, label: c.label, telemetry: true },
      {
        arenaId: c.arena === 'random' ? this.lobby.settings.arenaId : c.arena,
        game: c.mode,
        durationSec: c.durationSec,
        botDifficulty: c.difficulty,
        friendlyFire: c.friendlyFire,
      },
    );
  }

  override onJoin(client: Client, options: unknown): void {
    const parsed = parseJoinOptions(withVerifiedName(options));
    if (!parsed.ok) throw new ServerError(ErrorCode.APPLICATION_ERROR, parsed.error);
    // a public room only takes players who asked for ITS mode (the matchmaker already filters; this is the backstop)
    const wanted = parseQuickMode((options as { mode?: unknown } | null)?.mode);
    if (this.isPublic && wanted !== null && wanted !== gameQuickMode(this.lobby.settings.game))
      throw new ServerError(ErrorCode.APPLICATION_ERROR, 'wrong mode for this room');
    const who = whoOf(options);
    try {
      this.deps?.guard.connectionOpened(who);
    } catch (e) {
      throw toServerError(e);
    }
    // `_acct` is stamped by the matchmaking wrapper after it verified a ticket (clients cannot send `_` options): the seat then
    // belongs to that platform player and shows the platform nickname; no ticket = a guest with the name they typed
    const acct = ((options as { _acct?: Verified } | null)?._acct ?? null) as Verified | null;
    const name = acct ? validatePlayerName(acct.name) : parsed.value.name;
    if (name === null) {
      this.deps?.guard.connectionClosed(who);
      throw new ServerError(ErrorCode.APPLICATION_ERROR, 'invalid ticket');
    }
    const joined = this.lobby.join(client.sessionId, {
      name,
      characterId: parsed.value.characterId,
      accountId: acct?.sub ?? null,
      look: acct?.look?.fighter === parsed.value.characterId ? acct.look.id : null,
      restricted: acct?.restricted ?? false,
    });
    if (!joined.ok) {
      this.deps?.guard.connectionClosed(who);
      throw new ServerError(ErrorCode.APPLICATION_ERROR, joined.message);
    }
    this.touch();
    if (this.quick) this.autoDispose = true;
    if (this.session) this.session.record('member_joined', this.session.memberId(client.sessionId));
    this.peers.set(client.sessionId, {
      client,
      who,
      seat: null,
      bytesOut: 0,
      messagesIn: 0,
      invalid: 0,
      invalidAt: [],
      floodCount: 0,
      floodSince: performance.now(),
      lastResyncAt: -Infinity,
      kicked: false,
      signalTokens: SIGNAL_BURST,
      signalAt: performance.now(),
    });
    this.sendWelcome(this.peers.get(client.sessionId)!);
    this.broadcastLobby();
  }

  /**
   * An unexpected drop (0.18: `onDrop`). The fighter stands for `graceSeconds`, then (policy `bot`) a bot plays it
   * without pausing the match, while we hold the seat for `reconnectSeconds` from now for the human to come back.
   */
  override async onDrop(client: Client, code?: number): Promise<void> {
    const peer = this.peers.get(client.sessionId);
    const match = this.match;
    if (!peer || peer.kicked || !match || peer.seat === null) return; // onLeave follows
    if (this.lobby.phase !== 'playing' || match.ended || !isReconnectableClose(code)) return;
    match.disconnect(peer.seat);
    this.metrics.drops++;
    this.session?.noteDrop(client.sessionId);
    this.deps?.log?.(
      `room ${this.tag}: seat ${peer.seat} dropped (close ${code ?? 'none'}); reserved ${this.rt.reconnectSeconds}s`,
    );
    this.lobby.setConnected(client.sessionId, false);
    this.broadcastLobby();
    // A socket that drops BEFORE its page acknowledged the join (a reconnected browser whose main thread is busy, a flapping
    // mobile link: the ack is sent by the page's script) was never "joined" as far as Colyseus is concerned, and
    // `allowReconnection` refuses it at once ("not joined"): the seat would be lost for good although the window had just
    // started. The seat IS this player's (they were admitted, their lobby entry and fighter exist), so the flag that marks
    // "never joined" is cleared first (decision FU2S-C5; regression test room.reconnect-flap.test.ts).
    const pending = client as unknown as { _enqueuedMessages?: unknown };
    if (pending._enqueuedMessages !== undefined) {
      pending._enqueuedMessages = undefined;
      this.metrics.dropsBeforeAck++;
    }
    try {
      await this.allowReconnection(client, this.rt.reconnectSeconds);
    } catch (e) {
      // the window expired (or the room is closing): Colyseus calls onLeave next, which gives the seat to a bot
      if (!this.disposed && e instanceof Error && e.message !== 'false')
        this.deps?.log?.(`room ${this.tag}: seat ${peer.seat} could not be held: ${e.message}`);
    }
  }

  /** The match's grace period for a dropped seat ended and a bot now plays it: tell the lobby (UI: "a bot plays for X"). */
  private botTookOver(seat: number): void {
    const member = this.lobby.members.find((m) => m.seat === seat);
    if (!member) return;
    this.lobby.setBotControlled(member.sessionId, true);
    this.metrics.botTakeovers++;
    this.session?.noteBotTakeover(member.sessionId);
    this.deps?.log?.(`room ${this.tag}: a bot plays seat ${seat} for ${member.name}`);
    if (!this.disposed) this.broadcastLobby();
  }

  /** The dropped client came back on a new socket (same sessionId). */
  override onReconnect(client: Client): void {
    const peer = this.peers.get(client.sessionId);
    if (!peer) return;
    peer.client = client;
    this.metrics.reconnections++;
    this.deps?.log?.(`room ${this.tag}: seat ${peer.seat ?? '-'} reconnected`);
    if (peer.seat !== null) this.match?.connect(peer.seat); // the same fighter, where it stands: nothing is reset
    this.lobby.setConnected(client.sessionId, true);
    if (this.session) {
      this.session.noteReconnect(client.sessionId);
      this.session.noteConnected(this.lobby.members.filter((m) => m.connected).length);
    }
    this.broadcastLobby();
    this.sendWelcome(peer);
    if (this.match && peer.seat !== null) this.sendKeyframe(peer);
    if (this.lobby.phase === 'results' && this.lastResults) this.sendTo(peer, MSG.results, this.lastResults);
  }

  /** The client is gone for good: left on purpose, or its reconnection window expired. */
  override onLeave(client: Client, code?: number): void {
    const peer = this.peers.get(client.sessionId);
    if (!peer) return;
    this.deps?.log?.(`room ${this.tag}: seat ${peer.seat ?? '-'} left for good (close ${code ?? 'none'})`);
    this.peers.delete(client.sessionId);
    this.deps?.guard.connectionClosed(peer.who);
    if (peer.seat !== null && this.match && this.lobby.phase === 'playing')
      this.match.replaceWithBot(peer.seat);
    this.lobby.leave(client.sessionId);
    this.session?.record('member_left', this.session.memberId(client.sessionId), { phase: this.lobby.phase });
    if (!this.disposed) this.broadcastLobby();
  }

  override onDispose(): void {
    this.disposed = true;
    this.loop?.stop();
    if (this.housekeeping) clearInterval(this.housekeeping);
    if (this.lingerTimer) clearTimeout(this.lingerTimer);
    this.housekeeping = this.lingerTimer = null;
    this.deps?.metrics.unregister(this.code);
    this.deps?.usedCodes.delete(this.code);
    if (this.session) {
      this.session.record('session_closed');
      this.deps?.guard.setExclusive(null);
      this.deps?.tests?.released(this.code);
    }
    if (this.guardStarted) this.deps?.guard.roomDisposed(this.code);
    this.deps?.log?.(`room ${this.tag} disposed`);
  }

  // ---------------------------------------------------------------- messages in

  private registerMessages(): void {
    this.onMessage(MSG.input, (client, raw) => {
      const peer = this.count(client);
      if (!peer) return;
      const parsed = validateInput(raw);
      if (!parsed.ok) return this.invalid(peer);
      const match = this.match;
      if (!match || this.lobby.phase !== 'playing' || peer.seat === null) return; // not in a match: nothing to apply
      match.input(peer.seat, parsed.value, Date.now());
    });

    this.onMessage(MSG.ping, (client, raw) => {
      const peer = this.count(client);
      if (!peer) return;
      const ping = validatePing(raw);
      if (!ping) return this.invalid(peer);
      const pong: PongMsg = { c: ping.c, t: this.match?.state.tick ?? 0 };
      this.sendTo(peer, MSG.pong, pong);
    });

    this.onMessage(MSG.resync, (client, raw) => {
      const peer = this.count(client);
      if (!peer) return;
      if (!validateEmptyMsg(raw)) return this.invalid(peer);
      if (!this.match || peer.seat === null) return;
      const now = performance.now();
      if (now - peer.lastResyncAt < RESYNC_MIN_INTERVAL_MS) {
        this.metrics.resyncsLimited++;
        return;
      }
      peer.lastResyncAt = now;
      this.metrics.resyncsServed++;
      this.sendKeyframe(peer);
    });

    this.onMessage(MSG.ready, (client, raw) => {
      const peer = this.count(client);
      if (!peer) return;
      const ready = validateReady(raw);
      if (!ready) return this.invalid(peer);
      this.touch();
      const res = this.lobby.setReady(client.sessionId, ready.ready);
      if (res.ok && this.session)
        this.session.record('member_ready', this.session.memberId(client.sessionId), { ready: ready.ready });
      this.lobbyAction(peer, res);
    });

    this.onMessage(MSG.start, (client, raw) => {
      const peer = this.count(client);
      if (!peer) return;
      if (!validateEmptyMsg(raw)) return this.invalid(peer);
      this.touch();
      this.lobbyAction(peer, this.lobby.start(client.sessionId));
    });

    this.onMessage(MSG.rematch, (client, raw) => {
      const peer = this.count(client);
      if (!peer) return;
      if (!validateEmptyMsg(raw)) return this.invalid(peer);
      this.touch();
      if (this.quick)
        return this.reject(
          peer,
          'quick_match',
          'Quick Match rooms close after the results: press Quick Match again',
        );
      const res = this.lobby.rematch(client.sessionId);
      if (res.ok) this.afterRematch();
      this.lobbyAction(peer, res);
    });

    this.onMessage(MSG.settings, (client, raw) => {
      const peer = this.count(client);
      if (!peer) return;
      const msg = validateSettingsMsg(raw);
      if (!msg) return this.invalid(peer);
      const patch = parseSettingsPatch(msg, this.rt);
      if (!patch.ok) return this.reject(peer, 'bad_settings', patch.error);
      this.touch();
      this.lobbyAction(peer, this.lobby.updateSettings(client.sessionId, patch.value));
    });

    // opt-in beta telemetry: read only in a founder-controlled test session; anywhere else it is an unknown message like any other
    this.onMessage(MSG.telemetry, (client, raw) => {
      const peer = this.count(client);
      if (!peer) return;
      const session = this.session;
      if (!session) {
        this.metrics.unknownMessages++;
        return this.invalid(peer);
      }
      const t = validateTelemetry(raw);
      if (!t) {
        session.telemetryRejected++;
        return this.invalid(peer);
      }
      session.addTelemetry(client.sessionId, t, performance.now());
    });

    // optional match feedback: the same rule, only a founder-controlled test session reads it
    this.onMessage(MSG.feedback, (client, raw) => {
      const peer = this.count(client);
      if (!peer) return;
      const session = this.session;
      if (!session) {
        this.metrics.unknownMessages++;
        return this.invalid(peer);
      }
      const f = validateFeedback(raw);
      if (!f) {
        session.feedbackRejected++;
        return this.invalid(peer);
      }
      session.addFeedback(client.sessionId, f, performance.now());
    });

    this.onMessage(MSG.signal, (client, raw) => {
      const peer = this.count(client);
      if (!peer) return;
      const msg = validateSignalMsg(raw);
      if (!msg) return this.invalid(peer);
      void this.relaySignal(peer, msg.id);
    });

    // Anything else (unknown type, a position, a kill, a team, a seed ...) has no handler: counted and ignored.
    this.onMessage('*', (client) => {
      const peer = this.count(client);
      if (!peer) return;
      this.metrics.unknownMessages++;
      this.invalid(peer);
    });
  }

  // ---------------------------------------------------------------- preset signals (decision MP-SIG)

  /**
   * Relays one preset signal. What a signal may be and who hears it: `SIGNAL_DEFS` (lobby while waiting; during a match to
   * everybody, or to teammates only for team signals, never in Free-for-All). The sender's tile for a ping is attached HERE. A
   * per-seat token bucket drops the excess silently. For a verified sender the platform's filter (mutes, blocks, restrictions)
   * decides which verified recipients hear it; if the platform cannot answer, presets are delivered (they cannot carry content).
   */
  private async relaySignal(peer: Peer, id: string): Promise<void> {
    const member = this.lobby.find(peer.client.sessionId);
    const def = SIGNAL_DEFS.find((d) => d.id === id);
    if (!member || !def) return;
    const playing = this.lobby.phase === 'playing' && this.match !== null && peer.seat !== null;
    const team = this.lobby.settings.game === 'team';
    const toAll = playing ? def.where.includes('match') : def.where.includes('lobby');
    const toTeam = playing && team && def.where.includes('team');
    if (!toAll && !toTeam)
      return this.reject(peer, 'signal_not_allowed', 'That signal is not available right now.');
    // refill, then spend one token
    const now = performance.now();
    peer.signalTokens = Math.min(SIGNAL_BURST, peer.signalTokens + (now - peer.signalAt) / SIGNAL_REFILL_MS);
    peer.signalAt = now;
    if (peer.signalTokens < 1) {
      this.metrics.signalsLimited++;
      return;
    }
    peer.signalTokens -= 1;
    this.touch();
    const state = this.match?.state ?? null;
    const me = playing && state && peer.seat !== null ? state.players[peer.seat] : undefined;
    const out: SignalInMsg = {
      id,
      seat: playing ? peer.seat : null,
      name: member.name,
      x: def.kind === 'ping' && me ? me.x : null,
      y: def.kind === 'ping' && me ? me.y : null,
      tick: playing && state ? state.tick : null,
    };
    const filter = member.accountId ? await this.filterFor(member.accountId) : null;
    if (filter && !filter.senderAllowed)
      return this.reject(peer, 'signal_restricted', 'You cannot send signals right now.');
    for (const other of this.peers.values()) {
      if (other === peer || other.kicked) continue;
      const m = this.lobby.find(other.client.sessionId);
      if (!m || !m.connected) continue;
      if (
        !toAll &&
        !(
          toTeam &&
          me &&
          state &&
          peer.seat !== null &&
          other.seat !== null &&
          state.players[other.seat]?.team === me.team
        )
      )
        continue;
      if (filter && m.accountId && !filter.recipients.has(m.accountId)) {
        this.metrics.signalsFiltered++;
        continue;
      }
      this.sendTo(other, MSG.signalIn, out);
      this.metrics.signalsRelayed++;
    }
  }

  /** The platform's answer for one verified sender (fresh for `FILTER_REFRESH_MS`); null = unknown (not configured / outage). */
  private async filterFor(
    senderId: string,
  ): Promise<{ senderAllowed: boolean; recipients: Set<string> } | null> {
    const platform = this.deps?.platform;
    if (!platform?.reporting) return null;
    const cached = this.filterCache.get(senderId);
    if (cached && performance.now() - this.filterAt < FILTER_REFRESH_MS) return cached;
    const ids = this.lobby.members
      .map((m) => m.accountId)
      .filter((x): x is string => x !== null && x !== senderId);
    const fresh = await platform.filter(senderId, ids);
    if (fresh) {
      this.filterCache.set(senderId, fresh);
      this.filterAt = performance.now();
      return fresh;
    }
    return cached ?? null; // an outage keeps the last answer, or delivers presets when there never was one
  }

  private count(client: Client): Peer | undefined {
    const peer = this.peers.get(client.sessionId);
    if (!peer) return undefined;
    peer.messagesIn++;
    this.metrics.messagesIn++;
    if (this.flooding(peer)) return undefined;
    return peer;
  }

  /**
   * Sustained-rate flood control over consecutive FLOOD_WINDOW_MS windows. A burst (a TCP stall's backlog) is fine; only
   * a client that keeps sending far faster than any honest client is disconnected.
   */
  private flooding(peer: Peer): boolean {
    if (peer.kicked) return true;
    const now = performance.now();
    if (now - peer.floodSince > FLOOD_WINDOW_MS) {
      peer.floodSince = now;
      peer.floodCount = 0;
    }
    if (++peer.floodCount <= FLOOD_LIMIT) return false;
    this.kick(peer, 'too many messages');
    return true;
  }

  /** Counts an invalid message; a client over the limit is disconnected (not allowed to reconnect). */
  private invalid(peer: Peer): void {
    this.metrics.invalidMessages++;
    peer.invalid++;
    const now = performance.now();
    peer.invalidAt.push(now);
    while (peer.invalidAt.length > 0 && now - peer.invalidAt[0]! > INVALID_WINDOW_MS) peer.invalidAt.shift();
    if (peer.invalidAt.length > INVALID_LIMIT) this.kick(peer, 'too many invalid messages');
  }

  private kick(peer: Peer, reason: string, closeCode: number = CLOSE.abuse): void {
    if (peer.kicked) return;
    peer.kicked = true;
    this.metrics.kicks++;
    this.deps?.log?.(`room ${this.tag}: kicked a client: ${reason}`);
    this.sendTo(peer, MSG.notice, { code: 'kicked', message: reason } satisfies NoticeMsg);
    peer.client.leave(closeCode, reason);
  }

  /** A well-formed but refused request (not the host, wrong phase ...): tell the sender, count it. */
  private reject(peer: Peer, code: string, message: string): void {
    this.metrics.rejectedActions++;
    this.sendTo(peer, MSG.notice, { code, message } satisfies NoticeMsg);
  }

  private lobbyAction(peer: Peer, res: LobbyResult): void {
    if (!res.ok) return this.reject(peer, res.code, res.message);
    this.broadcastLobby();
  }

  // ---------------------------------------------------------------- lobby -> match

  /** A person did something in the lobby: the idle clock restarts. */
  private touch(): void {
    this.lastActivityAt = performance.now();
  }

  private lobbyTick(): void {
    if (this.disposed) return;
    const guard = this.deps?.guard;
    const idleMs = (this.deps?.runtime.limits.lobbyIdleSec ?? Infinity) * 1000;
    const phase = this.lobby.phase;
    // a controlled test room lives until the founder closes it (the control plane owns its lifetime)
    if (
      !this.session &&
      !(this.quick && this.lobby.humanCount === 0) &&
      (phase === 'lobby' || phase === 'results') &&
      performance.now() - this.lastActivityAt > idleMs
    ) {
      this.deps?.log?.(`room ${this.tag}: closed after ${Math.round(idleMs / 1000)} s without activity`);
      this.closeWith('idle', 'This room was closed because nobody used it for a long time.', CLOSE.idle);
      return;
    }
    const r = this.lobby.tick();
    if (r.begin) {
      // the server runs only so many matches at once (CPU budget, playing rooms, event-loop health): wait for a slot
      const d = guard?.requestStart(this.code, this.lobby.botsToFill) ?? { ok: true };
      if (!d.ok && this.session) return this.testSlotRefused(guard!, d);
      if (!d.ok) return this.waitForSlot(guard!, d);
      this.beginMatch();
    } else if (r.changed) this.broadcastLobby();
  }

  /** A controlled test could not get its slot (another match is running): back to the lobby, the founder is told and tries again. */
  private testSlotRefused(guard: Guard, d: ReturnType<Guard['requestStart']>): void {
    guard.cancelStart(this.code);
    this.lobby.controlCancel();
    this.pendingStart = null;
    this.session?.record('start_refused', undefined, { reason: d.reason ?? 'busy' });
    for (const p of this.peers.values())
      this.sendTo(p, MSG.notice, {
        code: 'test_not_started',
        message: 'The test could not start because the server is busy. The test host will try again.',
      } satisfies NoticeMsg);
    this.broadcastLobby();
  }

  /** No free match slot: keep the countdown held, say so (at most every 10 s), and give up after `startWaitMaxSec`. */
  private waitForSlot(guard: Guard, d: ReturnType<Guard['requestStart']>): void {
    this.lobby.holdCountdown(1000);
    const waited = guard.waitedSec(this.code);
    if (waited > this.rt.limits.startWaitMaxSec) {
      guard.cancelStart(this.code);
      const busy = guard.startBusy(d);
      this.deps?.log?.(
        `room ${this.tag}: no match slot after ${Math.round(waited)} s (${d.reason}); closing`,
      );
      this.closeWith(
        'server_busy',
        encodeBusy(
          'server_busy',
          busy.retryAfterSec,
          'The servers are too busy to start your match. Please try again in a little while.',
        ),
        CLOSE.overload,
      );
      return;
    }
    const now = performance.now();
    if (now - this.slotNoticeAt > 10_000) {
      this.slotNoticeAt = now;
      const busy = guard.startBusy(d);
      for (const p of this.peers.values())
        this.sendTo(p, MSG.notice, {
          code: 'server_busy',
          message: encodeBusy('server_busy', busy.retryAfterSec, busy.message),
        } satisfies NoticeMsg);
      this.broadcastLobby();
    }
  }

  /** Tells everybody why, then closes the room (no reconnecting). */
  private closeWith(code: string, message: string, closeCode: number): void {
    for (const p of this.peers.values()) {
      p.kicked = true;
      this.sendTo(p, MSG.notice, { code, message } satisfies NoticeMsg);
    }
    this.deps?.guard.matchEnded(this.code);
    for (const p of [...this.peers.values()]) p.client.leave(closeCode, code);
  }

  private afterRematch(): void {
    this.match = null;
    this.lastResults = null;
    for (const p of this.peers.values()) p.seat = null;
    if (this.lingerTimer) clearTimeout(this.lingerTimer);
    this.lingerTimer = null;
    void this.unlock();
  }

  /**
   * The team rules of this match, or null for the shipped ones. A private room's host may pick Squad Skirmish or Hold the Junction
   * (`RoomSettings.teamFormat`; the lobby already made the seats fit it); the same-target lockout is the server's own choice
   * (`RUMBLE_TEAM_LOCKOUT`, decision RC3) and never applies to the 16 v 16 or to any other mode.
   */
  private teamRulesFor(s: RoomSettings, seats: SeatSpec[]): TeamExperiment | null {
    if (s.game === 'team' && s.teamFormat && s.teamFormat !== 'rumble')
      return { format: s.teamFormat, profile: lockoutProfile(this.rt.teamLockout) };
    return this.teamExperimentFor(s.game, seats);
  }

  /**
   * The operator's team-combat experiment (`RUMBLE_TEAM_EXPERIMENT`, decision TC7) for this match, or null. It only ever
   * applies to a Team Rumble. A format with its own fighter count (squad 16, junction 8) trims the bot seats to it; if more
   * humans than that are seated the match plays the shipped rules instead (a human is never dropped). Mutates `seats`.
   */
  private teamExperimentFor(game: string, seats: SeatSpec[]): TeamExperiment | null {
    const e = this.rt.teamExperiment;
    if (!e || game !== 'team') return null;
    const want = TEAM_FORMATS[e.format].fighters;
    if (want > 0) {
      const humans = seats.filter((x) => x.kind === 'human').length;
      if (humans > want) {
        this.deps?.log?.(
          `room ${this.tag}: ${humans} humans exceed the ${e.format} format's ${want} seats; shipped rules`,
        );
        return null;
      }
      // drop trailing bots only
      for (let i = seats.length - 1; i >= 0 && seats.length > want; i--)
        if (seats[i]!.kind === 'bot') seats.splice(i, 1);
    }
    return e;
  }

  private beginMatch(): void {
    if (this.quick) this.lobby.setArena(drawArena((n) => randomInt(n)));
    const seats = this.lobby.begin();
    const s = this.lobby.settings;
    const experiment = this.teamRulesFor(s, seats);
    this.matchCount++;
    let match: RumbleMatch;
    try {
      match = new RumbleMatch({
        matchId: `${this.code}-${this.matchCount}`,
        arenaId: s.arenaId,
        game: s.game,
        durationSec: s.durationSec,
        friendlyFire: s.friendlyFire === true,
        ...(experiment ? { teamFormat: experiment.format, combatProfile: experiment.profile } : {}),
        seats,
        seed: randomInt(1, 2 ** 31 - 1),
        graceSeconds: this.rt.graceSeconds,
        dropPolicy: this.rt.dropPolicy,
        onBotTakeover: (seat) => this.botTookOver(seat),
      });
    } catch (e) {
      this.deps?.log?.(`room ${this.tag}: could not build the match: ${String(e)}`);
      this.lobby.abort();
      this.deps?.guard.matchEnded(this.code);
      this.session?.record('match_failed', undefined, { reason: 'build' });
      for (const p of this.peers.values()) {
        this.sendTo(p, MSG.notice, {
          code: 'match_failed',
          message: 'could not start the match',
        } satisfies NoticeMsg);
      }
      this.broadcastLobby();
      return;
    }
    this.match = match;
    if (this.session) {
      const humans = this.lobby.members.length;
      const start = this.pendingStart;
      this.pendingStart = null;
      this.session.startMatch({
        humans,
        bots: seats.length - humans,
        arena: s.arenaId,
        arenaWasRandom: start?.random ?? false,
        override: start?.override ?? { allowFewer: false, allowUnready: false },
        connected: this.lobby.members.filter((m) => m.connected).length,
      });
    }
    for (const m of this.lobby.members) {
      const peer = this.peers.get(m.sessionId);
      if (!peer || m.seat === null) continue;
      peer.seat = m.seat;
      match.connect(m.seat);
    }
    void this.lock();
    this.metrics.matchesStarted++;
    this.filterCache.clear(); // a new match asks the platform afresh who may hear whom
    this.filterAt = -Infinity;
    this.matchStartedAt = new Date().toISOString();
    this.reportToPlatform('started', match);
    this.broadcastLobby();
    for (const peer of this.peers.values()) {
      this.sendWelcome(peer);
      this.sendKeyframe(peer);
    }
    this.loop = new TickLoop({
      stepMs: 1000 / this.rt.tickRate,
      maxCatchUp: this.rt.maxCatchUpTicks,
      onTick: () => this.tick(),
      onError: (e) => this.deps?.log?.(`room ${this.tag}: tick failed: ${String(e)}`),
    });
    this.loop.start();
  }

  /** One 60 Hz tick: step, ship the frames due, and finish the match when the simulation says so. */
  private tick(): boolean {
    const match = this.match!;
    const t0 = performance.now();
    match.step();
    const t1 = performance.now();
    this.metrics.stepMs.push(t1 - t0);
    const frames = match.flush();
    if (frames) {
      this.sendFrames(frames);
      this.metrics.broadcastMs.push(performance.now() - t1);
    }
    if (!match.ended) return true;
    this.finishMatch(match);
    return false;
  }

  private finishMatch(match: RumbleMatch): void {
    const last = match.flush(true);
    if (last) this.sendFrames(last);
    const results = match.results();
    this.lastResults = results;
    this.reportToPlatform('finished', match, results);
    for (const peer of this.peers.values()) this.sendTo(peer, MSG.results, results);
    this.lobby.endMatch();
    this.deps?.guard.matchEnded(this.code);
    this.touch();
    this.metrics.matchesFinished++;
    this.session?.finishMatch({
      endTick: results.tick,
      resultRows: results.players.length,
      connectedAtEnd: this.lobby.members.filter((m) => m.connected).length,
      matchId: results.matchId,
      outcome: outcomeOf(results),
    });
    this.broadcastLobby();
    if (!this.session)
      this.lingerTimer = setTimeout(
        () => void this.disconnect(),
        this.quick ? this.quick.resultsLingerSec * 1000 : RESULTS_LINGER_MS,
      );
  }

  // ---------------------------------------------------------------- results to the platform (trusted, server-signed)

  /** The kind of match this room is playing (`core/matchSource.ts`): stamped into the signed report; only the server decides it. */
  private matchSource(): MatchSource {
    return matchSourceOf({
      testFast: this.rt.fast,
      testSession: this.session ? { evidence: this.session.config.evidence } : null,
      isPrivate: this.lobby.isPrivate,
    });
  }

  /**
   * Reports the match to the player platform, only when at least one seat belongs to a VERIFIED player (a guest-only match is not
   * reported: there is nobody to record it for). Built entirely from the server's own state; a client cannot influence it. Fire and
   * forget: `PlatformLink.report` never throws and never waits for the platform.
   */
  private reportToPlatform(kind: 'started' | 'finished', match: RumbleMatch, results?: ResultsMsg): void {
    const platform = this.deps?.platform;
    if (!platform?.reporting || !this.lobby.members.some((m) => m.accountId !== null)) return;
    try {
      const s = this.lobby.settings;
      const participants = match.state.players.map((p, seat) => {
        const member = this.lobby.members.find((m) => m.seat === seat);
        return {
          seat,
          ...(member?.accountId ? { playerId: member.accountId } : {}),
          name: p.name,
          isBot: !member,
          ...(p.team >= 0 ? { team: p.team } : {}),
        };
      });
      const common = {
        matchId: `${match.descriptor.matchId}:${this.nonce}`,
        game: s.game,
        arenaId: s.arenaId,
        ...(this.lobby.isPrivate || this.quick ? { roomCode: this.code } : {}),
        seats: match.state.players.length,
        // what kind of match this is, stamped HERE (the signed report carries it; the platform never believes a client about it)
        source: this.matchSource(),
        startedAt: this.matchStartedAt || new Date().toISOString(),
        participants,
      };
      if (kind === 'started' || !results) return platform.report('started', common);
      const num = (v: unknown): number | undefined =>
        typeof v === 'number' && Number.isFinite(v) ? v : undefined;
      const measured = new Map(match.seatMeasurements().map((m) => [m.seat, m]));
      platform.report('finished', {
        ...common,
        endedAt: new Date().toISOString(),
        durationSec: Math.min(7200, Math.max(0, Math.round(results.tick / 60))),
        ...(results.winnerSeat !== null ? { winnerSeat: results.winnerSeat } : {}),
        ...(results.winnerTeam !== null ? { winnerTeam: results.winnerTeam } : {}),
        draw: results.draw,
        results: results.players.map((r) => ({
          seat: r.seat,
          ...(measured.has(r.seat)
            ? {
                autopilotSeconds: measured.get(r.seat)!.autopilotSeconds,
                absentSeconds: measured.get(r.seat)!.absentSeconds,
                activeSeconds: measured.get(r.seat)!.activeSeconds,
                drops: measured.get(r.seat)!.drops,
              }
            : {}),
          ...(num(r.placement) !== undefined ? { placement: num(r.placement) } : {}),
          ...(num(r.kills) !== undefined ? { kills: num(r.kills) } : {}),
          ...(num(r.deaths) !== undefined ? { deaths: num(r.deaths) } : {}),
          ...(num(r.assists) !== undefined ? { assists: num(r.assists) } : {}),
          ...(num(r.botKills) !== undefined ? { botKills: num(r.botKills) } : {}),
          ...(num(r.botDeaths) !== undefined ? { botDeaths: num(r.botDeaths) } : {}),
          ...(num(r.botAssists) !== undefined ? { botAssists: num(r.botAssists) } : {}),
          ...(typeof r.controlledByBotAtEnd === 'boolean'
            ? { controlledByBotAtEnd: r.controlledByBotAtEnd }
            : {}),
        })),
      });
    } catch (e) {
      this.deps?.log?.(`room ${this.tag}: could not report to the platform: ${String(e)}`); // never affects the match
    }
  }

  // ---------------------------------------------------------------- messages out

  /** Compressed once, sent to every client of the room. */
  private sendFrames(raw: Uint8Array): void {
    const z = deflateRawSync(raw);
    this.broadcastBytes(MSG.frames, z, {});
    this.metrics.framesMessages++;
    this.metrics.framesBytesPerClient += z.length;
    this.metrics.framesBytesRaw += raw.length;
    const maxBuffered = this.rt.limits.maxBufferedKiB * 1024;
    for (const peer of this.peers.values()) {
      peer.bytesOut += z.length;
      this.metrics.bytesSentTotal += z.length;
      // a client that does not read lets its output pile up in server memory: past the limit it is cut off (it may not
      // come back: a real stall is caught long before by the ping, and a seat dropped this way goes to a bot)
      const buffered = (peer.client.ref as { bufferedAmount?: number } | undefined)?.bufferedAmount ?? 0;
      if (buffered > maxBuffered) {
        this.metrics.backpressureKicks++;
        this.kick(peer, 'not reading', CLOSE.overload);
      }
    }
  }

  private sendKeyframe(peer: Peer): void {
    const match = this.match;
    if (!match) return;
    // one encoding per tick, shared by every peer that needs it then (a match start sends 32 at once: measured 749 ms
    // event-loop stall with 8 rooms starting together when each peer got its own pack + deflate)
    const tick = match.state.tick;
    if (this.keyframeCache?.matchId !== match.descriptor.matchId || this.keyframeCache.tick !== tick) {
      // packed at once: the keyframe IS the live mirror
      this.keyframeCache = {
        matchId: match.descriptor.matchId,
        tick,
        bytes: deflateRawSync(pack(match.keyframe())),
      };
    }
    const z = this.keyframeCache.bytes;
    peer.client.sendBytes(MSG.keyframe, z);
    peer.bytesOut += z.length;
    this.metrics.bytesSentTotal += z.length;
    this.metrics.keyframesSent++;
    this.metrics.keyframeBytes += z.length;
  }

  private sendWelcome(peer: Peer): void {
    const welcome: WelcomeMsg = {
      descriptor: peer.seat !== null && this.match ? this.match.descriptor : null,
      seat: peer.seat,
      roomCode: this.code,
    };
    this.sendTo(peer, MSG.welcome, welcome);
  }

  private sendTo(peer: Peer, type: string, message: unknown): void {
    peer.client.send(type, message);
  }

  private broadcastLobby(): void {
    for (const peer of this.peers.values()) {
      this.sendTo(peer, MSG.lobby, this.lobby.view(this.code, peer.client.sessionId));
    }
  }

  // ---------------------------------------------------------------- the founder's control plane (test sessions only)

  /** Everything the control plane shows about the test room. */
  testView(): TestRoomView {
    const session = this.session;
    if (!session) throw new Error('not a test room');
    const roomMembers = this.lobby.members.map((m) => ({
      sessionId: m.sessionId,
      name: m.name,
      ready: m.ready,
      connected: m.connected,
      botControlled: m.botControlled,
      verified: m.accountId !== null,
      seat: m.seat,
    }));
    const cfg = session.config;
    const other = this.deps?.guard.otherMatchRunning(this.code) ?? false;
    const dec = (o: StartOptions): StartDecision =>
      evaluateStart(cfg, this.lobby.phase, roomMembers, o, other);
    const connected = roomMembers.filter((m) => m.connected).length;
    const v = this.lobby.view(this.code, null);
    return {
      id: session.id,
      createdAt: session.createdAt,
      config: cfg,
      phase: this.lobby.phase,
      roomCode: this.code,
      countdownMs: v.countdownMs,
      waitingForSlot: v.waitingForSlot === true,
      members: session.members(roomMembers),
      counts: {
        target: cfg.humans,
        connected,
        ready: roomMembers.filter((m) => m.ready).length,
        inRoom: roomMembers.length,
        extra: Math.max(0, roomMembers.length - cfg.humans),
        botsExpected: cfg.bots,
        botsIfStartedNow: this.lobby.botsToFill,
        disconnected: roomMembers.length - connected,
      },
      start: { strict: dec({}), fewer: dec({ allowFewer: true }) },
      running: session.running,
      matches: session.matches,
      telemetryRejected: session.telemetryRejected,
      room: this.snapshot(),
    };
  }

  /** The founder changes the test (stage, mode, preset ...): lobby only. */
  testConfigure(c: TestSessionConfig): { ok: true } | { ok: false; message: string } {
    if (!this.session) return { ok: false, message: 'not a test room' };
    if (this.lobby.phase !== 'lobby')
      return { ok: false, message: 'The test can only be changed in the lobby.' };
    this.session.reconfigure(c);
    this.applyTestConfig(c);
    this.touch();
    this.broadcastLobby();
    return { ok: true };
  }

  /** The founder starts the test match. Strict by default; the two overrides are explicit and recorded. */
  testStart(o: StartOptions): StartDecision {
    const session = this.session;
    if (!session) throw new Error('not a test room');
    const members = this.lobby.members.map((m) => ({ connected: m.connected, ready: m.ready }));
    const other = this.deps?.guard.otherMatchRunning(this.code) ?? false;
    const d = evaluateStart(session.config, this.lobby.phase, members, o, other);
    if (!d.ok) {
      session.record('start_refused', undefined, { reason: d.refusal ?? 'refused' });
      return d;
    }
    const random = session.config.arena === 'random';
    const arena = random ? drawArena((n) => randomInt(n)) : session.config.arena;
    this.lobby.setArena(arena);
    this.pendingStart = {
      override: { allowFewer: o.allowFewer === true, allowUnready: o.allowUnready === true },
      arena,
      random,
    };
    const res = this.lobby.controlStart();
    if (!res.ok) {
      this.pendingStart = null;
      return { ...d, ok: false, message: res.message };
    }
    session.record('countdown_started', undefined, { humans: d.humans, bots: d.bots });
    this.touch();
    this.broadcastLobby();
    return d;
  }

  testCancel(): { ok: true } | { ok: false; message: string } {
    const res = this.lobby.controlCancel();
    if (!res.ok) return { ok: false, message: res.message };
    this.deps?.guard.cancelStart(this.code);
    this.pendingStart = null;
    this.session?.record('countdown_cancelled');
    this.broadcastLobby();
    return { ok: true };
  }

  /** After a match: everybody back to the lobby, same room, same people, fresh ready marks. */
  testToLobby(): { ok: true } | { ok: false; message: string } {
    const res = this.lobby.controlToLobby();
    if (!res.ok) return { ok: false, message: res.message };
    this.afterRematch();
    this.session?.returnedToLobby();
    this.touch();
    this.broadcastLobby();
    return { ok: true };
  }

  /** The founder removes one player from the lobby (by the opaque id the control plane shows). */
  testRemove(memberId: string): boolean {
    const sid = this.session?.sessionOf(memberId);
    const peer = sid ? this.peers.get(sid) : undefined;
    if (!peer || !this.session) return false;
    this.session.record('member_removed', memberId);
    this.kick(peer, 'The test host removed you from this test.', CLOSE.idle);
    return true;
  }

  /** Ends the test: everybody is told and disconnected, the room goes away. */
  testClose(): void {
    this.closeWith('test_closed', 'The test session was closed by the test host.', CLOSE.idle);
    void this.disconnect();
  }

  // ---------------------------------------------------------------- metrics

  private snapshot(): RoomMetricsSnapshot {
    const m = this.metrics;
    const c = this.match?.counters;
    const loop = this.loop;
    return {
      code: this.lobby.isPrivate ? null : this.code,
      id: this.tag,
      phase: this.lobby.phase,
      isPrivate: this.lobby.isPrivate,
      humans: this.lobby.humanCount,
      connectedHumans: this.lobby.members.filter((x) => x.connected).length,
      uptimeSec: Math.round((Date.now() - m.createdAt) / 1000),
      ticks: {
        run: loop?.ticksRun ?? 0,
        dropped: loop?.ticksDropped ?? 0,
        stepMs: m.stepMs.snapshot(),
        broadcastMs: m.broadcastMs.snapshot(),
        timerLatenessMs: loop?.lateness.snapshot() ?? { count: 0, mean: 0, p50: 0, p95: 0, p99: 0, max: 0 },
      },
      net: {
        framesMessages: m.framesMessages,
        framesBytesPerClient: m.framesBytesPerClient,
        framesBytesRaw: m.framesBytesRaw,
        keyframesSent: m.keyframesSent,
        keyframeBytes: m.keyframeBytes,
        bytesSentTotal: m.bytesSentTotal,
        messagesIn: m.messagesIn,
        invalidMessages: m.invalidMessages,
        unknownMessages: m.unknownMessages,
        signalsRelayed: m.signalsRelayed,
        signalsLimited: m.signalsLimited,
        signalsFiltered: m.signalsFiltered,
        rejectedActions: m.rejectedActions,
        resyncsServed: m.resyncsServed,
        resyncsLimited: m.resyncsLimited,
        kicks: m.kicks,
        backpressureKicks: m.backpressureKicks,
        dropsBeforeAck: m.dropsBeforeAck,
        reconnections: m.reconnections,
        drops: m.drops,
        botTakeovers: m.botTakeovers,
      },
      inputs: {
        accepted: c?.inputsAccepted ?? 0,
        stale: c?.inputsStale ?? 0,
        overRate: c?.inputsOverRate ?? 0,
      },
      matches: { started: m.matchesStarted, finished: m.matchesFinished },
      clients: [...this.peers.values()].map((p) => ({
        seat: p.seat,
        bytesOut: p.bytesOut,
        messagesIn: p.messagesIn,
        invalidMessages: p.invalid,
      })),
    };
  }
}

/** The room class for one server: the same room, bound to that server's runtime config and metrics registry. */
export function createRumbleRoomClass(deps: RoomDeps): typeof RumbleRoom {
  return class ConfiguredRumbleRoom extends RumbleRoom {
    protected override deps: RoomDeps | null = deps;
  };
}
