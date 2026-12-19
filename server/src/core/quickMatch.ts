/**
 * QUICK MATCH (docs/ops/HOSTED_QUICK_MATCH.md): a casual beta match a guest can join whenever the hosted server is running, with nobody
 * opening a room for them. The SERVER decides everything: whether a casual room exists, which one is open, when it starts, how many may
 * play at once. A guest only ever asks the player platform for a ticket for "the open casual room"; the platform learns which room that is
 * from this manager's signed announcements (the same path the founder's test room uses), so no client can name, create, configure, start or
 * keep a room, and no administrative power is involved.
 *
 * Pure rules: no Colyseus import, no I/O, injected clock and room access, so the capacity logic is unit-tested to the letter.
 *
 * What it guarantees (each one a test in server/test/quickmatch.test.ts):
 *  - at most `maxPlaying` casual matches counting down or playing, and at most ONE open (joinable) casual lobby;
 *  - nothing is created while paused (an organised Control Centre test is open) or disabled; an EMPTY open lobby is closed on pause, a lobby with
 *    people in it is left to finish its short fill window and its match (a running match is never cut);
 *  - a failed creation (the guard says the server is full) backs off instead of retrying in a loop;
 *  - the platform is told the truth every few seconds, and a vanished server stops being advertised there (its notices expire).
 */
export interface QuickMatchConfig {
  /** `RUMBLE_QUICK_MATCH=1`. Off = the feature does not exist (nothing is created, nothing announced as open). */
  enabled: boolean;
  /** Humans one casual room admits (2..32). The rest of the 32 fighters are server bots. */
  maxHumans: number;
  /** Casual matches that may count down or play at the same time (1..maxPlayingRooms of the server). */
  maxPlaying: number;
  /** The open lobby starts this long after its first human joined (a full lobby starts at once). */
  fillSec: number;
  /** Match length (an allowed duration). */
  durationSec: number;
  /** How long the results stay before the room closes (a casual room is never kept for a rematch). */
  resultsLingerSec: number;
}

export const QUICK_DEFAULTS: QuickMatchConfig = {
  enabled: false,
  maxHumans: 16,
  maxPlaying: 1,
  fillSec: 25,
  durationSec: 180,
  resultsLingerSec: 45,
};

/** Casual matches award nothing: no XP, rating, rank or reward exists in the match record they produce. Pinned by tests. */
export const QUICK_MATCH_XP = 0 as const;

export function loadQuickMatchConfig(
  env: Record<string, string | undefined> = process.env,
): QuickMatchConfig {
  const int = (k: string, d: number, lo: number, hi: number): number => {
    const raw = env[k]?.trim();
    if (!raw) return d;
    if (!/^\d{1,5}$/.test(raw)) throw new Error(`${k} must be a whole number from ${lo} to ${hi}`);
    const n = Number(raw);
    if (n < lo || n > hi) throw new Error(`${k} must be a whole number from ${lo} to ${hi}`);
    return n;
  };
  const flag = env.RUMBLE_QUICK_MATCH?.trim();
  if (flag !== undefined && flag !== '' && flag !== '0' && flag !== '1')
    throw new Error('RUMBLE_QUICK_MATCH must be 0 or 1');
  return {
    enabled: flag === '1',
    maxHumans: int('RUMBLE_QUICK_MAX_HUMANS', QUICK_DEFAULTS.maxHumans, 2, 32),
    maxPlaying: int('RUMBLE_QUICK_MAX_PLAYING', QUICK_DEFAULTS.maxPlaying, 1, 8),
    fillSec: int('RUMBLE_QUICK_FILL_SEC', QUICK_DEFAULTS.fillSec, 5, 300),
    durationSec: int('RUMBLE_QUICK_DURATION_SEC', QUICK_DEFAULTS.durationSec, 60, 600),
    resultsLingerSec: QUICK_DEFAULTS.resultsLingerSec,
  };
}

export type QuickPhase = 'lobby' | 'countdown' | 'playing' | 'results';

/** What the manager may see of one casual room. */
export interface QuickRoomView {
  code: string;
  phase: QuickPhase;
  humans: number;
  maxHumans: number;
}

/** What the platform is told (HMAC-signed, `POST /internal/v1/quick-match`). */
export interface QuickAnnouncement {
  /** `open`: a ticket may be issued for `roomCode`. `busy`: casual matches are at their cap, try again. `paused`: an organised test is on. `off`. */
  state: 'open' | 'busy' | 'paused' | 'off';
  roomCode: string | null;
  humans: number;
  maxPlayers: number;
  /** A hint for the page: when to ask again. */
  retryAfterSec: number;
}

export interface QuickMatchIO {
  now(): number;
  /** The casual rooms that still exist, as the manager's own rooms (it never sees anybody else's). */
  rooms(): QuickRoomView[];
  /** Creates one casual lobby; resolves with its code. Rejects when the server cannot (global caps): the manager backs off. */
  create(): Promise<string>;
  /** Closes an EMPTY casual lobby. */
  closeEmpty(code: string): void;
  /** True while an organised (Control Centre) test is open: no casual room is created, no ticket is issued. */
  paused(): boolean;
  /** Tells the platform; resolves false when it could not be reached (the manager just tries again on the next beat). */
  announce(a: QuickAnnouncement): Promise<boolean>;
  log?(message: string): void;
}

const HEARTBEAT_MS = 10_000;
const BACKOFF_MS = 15_000;
const MIN_CREATE_GAP_MS = 1500;

export class QuickMatchManager {
  private lastAnnounced: string | null = null;
  private lastAnnounceAt = -Infinity;
  private lastCreateAt = -Infinity;
  private backoffUntil = -Infinity;
  private creating = false;
  /** Counters for /metrics and the Control Centre. */
  readonly stats = { created: 0, createFailed: 0, closedEmpty: 0, announceFailed: 0 };

  constructor(
    readonly cfg: QuickMatchConfig,
    private readonly io: QuickMatchIO,
  ) {}

  /** The state the manager would announce right now (also what the Control Centre shows). */
  status(): QuickAnnouncement {
    if (!this.cfg.enabled)
      return { state: 'off', roomCode: null, humans: 0, maxPlayers: 0, retryAfterSec: 0 };
    const rooms = this.io.rooms();
    const open = this.openRoom(rooms);
    if (this.io.paused())
      return { state: 'paused', roomCode: null, humans: 0, maxPlayers: 0, retryAfterSec: 60 };
    if (open)
      return {
        state: 'open',
        roomCode: open.code,
        humans: open.humans,
        maxPlayers: open.maxHumans,
        retryAfterSec: 0,
      };
    return { state: 'busy', roomCode: null, humans: 0, maxPlayers: 0, retryAfterSec: 20 };
  }

  private openRoom(rooms: QuickRoomView[]): QuickRoomView | null {
    return rooms.find((r) => r.phase === 'lobby' && r.humans < r.maxHumans) ?? null;
  }

  /** One beat (call every second or so): create / close / announce. Never throws. */
  async tick(): Promise<void> {
    try {
      if (!this.cfg.enabled) return this.beat();
      const now = this.io.now();
      const rooms = this.io.rooms();
      const paused = this.io.paused();
      if (paused) {
        for (const r of rooms)
          if (r.phase === 'lobby' && r.humans === 0) {
            this.io.closeEmpty(r.code);
            this.stats.closedEmpty++;
          }
      } else if (
        !this.creating &&
        now >= this.backoffUntil &&
        now - this.lastCreateAt >= MIN_CREATE_GAP_MS &&
        this.openRoom(rooms) === null
      ) {
        const running = rooms.filter((r) => r.phase === 'countdown' || r.phase === 'playing').length;
        // a casual room still showing its results does not hold a match slot; only matches that run do
        if (running < this.cfg.maxPlaying && rooms.filter((r) => r.phase === 'lobby').length === 0) {
          this.creating = true;
          this.lastCreateAt = now;
          try {
            const code = await this.io.create();
            this.stats.created++;
            this.io.log?.(`quick match: opened a casual lobby (${code.length} chars)`);
          } catch (e) {
            this.stats.createFailed++;
            this.backoffUntil = now + BACKOFF_MS;
            this.io.log?.(`quick match: could not open a casual lobby (${String(e)}); waiting`);
          } finally {
            this.creating = false;
          }
        }
      }
      await this.beat();
    } catch (e) {
      this.io.log?.(`quick match: ${String(e)}`);
    }
  }

  /** Announces when the picture changed or the last notice is getting old (the platform expires a silent server). */
  private async beat(): Promise<void> {
    const a = this.status();
    const key = `${a.state}|${a.roomCode ?? ''}|${a.humans}|${a.maxPlayers}`;
    const now = this.io.now();
    if (key === this.lastAnnounced && now - this.lastAnnounceAt < HEARTBEAT_MS) return;
    this.lastAnnounceAt = now;
    const ok = await this.io.announce(a);
    if (ok) this.lastAnnounced = key;
    else {
      this.lastAnnounced = null;
      this.stats.announceFailed++;
    }
  }

  /** The server is shutting down: say so, so nobody is pointed at a room that is about to close. */
  async shutdown(): Promise<void> {
    await this.io
      .announce({ state: 'off', roomCode: null, humans: 0, maxPlayers: 0, retryAfterSec: 0 })
      .catch(() => false);
  }
}
