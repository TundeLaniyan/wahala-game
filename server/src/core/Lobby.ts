/**
 * The pre-match lobby state machine of one room (no Colyseus import: unit-testable with an injected clock).
 *
 *   lobby --start / auto-start / room full--> countdown --3 s--> playing --match ended--> results --rematch--> lobby
 *
 * Members are the connected humans in join order; the first is the host. The host leaving (or dropping while a match
 * runs) promotes the next connected member. Seats are decided at the end of the countdown: humans in join order, then
 * bots up to 32. Nothing here knows about sockets, ticks or the simulation.
 */
import { CHARACTER_IDS, TEAM_FORMATS } from '../../../src/sim';
import type { CharacterId, Difficulty } from '../../../src/sim';
import { PLAYER_NAME_MAX, nameSkeleton } from '../../../src/net/protocol';
import type {
  ControlledLobbyView,
  LobbyMemberView,
  LobbyMsg,
  LobbyPhase,
  RoomSettings,
} from '../../../src/net/protocol';
import { DEFAULT_DURATION_SEC, normalizeSettings } from './options';
import type { SeatSpec } from './RumbleMatch';

export interface LobbyConfig {
  /** Humans a room holds (32). */
  maxHumans: number;
  /** Seats in a match (32): humans first, bots fill the rest. */
  seats: number;
  isPrivate: boolean;
  /** Public lobbies start this long after the first human joined (ignored for private rooms). */
  autoStartMs: number;
  countdownMs: number;
  settings: RoomSettings;
}

export interface LobbyMember {
  sessionId: string;
  name: string;
  characterId: CharacterId;
  ready: boolean;
  isHost: boolean;
  /** Connected right now (false only while a playing member's connection is down). */
  connected: boolean;
  /** A replacement bot plays this member's seat (connection down and the grace period is over). */
  botControlled: boolean;
  /** Seat in the current / last match; null before a match starts. */
  seat: number | null;
  /**
   * The platform player id from a VERIFIED ticket, else null (a guest). Set only by the room after it verified the ticket; the
   * name above is then the platform nickname, not anything the client typed.
   */
  accountId: string | null;
  /** The outfit look the ticket says this player owns and wears with this fighter, or null. */
  look: string | null;
  /** From the ticket: a minor / unspecified age band (no unrestricted text or voice; presets only anyway). */
  restricted: boolean;
}

export type LobbyResult = { ok: true } | { ok: false; code: string; message: string };

const OK: LobbyResult = { ok: true };
const no = (code: string, message: string): LobbyResult => ({ ok: false, code, message });

/** Fixed bot roster (Nigerian first names); bots are always shown as `BOT <name>`. */
export const BOT_NAMES: readonly string[] = [
  'Emeka',
  'Tunde',
  'Chidi',
  'Bola',
  'Ngozi',
  'Ade',
  'Femi',
  'Kemi',
  'Obinna',
  'Zainab',
  'Ifeanyi',
  'Sade',
  'Musa',
  'Amaka',
  'Segun',
  'Halima',
  'Chika',
  'Yemi',
  'Uche',
  'Folake',
  'Ibrahim',
  'Nneka',
  'Dayo',
  'Aisha',
  'Kunle',
  'Ebere',
  'Tobi',
  'Hauwa',
  'Nkem',
  'Wale',
  'Titi',
  'Bayo',
];

export function botName(index: number): string {
  const base = BOT_NAMES[index % BOT_NAMES.length]!;
  const round = Math.floor(index / BOT_NAMES.length);
  return `BOT ${round === 0 ? base : `${base} ${round + 1}`}`;
}

/**
 * A name nobody else in the room has: a duplicate (same case-folded, accent-free, look-alike-folded skeleton) gets " 2",
 * " 3" ... after it, the base shortened so the whole stays within the name limit. Names are shown to everybody, so two
 * players can never pose as each other.
 */
export function uniqueName(wanted: string, taken: readonly string[]): string {
  const used = new Set(taken.map(nameSkeleton));
  if (!used.has(nameSkeleton(wanted))) return wanted;
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`;
    const base = [...wanted]
      .slice(0, PLAYER_NAME_MAX - suffix.length)
      .join('')
      .trimEnd();
    const candidate = `${base}${suffix}`;
    if (!used.has(nameSkeleton(candidate))) return candidate;
  }
}

export interface LobbyTick {
  /** The visible lobby state changed (phase, countdown): the room should broadcast. */
  changed: boolean;
  /** The countdown ended: the room must build the match and call `begin()`. */
  begin: boolean;
}

/** Fighters a match with these settings has: the format's own number, else the full room. */
const seatsOf = (s: RoomSettings, full: number): number =>
  (s.game === 'team' && s.teamFormat ? TEAM_FORMATS[s.teamFormat].fighters : 0) || full;

/** The match length a team mode is designed for, or null for every other match. */
const formatClock = (s: RoomSettings): number | null =>
  s.game === 'team' && s.teamFormat ? TEAM_FORMATS[s.teamFormat].durationSec : null;

export class Lobby {
  phase: LobbyPhase = 'lobby';
  settings: RoomSettings;
  private readonly cfg: LobbyConfig;
  private readonly now: () => number;
  private readonly list: LobbyMember[] = [];
  /** The countdown is being held because the server is at its match capacity (shown to the players). */
  waitingForSlot = false;
  private autoStartAt: number | null = null;
  private countdownEndsAt: number | null = null;
  /**
   * A founder-controlled TEST SESSION (docs/ops/CONTROL_CENTRE.md): the room holds exactly the humans the test expects, nobody in it (the
   * host included) can start, change settings or rematch, and the seats are the test's humans + bots. Only the `control*` methods start
   * and stop a match. `null` in every ordinary room, whose behaviour is unchanged.
   */
  private controlled: { humans: number; bots: number; label: string; telemetry: boolean } | null = null;

  constructor(cfg: LobbyConfig, now: () => number) {
    this.cfg = cfg;
    this.now = now;
    this.settings = { ...cfg.settings };
  }

  get members(): readonly LobbyMember[] {
    return this.list;
  }

  get humanCount(): number {
    return this.list.length;
  }

  /** Seats in the next match: 32 normally, the format's own (squad 16, junction 8), the test's humans + bots in a controlled session. */
  private get seatCount(): number {
    return this.controlled
      ? Math.min(this.cfg.seats, this.controlled.humans + this.controlled.bots)
      : seatsOf(this.settings, this.cfg.seats);
  }

  /** Humans the room admits: the test's target in a controlled session, never more than the chosen format seats. */
  private get humanCap(): number {
    return this.controlled
      ? Math.min(this.cfg.maxHumans, this.controlled.humans)
      : Math.min(this.cfg.maxHumans, this.seatCount);
  }

  get isControlled(): boolean {
    return this.controlled !== null;
  }

  get botsToFill(): number {
    return Math.max(0, this.seatCount - this.list.length);
  }

  get isPrivate(): boolean {
    return this.cfg.isPrivate;
  }

  get host(): LobbyMember | undefined {
    return this.list.find((m) => m.isHost);
  }

  find(sessionId: string): LobbyMember | undefined {
    return this.list.find((m) => m.sessionId === sessionId);
  }

  /** Whether a new human can still be added (only before the match starts, and while there is room). */
  get joinable(): boolean {
    return (this.phase === 'lobby' || this.phase === 'countdown') && this.list.length < this.humanCap;
  }

  // ---------------------------------------------------------------- membership

  join(
    sessionId: string,
    who: {
      name: string;
      characterId: CharacterId;
      accountId?: string | null;
      look?: string | null;
      restricted?: boolean;
    },
  ): LobbyResult {
    if (this.find(sessionId)) return no('already_joined', 'already in this room');
    // one seat per platform player: a second ticket for the same account (another tab) cannot take a second seat
    if (who.accountId && this.list.some((m) => m.accountId === who.accountId))
      return no('duplicate_account', 'this player is already in the room');
    if (this.phase !== 'lobby' && this.phase !== 'countdown')
      return no('in_progress', 'the match has started');
    if (this.list.length >= this.humanCap) return no('full', 'the room is full');
    this.list.push({
      sessionId,
      name: uniqueName(
        who.name,
        this.list.map((m) => m.name),
      ),
      characterId: who.characterId,
      ready: false,
      isHost: this.list.length === 0,
      connected: true,
      botControlled: false,
      seat: null,
      accountId: who.accountId ?? null,
      look: who.look ?? null,
      restricted: who.restricted ?? false,
    });
    if (this.phase === 'lobby') {
      if (!this.cfg.isPrivate && this.autoStartAt === null)
        this.autoStartAt = this.now() + this.cfg.autoStartMs;
      // a full ordinary room starts at once; a controlled test never does (the founder starts it)
      if (!this.controlled && this.list.length >= this.cfg.maxHumans) this.beginCountdown();
    }
    return OK;
  }

  /** Removes a member for good. Returns whether they were in the lobby. */
  leave(sessionId: string): boolean {
    const i = this.list.findIndex((m) => m.sessionId === sessionId);
    if (i < 0) return false;
    const [gone] = this.list.splice(i, 1);
    if (gone!.isHost) this.promoteHost();
    if (this.list.length === 0) {
      this.autoStartAt = null;
      if (this.phase === 'countdown') {
        this.phase = 'lobby';
        this.waitingForSlot = false;
        this.countdownEndsAt = null;
      }
    }
    return true;
  }

  /** A playing member's connection dropped / came back. A dropped host hands the host role to a connected member. */
  setConnected(sessionId: string, connected: boolean): void {
    const m = this.find(sessionId);
    if (!m) return;
    m.connected = connected;
    if (connected) m.botControlled = false;
    if (!connected && m.isHost) this.promoteHost();
  }

  /** The match handed a dropped member's seat to the replacement bot (or back to the human: `false`). */
  setBotControlled(sessionId: string, botControlled: boolean): void {
    const m = this.find(sessionId);
    if (m) m.botControlled = botControlled;
  }

  /** Keeps the host role on a connected member: used when the host leaves or their connection drops. */
  private promoteHost(): void {
    const current = this.list.find((m) => m.isHost);
    if (current?.connected) return;
    const next = this.list.find((m) => m.connected && m !== current) ?? (current ? undefined : this.list[0]);
    if (!next) return;
    if (current) current.isHost = false;
    next.isHost = true;
  }

  // ---------------------------------------------------------------- player / host actions

  setReady(sessionId: string, ready: boolean): LobbyResult {
    const m = this.find(sessionId);
    if (!m) return no('not_member', 'not in this room');
    if (this.phase !== 'lobby') return no('bad_phase', 'ready can only change in the lobby');
    m.ready = ready;
    return OK;
  }

  private requireHost(sessionId: string): LobbyResult {
    const m = this.find(sessionId);
    if (!m) return no('not_member', 'not in this room');
    if (!m.isHost) return no('not_host', 'only the host can do that');
    return OK;
  }

  /** Host starts the countdown (private rooms; public rooms start by themselves). */
  start(sessionId: string): LobbyResult {
    const host = this.requireHost(sessionId);
    if (!host.ok) return host;
    if (this.controlled) return no('controlled', 'the test host starts this match');
    if (!this.cfg.isPrivate) return no('public_room', 'public rooms start automatically');
    if (this.phase !== 'lobby') return no('bad_phase', 'the match is already starting');
    if (this.list.length < 1) return no('empty', 'need at least one player');
    this.beginCountdown();
    return OK;
  }

  /**
   * Host changes settings (lobby phase only). `patch` must already be validated by the room. A PUBLIC room's settings belong
   * to the server (decision FU2S-C1): its mode was chosen by every player who queued for it, so nobody, host included,
   * can change the mode, stage, length, bot level or friendly fire after others joined (or before).
   */
  updateSettings(sessionId: string, patch: Partial<RoomSettings>): LobbyResult {
    const host = this.requireHost(sessionId);
    if (!host.ok) return host;
    if (this.controlled) return no('controlled', 'the test host chooses the match settings');
    if (!this.cfg.isPrivate)
      return no(
        'public_room',
        'public rooms use the same settings for everybody; use a private room to choose',
      );
    if (this.phase !== 'lobby') return no('bad_phase', 'settings can only change in the lobby');
    const next = normalizeSettings({ ...this.settings, ...patch });
    // a team mode brings its own clock (and leaving it takes that clock away); the host may still pick a length afterwards
    const clock = formatClock(next);
    if (patch.durationSec === undefined && clock !== formatClock(this.settings))
      next.durationSec = clock ?? DEFAULT_DURATION_SEC;
    const seats = seatsOf(next, this.cfg.seats);
    // nobody is ever dropped by a settings change: the host picks a mode the people in the room fit into
    if (this.list.length > seats)
      return no('too_many_players', `this mode seats ${seats} players and ${this.list.length} are here`);
    this.settings = next;
    return OK;
  }

  /** Host sends everybody back to the lobby after a match (same members, fresh ready marks). */
  rematch(sessionId: string): LobbyResult {
    const host = this.requireHost(sessionId);
    if (!host.ok) return host;
    if (this.controlled)
      return no('controlled', 'the test host decides when the room goes back to the lobby');
    if (this.phase !== 'results') return no('bad_phase', 'a rematch is only possible after a match');
    this.phase = 'lobby';
    for (const m of this.list) {
      m.ready = false;
      m.seat = null;
    }
    this.autoStartAt = !this.cfg.isPrivate && this.list.length > 0 ? this.now() + this.cfg.autoStartMs : null;
    return OK;
  }

  // ---------------------------------------------------------------- clock + match hand-over

  private beginCountdown(): void {
    this.phase = 'countdown';
    this.autoStartAt = null;
    this.countdownEndsAt = this.now() + this.cfg.countdownMs;
  }

  /** Advances time-driven transitions. Call every ~50 ms while the phase is `lobby` or `countdown`. */
  tick(): LobbyTick {
    const now = this.now();
    if (this.phase === 'lobby' && this.autoStartAt !== null && now >= this.autoStartAt) {
      if (this.list.length > 0) {
        this.beginCountdown();
        return { changed: true, begin: false };
      }
      this.autoStartAt = null;
    }
    if (this.phase === 'countdown' && this.countdownEndsAt !== null && now >= this.countdownEndsAt) {
      return { changed: false, begin: true };
    }
    return { changed: false, begin: false };
  }

  /**
   * The countdown ended but the server has no free match slot yet: stay in the countdown (members can still join, nobody
   * leaves their seat) and ask again in `ms`. The view tells the clients (`waitingForSlot`).
   */
  holdCountdown(ms: number): void {
    if (this.phase !== 'countdown') return;
    this.countdownEndsAt = this.now() + ms;
    this.waitingForSlot = true;
  }

  /** Countdown over: assigns seats (humans in join order, then bots) and enters `playing`. */
  begin(): SeatSpec[] {
    if (this.phase !== 'countdown') throw new Error(`cannot begin a match from phase ${this.phase}`);
    this.phase = 'playing';
    this.waitingForSlot = false;
    this.countdownEndsAt = null;
    const seats: SeatSpec[] = this.list.map((m, seat) => {
      m.seat = seat;
      return { name: m.name, characterId: m.characterId, kind: 'human', ...(m.look && { look: m.look }) };
    });
    const difficulty = this.settings.botDifficulty as Difficulty;
    for (let b = 0; seats.length < this.seatCount; b++) {
      seats.push({
        name: botName(b),
        characterId: CHARACTER_IDS[b % CHARACTER_IDS.length]!,
        kind: 'bot',
        difficulty,
      });
    }
    return seats;
  }

  /** The match ended: show results; the host may start a rematch. */
  endMatch(): void {
    if (this.phase === 'playing') this.phase = 'results';
  }

  /** Building the match failed: back to the lobby. */
  abort(): void {
    this.phase = 'lobby';
    this.waitingForSlot = false;
    this.countdownEndsAt = null;
    for (const m of this.list) m.seat = null;
    this.autoStartAt = !this.cfg.isPrivate && this.list.length > 0 ? this.now() + this.cfg.autoStartMs : null;
  }

  // ---------------------------------------------------------------- founder control (test sessions only)

  /**
   * Turns this room into a controlled test (or changes it: lobby phase only). `settings` are the stage, mode, length and bot level the
   * founder chose; they replace the room's settings. Throws when the room is not in the lobby or already holds more humans than the new target.
   */
  configureControlled(
    c: { humans: number; bots: number; label: string; telemetry: boolean },
    settings: RoomSettings,
  ): void {
    if (this.phase !== 'lobby') throw new Error('a test can only be changed in the lobby');
    this.controlled = { ...c };
    this.settings = { ...settings };
    this.autoStartAt = null;
  }

  /** Stage drawn for a "random" test: set just before the match starts. */
  setArena(arenaId: string): void {
    this.settings = { ...this.settings, arenaId };
  }

  /** The founder starts the countdown. The caller has already applied `evaluateStart`. */
  controlStart(): LobbyResult {
    if (!this.controlled) return no('not_controlled', 'this is not a test session');
    if (this.phase !== 'lobby') return no('bad_phase', 'the match is already starting');
    if (this.list.length < 1) return no('empty', 'need at least one player');
    this.beginCountdown();
    return OK;
  }

  /** The founder cancels a pending countdown: back to the lobby, everybody keeps their seat in the room and their ready mark. */
  controlCancel(): LobbyResult {
    if (!this.controlled) return no('not_controlled', 'this is not a test session');
    if (this.phase !== 'countdown') return no('bad_phase', 'there is no countdown to cancel');
    this.phase = 'lobby';
    this.waitingForSlot = false;
    this.countdownEndsAt = null;
    return OK;
  }

  /** The founder sends everybody back to the lobby after a match (fresh ready marks). */
  controlToLobby(): LobbyResult {
    if (!this.controlled) return no('not_controlled', 'this is not a test session');
    if (this.phase !== 'results') return no('bad_phase', 'a match has to finish first');
    this.phase = 'lobby';
    for (const m of this.list) {
      m.ready = false;
      m.seat = null;
    }
    this.autoStartAt = null;
    return OK;
  }

  // ---------------------------------------------------------------- view

  /** The broadcast payload. Never carries session ids; `you` is the receiver's index in `members`. */
  view(code: string, forSessionId: string | null = null): LobbyMsg {
    const now = this.now();
    const members: LobbyMemberView[] = this.list.map((m) => ({
      name: m.name,
      characterId: m.characterId,
      ready: m.ready,
      isHost: m.isHost,
      seat: m.seat,
      connected: m.connected,
      botControlled: m.botControlled,
      // identity is separate from the editable display name: `verified` and the opaque player id come only from a verified ticket
      ...(m.accountId !== null ? { verified: true, playerId: m.accountId } : {}),
    }));
    const you = forSessionId === null ? -1 : this.list.findIndex((m) => m.sessionId === forSessionId);
    return {
      code,
      phase: this.phase,
      private: this.cfg.isPrivate,
      members,
      settings: { ...this.settings },
      countdownMs: this.countdownEndsAt === null ? null : Math.max(0, Math.round(this.countdownEndsAt - now)),
      autoStartMs:
        this.phase === 'lobby' && this.autoStartAt !== null
          ? Math.max(0, Math.round(this.autoStartAt - now))
          : null,
      botsToFill: this.botsToFill,
      ...(this.waitingForSlot && this.phase === 'countdown' ? { waitingForSlot: true } : {}),
      ...(this.controlled
        ? {
            controlled: {
              target: this.controlled.humans,
              botsExpected: this.controlled.bots,
              label: this.controlled.label,
              telemetry: this.controlled.telemetry,
            } satisfies ControlledLobbyView,
          }
        : {}),
      you: you >= 0 ? you : null,
    };
  }
}
