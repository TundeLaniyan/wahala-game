/**
 * The online City Rumble flow (docs/ONLINE_INTEGRATION.md, decision ON10): one Zustand store plus the actions that drive a
 * `RumbleSession` and turn its events into the screen the player sees (entry -> connecting -> room -> loading -> match ->
 * results, or error). Everything the outside world offers (the session, the match hand-over, navigation, storage, the
 * endpoint, the clock) is injected, so the whole flow is unit-tested without a socket, a DOM or the game session. The
 * production wiring is `src/app/rumbleOnline.ts`. Online chunk only.
 *
 * The server is the only authority: this layer shows what the session reports and sends the player's requests
 * (create / join / ready / start / settings / rematch / leave); it never decides a lobby fact or a match result.
 */
import { create } from 'zustand';
import type {
  ConnStatus,
  JoinInfo,
  OpenRequest,
  RumbleSession,
  RumbleSessionEvents,
} from '../net/client/types';
import { DEFAULT_QUICK_MODE, parseBusy } from '../net/protocol';
import type {
  LobbyMsg,
  QuickMode,
  ResultsMsg,
  SettingsMsg,
  SignalInMsg,
  TelemetryMsg,
  FeedbackMsg,
} from '../net/protocol';
import { signalAllowed, signalLabel, signalPlace } from '../online/platform/signals';
import type { RemoteMatchDriver, RemoteStatus } from './remoteMatch';
import { NAME_STORAGE_KEY, codeView, initialName, nameCheck, roomCodeFromSearch } from './rumbleEntryInput';
import type { FailReason } from './rumbleEntryInput';

export type FlowStep = 'entry' | 'connecting' | 'room' | 'loading' | 'match' | 'results' | 'error';

export interface FlowError {
  reason: FailReason | 'not-configured';
  detail: string | null;
  /** The server's retry hint in seconds (`server-busy`, `rate-limited`), else null. */
  retryAfterSec?: number | null;
}

export interface FlowNotice {
  /** Increases with every notice, so a view can dismiss exactly the one it showed. */
  id: number;
  code: string;
  message: string;
}

/** One relayed quick signal, as the room panels and the HUD rail show it (the label is looked up by id). */
export interface SignalFeedItem {
  /** Increases with every signal received. */
  key: number;
  id: string;
  label: string;
  /** The sender's name as the server gave it (React text, never HTML). */
  name: string;
  /** The sender's seat in a running match, else null. */
  seat: number | null;
  /** This client sent it. */
  mine: boolean;
  at: number;
}

/** How many received signals the panels keep (newest last). */
export const SIGNAL_FEED_MAX = 6;
/** The client sends the same signal at most this often (the server has its own limits; this only spares a click storm). */
export const SIGNAL_REPEAT_MS = 2000;

export interface RumbleOnlineState {
  step: FlowStep;
  /** The entry form. */
  name: string;
  codeInput: string;
  /** QUICK PLAY mode the player picked (in memory only): public rooms are matched by it. */
  quickMode: QuickMode;
  /** Latest lobby message and the clock reading when it arrived (countdowns tick locally between messages). */
  lobby: LobbyMsg | null;
  lobbyAt: number;
  /** The seat the server gave this client (welcome), null in the lobby. */
  seat: number | null;
  /** The room code as soon as the server told it (welcome), before the first lobby message. */
  roomCode: string | null;
  notice: FlowNotice | null;
  results: ResultsMsg | null;
  status: ConnStatus;
  statusDetail: string;
  error: FlowError | null;
  /** An online match (or its results / failure) is on the game screen: the overlay shows. */
  inMatch: boolean;
  /** The room screen is asking "leave this room?" (Back / Esc). */
  confirmLeave: boolean;
  /** The session is the in-memory fake (no server): views say so. */
  fake: boolean;
  /** The current room was opened with a platform ticket (the party's private room). */
  ticketed: boolean;
  /** The id of the match in this room (from the server's match descriptor / results), null before the first match. */
  matchId: string | null;
  /** Received quick signals, newest last (at most SIGNAL_FEED_MAX), already without locally muted senders. */
  signals: SignalFeedItem[];
  /**
   * Names whose signals this browser hides for the rest of the page (a guest has no platform id, so a mute of a guest is
   * local only; a platform mute is also applied here at once). Never stored, never sent.
   */
  localMutes: string[];
  /** The server said this player may not send signals right now: the picker is hidden. */
  signalsBlocked: boolean;
  /**
   * The player ticked "share performance details with the test host" (OFF by default, forgotten when the room is left). Only a
   * founder-controlled test session ever reads what is sent: frame rate, ping and a coarse device class, never a name or address.
   */
  shareTelemetry: boolean;
}

export interface FlowDeps {
  createSession(events: RumbleSessionEvents): RumbleSession;
  /** Hands the match over to the game (`commands.startRemote`). */
  startRemote(driver: RemoteMatchDriver): void;
  /** Starts loading an arena's 3D models (a no-op when loaded): the room does it as soon as the lobby names the arena. */
  prefetch?(arenaId: string): void;
  /** The build's endpoint, or null when online is not configured. */
  endpoint(): string | null;
  /** The fighter chosen in the game (GameSettings.character). */
  character(): string;
  storage: { get(key: string): string | null; set(key: string, value: string): void };
  search(): string;
  now(): number;
  fake: boolean;
  /**
   * Optional: a single-use quick-play ticket (null when there is none to give). Without one Quick Play is the anonymous guest
   * join it always was; the seat is simply not credited by the platform.
   */
  quickTicket?(): Promise<string | null>;
  /** Optional: a signal arrived while a match is on screen (the HUD rail shows it beside the board). */
  onMatchSignal?(item: SignalFeedItem): void;
  nav: {
    /** Shows the online flow over the menu (opens the menu screen). */
    show(): void;
    /** Hides it and shows Home. */
    home(): void;
    /** Leaves a match for the room screen of the menu. */
    toRoom(): void;
    /** Leaves a match for Home. */
    toTitle(): void;
    /** The existing Fighter screen. */
    chooseFighter(): void;
    /** Whether the online overlay (chip, banner, results) is wanted on the game screen. */
    overlay(active: boolean): void;
  };
}

const INITIAL: RumbleOnlineState = {
  step: 'entry',
  name: 'Player',
  codeInput: '',
  quickMode: DEFAULT_QUICK_MODE,
  lobby: null,
  lobbyAt: 0,
  seat: null,
  roomCode: null,
  notice: null,
  results: null,
  status: 'idle',
  statusDetail: '',
  error: null,
  inMatch: false,
  confirmLeave: false,
  fake: false,
  ticketed: false,
  matchId: null,
  signals: [],
  localMutes: [],
  signalsBlocked: false,
  shareTelemetry: false,
};

export function createRumbleOnlineFlow(deps: FlowDeps) {
  const useFlow = create<RumbleOnlineState>(() => ({ ...INITIAL, fake: deps.fake }));
  const set = useFlow.setState;
  const get = useFlow.getState;

  let session: RumbleSession | null = null;
  let driver: RemoteMatchDriver | null = null;
  /** Bumped for every new session: events of an older one are ignored. */
  let generation = 0;
  let lastRequest: OpenRequest | null = null;
  /** For a ticketed request: how to get a NEW ticket (a ticket is single-use: a retry never re-sends the old one). */
  let refetchTicket: (() => Promise<string | null>) | null = null;
  /** The one automatic retry after a ticket refusal has been used for this request. */
  let ticketRetried = false;
  let noticeId = 0;
  let signalKey = 0;
  const lastSent = new Map<string, number>();

  const dropSession = (): void => {
    generation++;
    const old = session;
    session = null;
    driver = null;
    if (old) void old.leave().catch(() => undefined);
  };

  const fresh = (): Partial<RumbleOnlineState> => ({
    ...INITIAL,
    fake: deps.fake,
    // local mutes last for the page, whatever room comes next
    localMutes: get().localMutes,
    name: initialName(deps.storage.get(NAME_STORAGE_KEY)),
    codeInput: roomCodeFromSearch(deps.search()) ?? '',
  });

  function eventsFor(mine: number): RumbleSessionEvents {
    const live = (): boolean => mine === generation;
    return {
      status(status, detail) {
        if (!live()) return;
        set({ status, statusDetail: detail });
      },
      welcome(msg) {
        if (!live()) return;
        set({
          seat: msg.seat,
          roomCode: msg.roomCode,
          ...(msg.descriptor ? { matchId: msg.descriptor.matchId } : {}),
        });
      },
      lobby(msg) {
        if (!live()) return;
        const s = get();
        // the arena is known while the players wait: its models load now, so the match start is not a long first-frame stall
        // behind a loading screen (a stalled page also risks a dropped connection)
        if (msg.settings.arenaId !== s.lobby?.settings.arenaId) deps.prefetch?.(msg.settings.arenaId);
        const patch: Partial<RumbleOnlineState> = { lobby: msg, lobbyAt: deps.now(), roomCode: msg.code };
        if (s.step === 'results' || s.step === 'match') {
          if (msg.phase === 'lobby') {
            // a rematch: back to the room, same members
            driver = null;
            deps.nav.overlay(false);
            deps.nav.toRoom();
            Object.assign(patch, {
              step: 'room',
              results: null,
              inMatch: false,
              error: null,
              confirmLeave: false,
            });
          }
        } else if (s.step === 'connecting' || s.step === 'room' || s.step === 'loading') {
          if (msg.phase === 'playing') patch.step = driver ? 'match' : 'loading';
          else if (msg.phase === 'lobby' || msg.phase === 'countdown') patch.step = 'room';
        }
        set(patch);
      },
      notice(msg) {
        if (!live()) return;
        // the server's busy / limit notices carry a machine part (`server_busy;retry=20;`): the player reads only the words
        const busy = parseBusy(msg.message);
        set({
          notice: { id: ++noticeId, code: msg.code, message: busy ? busy.text : msg.message },
          // a sender the platform restricted is told so by the server: the picker hides until the room changes
          ...(/restrict/i.test(msg.code) ? { signalsBlocked: true } : {}),
        });
      },
      signal(msg: SignalInMsg) {
        if (!live()) return;
        const label = signalLabel(msg.id);
        if (label === null) return; // an id this client does not know is never shown
        const s = get();
        if (s.localMutes.includes(msg.name)) return;
        const you = s.lobby && s.lobby.you !== null ? s.lobby.members[s.lobby.you] : undefined;
        const mine = you !== undefined && (msg.seat !== null ? msg.seat === you.seat : msg.name === you.name);
        const item: SignalFeedItem = {
          key: ++signalKey,
          id: msg.id,
          label,
          name: String(msg.name).slice(0, 40),
          seat: msg.seat,
          mine,
          at: deps.now(),
        };
        set({ signals: [...s.signals, item].slice(-SIGNAL_FEED_MAX) });
        if (s.step === 'match') deps.onMatchSignal?.(item);
      },
      results(msg) {
        if (!live()) return;
        deps.nav.overlay(true);
        set({ results: msg, matchId: msg.matchId, step: 'results', inMatch: true, confirmLeave: false });
      },
      matchReady(d) {
        if (!live()) return;
        driver = d;
        deps.nav.overlay(true);
        set({ step: 'match', inMatch: true, confirmLeave: false, error: null });
        deps.startRemote(d);
      },
      failed(reason, detail, retryAfterSec) {
        if (!live()) return;
        // a server that does not take quick-play tickets (or one that expired): play as the anonymous guest, once
        if (reason === 'ticket' && lastRequest?.kind === 'quick' && lastRequest.ticket) {
          const { ticket: _used, ...plain } = lastRequest;
          void _used;
          begin(plain);
          return;
        }
        // the server did not take the platform ticket (expired / used): ONE automatic retry with a NEW ticket
        if (reason === 'ticket' && refetchTicket && !ticketRetried && lastRequest) {
          ticketRetried = true;
          const req = lastRequest;
          void refetchTicket().then((ticket) => {
            if (mine !== generation) return;
            if (ticket && req.kind !== 'quick') begin({ ...req, ticket }, true);
            else
              set({
                step: 'error',
                error: { reason: 'ticket', detail: detail || null, retryAfterSec: null },
                confirmLeave: false,
              });
          });
          return;
        }
        set({
          step: 'error',
          error: { reason, detail: detail || null, retryAfterSec: retryAfterSec ?? null },
          confirmLeave: false,
        });
      },
    };
  }

  /**
   * Opens a room. `keepTicketState` is true only for the automatic ticket retry (the refetch source and the used retry stay);
   * any other request starts clean, and an unticketed one forgets the refetch source.
   */
  function begin(req: OpenRequest, keepTicketState = false): void {
    if (deps.endpoint() === null) {
      set({ step: 'error', error: { reason: 'not-configured', detail: null } });
      return;
    }
    dropSession();
    lastRequest = req;
    const ticketed = req.kind !== 'quick' && !!req.ticket;
    if (!keepTicketState) ticketRetried = false;
    if (!ticketed) refetchTicket = null;
    const mine = generation;
    const s = createSessionSafely(mine);
    session = s;
    set({
      step: get().inMatch ? get().step : 'connecting',
      error: null,
      notice: null,
      status: 'connecting',
      statusDetail: '',
      confirmLeave: false,
      ticketed,
      signals: [],
      signalsBlocked: false,
      matchId: null,
    });
    void s.open(req).catch((e: unknown) => {
      if (mine !== generation) return;
      set({
        step: 'error',
        error: { reason: 'unknown', detail: e instanceof Error ? e.message : String(e) },
      });
    });
  }

  function createSessionSafely(mine: number): RumbleSession {
    return deps.createSession(eventsFor(mine));
  }

  /** Validated join info for an entry action, or null (the form shows why). */
  function who(): JoinInfo | null {
    const check = nameCheck(get().name);
    if (!check.ok) return null;
    deps.storage.set(NAME_STORAGE_KEY, check.name);
    return { name: check.name, characterId: deps.character() };
  }

  const actions = {
    /** Shows the entry screen (fresh form unless a room is still open). */
    open(): void {
      const step = get().step;
      if (step === 'entry' || step === 'error' || step === 'connecting') {
        dropSession();
        set(fresh());
      }
      deps.nav.show();
    },
    /** Leaves any room and hides the flow (Home). */
    close(): void {
      dropSession();
      deps.nav.overlay(false);
      set(fresh());
      deps.nav.home();
    },
    setName(name: string): void {
      set({ name: name.slice(0, 64) });
    },
    setCodeInput(raw: string): void {
      set({ codeInput: codeView(raw).text });
    },
    createRoom(): void {
      const w = who();
      if (w) begin({ kind: 'create', who: w });
    },
    joinRoom(): void {
      const w = who();
      const code = codeView(get().codeInput).code;
      if (w && code) begin({ kind: 'join', who: w, code });
    },
    /**
     * Opens the party's private room with a platform ticket (src/online/platform/controller.ts): `create` with the leader's
     * host ticket, `join` with a member ticket. `refetch` gives a NEW ticket for the one retry after a ticket refusal and
     * for "Try again". The name is the entry field's (the server uses the ticket's platform nickname anyway).
     */
    openTicketed(
      req: { kind: 'create' } | { kind: 'join'; code: string },
      ticket: string,
      refetch: () => Promise<string | null>,
    ): void {
      const check = nameCheck(get().name);
      const w: JoinInfo = { name: check.ok ? check.name : 'Player', characterId: deps.character() };
      refetchTicket = refetch;
      begin(
        req.kind === 'create'
          ? { kind: 'create', who: w, ticket }
          : { kind: 'join', who: w, code: req.code, ticket },
      );
    },
    /**
     * Sends a preset quick signal when the room's phase allows that id (lobby / results: lobby signals; a match: match or
     * team signals). The same id at most once per SIGNAL_REPEAT_MS. Returns whether it was sent.
     */
    sendSignal(id: string): boolean {
      const s = get();
      if (!session || s.status !== 'connected' || !s.lobby || s.signalsBlocked) return false;
      if (!signalAllowed(id, signalPlace(s.lobby.phase, s.lobby.settings.game))) return false;
      const now = deps.now();
      const last = lastSent.get(id);
      if (last !== undefined && now - last < SIGNAL_REPEAT_MS) return false;
      lastSent.set(id, now);
      session.sendSignal(id);
      return true;
    },
    /** Hides this name's signals for the rest of the page (and the ones already shown). */
    muteLocal(name: string): void {
      const s = get();
      if (s.localMutes.includes(name)) return;
      set({ localMutes: [...s.localMutes, name], signals: s.signals.filter((x) => x.name !== name) });
    },
    unmuteLocal(name: string): void {
      set({ localMutes: get().localMutes.filter((n) => n !== name) });
    },
    setQuickMode(mode: QuickMode): void {
      set({ quickMode: mode });
    },
    setShareTelemetry(on: boolean): void {
      set({ shareTelemetry: on });
    },
    /** One opt-in performance report (the overlay's collector calls this; it does nothing unless the player opted in). */
    sendTelemetry(msg: TelemetryMsg): boolean {
      const s = get();
      if (!session || !s.shareTelemetry || !s.lobby?.controlled?.telemetry || s.status !== 'connected')
        return false;
      session.telemetry(msg);
      return true;
    },
    /** The results-screen form (controlled test sessions only): sent once, when the player presses Send. */
    sendFeedback(answers: Omit<FeedbackMsg, 'matchId'>): boolean {
      const s = get();
      if (!session || !s.results || !s.lobby?.controlled || s.status !== 'connected') return false;
      session.feedback({ matchId: s.results.matchId, ...answers });
      return true;
    },
    quickPlay(): void {
      const w = who();
      if (!w) return;
      const mode = get().quickMode;
      const getTicket = deps.quickTicket;
      if (!getTicket) return begin({ kind: 'quick', who: w, mode });
      // ask for the quick-play ticket first (a few seconds at most), then open: a failed or slow platform means a guest seat
      dropSession();
      const mine = generation;
      set({
        ...fresh(),
        name: get().name,
        codeInput: get().codeInput,
        quickMode: mode,
        step: 'connecting',
        status: 'connecting',
      });
      const slow = new Promise<null>((r) => setTimeout(() => r(null), 4000));
      void Promise.race([getTicket().catch(() => null), slow]).then((ticket) => {
        if (mine !== generation) return; // the player left or asked for something else meanwhile
        begin({ kind: 'quick', who: w, mode, ...(ticket ? { ticket } : {}) });
      });
    },
    chooseFighter(): void {
      deps.nav.chooseFighter();
    },
    ready(on: boolean): void {
      session?.ready(on);
    },
    start(): void {
      session?.start();
    },
    rematch(): void {
      session?.rematch();
    },
    settings(patch: SettingsMsg): void {
      session?.settings(patch);
    },
    /** Back / Esc in the room: ask first. */
    requestLeave(): void {
      set({ confirmLeave: true });
    },
    cancelLeave(): void {
      set({ confirmLeave: false });
    },
    /** LEAVE ROOM (confirmed): back to the entry screen. */
    leaveRoom(): void {
      dropSession();
      deps.nav.overlay(false);
      set({ ...fresh(), name: get().name, codeInput: get().codeInput, quickMode: get().quickMode });
    },
    /**
     * The game's own menu left an online match (Pause > Exit match): leave the room and reset the flow. The game has already
     * gone to the title, so no navigation here.
     */
    matchExited(): void {
      dropSession();
      deps.nav.overlay(false);
      set(fresh());
    },
    /** Leaves the room and the match for Home (results "Back to menu"). */
    backToMenu(): void {
      dropSession();
      deps.nav.overlay(false);
      set(fresh());
      deps.nav.toTitle();
    },
    /** Try again: rejoins the current room when there is one, else repeats the last request. */
    retry(): void {
      const s = get();
      const req = lastRequest;
      if (!req) {
        actions.dismissError();
        return;
      }
      const code = s.lobby?.code ?? s.roomCode;
      const wasTicketed = req.kind !== 'quick' && !!req.ticket;
      const next: OpenRequest =
        code && req.kind !== 'join'
          ? { kind: 'join', who: req.who, code, ...(wasTicketed ? { ticket: req.ticket } : {}) }
          : req;
      // a ticket is single-use: "Try again" never re-sends it; it asks the platform for a new one first (a ticketed
      // room is never silently re-entered as an anonymous guest)
      const source = refetchTicket;
      if (wasTicketed && next.kind !== 'quick' && source) {
        set({ step: 'connecting', error: null });
        const mine = generation;
        void source().then((ticket) => {
          if (mine !== generation) return;
          if (ticket) {
            refetchTicket = source;
            begin({ ...next, ticket });
          } else
            set({
              step: 'error',
              error: { reason: 'ticket', detail: null, retryAfterSec: null },
              confirmLeave: false,
            });
        });
        return;
      }
      if (wasTicketed) {
        // no way to get a new ticket: never re-send the used one
        set({
          step: 'error',
          error: { reason: 'ticket', detail: null, retryAfterSec: null },
          confirmLeave: false,
        });
        return;
      }
      begin(next);
    },
    dismissError(): void {
      if (get().inMatch) {
        actions.backToMenu();
        return;
      }
      dropSession();
      set({ step: 'entry', error: null, lobby: null, status: 'idle', statusDetail: '', confirmLeave: false });
    },
    dismissNotice(id: number): void {
      if (get().notice?.id === id) set({ notice: null });
    },
    /**
     * Esc / gamepad B on the online screens. Returns true when it did something. Entry: leave the flow (Home). Room: ask
     * to leave (a second press cancels). Connecting / loading / error: back to the entry.
     */
    back(): boolean {
      const s = get();
      switch (s.step) {
        case 'entry':
          actions.close();
          return true;
        case 'room':
          if (s.confirmLeave) actions.cancelLeave();
          else actions.requestLeave();
          return true;
        case 'connecting':
        case 'loading':
          actions.leaveRoom();
          return true;
        case 'error':
          actions.dismissError();
          return true;
        default:
          return false;
      }
    },
    /** The live match connection (the HUD chip and the loading view read it); null before a driver exists. */
    driverStatus(): RemoteStatus | null {
      return driver ? driver.status() : null;
    },
    /** This client's seat in the match: the lobby's seat, else the welcome's, else the driver's. */
    youSeat(): number | null {
      const s = get();
      const m = s.lobby && s.lobby.you !== null ? s.lobby.members[s.lobby.you] : undefined;
      return m?.seat ?? s.seat ?? driver?.localId ?? null;
    },
    hasSession(): boolean {
      return session !== null;
    },
  };

  return { useFlow, actions };
}

export type RumbleOnlineFlow = ReturnType<typeof createRumbleOnlineFlow>;
