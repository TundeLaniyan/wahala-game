/**
 * The optional link between the match server and the player platform (decision MP-PLAT; docs/PLATFORM_MATCH_HANDOFF.md,
 * docs/PLATFORM_INTEGRATION_PLAN.md). Everything here is OFF unless configured, and the match server never waits for it:
 *
 *   tickets   a join / create may carry a signed ticket from the platform (Ed25519 JWT, 120 s). A ticket that is present must
 *             verify (signature, audience, expiry, the room it is bound to, and single use) or the request is refused: it is never
 *             quietly downgraded to a guest. No ticket = a guest, exactly as before.
 *   results   the server (never a client) reports a match to the platform: `started` with the ticketed player ids, `finished` with
 *             the facts of its own simulation. HMAC-signed, fire and forget (2 s timeout, a few retries in memory), idempotent on the
 *             platform side. A platform that is down or slow never delays a tick, a start or a result message.
 *   filter    which of a sender's room mates may receive a preset signal (platform mutes, blocks, restrictions). Cached; an outage
 *             delivers presets (harmless by construction), never free text or voice (there is none).
 *
 * No Colyseus import: unit-testable with injected fetch and clock.
 */
import { createHmac } from 'node:crypto';
import type { TicketClaims, verifyHandoffTicket } from '../../../player-platform/src/handoff/verify';

/** The `room` a platform quick-play ticket names (mirrors `QUICK_ROOM` in the platform's verify module, which is loaded lazily). */
export const QUICK_TICKET_ROOM = '*Q';

// Ticket verification needs `jose`, which lives in player-platform's dependencies. The match server must still start (guest-only, dev,
// CI) on a machine that never installed them, so the verifier is loaded the first time a platform is configured, never at import.
// (Found by the informational online e2e job, which installs only the root and server dependencies.)
const loadVerifier = () => import('../../../player-platform/src/handoff/verify');
const loadRemoteKeys = () => import('../../../player-platform/src/handoff/remote');
type Keys = Parameters<typeof verifyHandoffTicket>[1]['keys'];

export interface PlatformConfig {
  /** `PLATFORM_JWKS_URL`: the platform's public keys. Unset = tickets are not accepted at all. */
  jwksUrl: string | null;
  /** `PLATFORM_HANDOFF_AUDIENCE`, default `wahala-rumble`. */
  audience: string;
  /** `PLATFORM_INTERNAL_URL` (origin of the platform API) + `PLATFORM_MATCH_SERVER_SECRET`: both needed to report and filter. */
  internalUrl: string | null;
  secret: string | null;
  /**
   * `RUMBLE_REQUIRE_TICKET=1` (the hosted private beta, decision FC-1): every matchmaking request from the network must carry a
   * valid platform ticket, so nobody who did not get one from the platform (which only issues them to invited accounts) can
   * reach a room by connecting to this server directly. Quick play (no ticket) is closed. It needs `PLATFORM_JWKS_URL`: a server
   * asked to require tickets that cannot verify any refuses to start (fail closed).
   */
  requireTicket: boolean;
  /**
   * `PLATFORM_QUICK_TICKETS=1` (closed-beta career XP in PUBLIC matches): quick play accepts a platform quick-play ticket, which is the
   * only way a public seat can be tied to a platform player. OFF by default: nothing changes for a server that does not set it
   * (quick play stays ticketless, and a ticket sent there is refused exactly as before). It needs `PLATFORM_JWKS_URL`.
   */
  quickTickets?: boolean;
}

/**
 * Reads the link's configuration from the environment. The server imports no file system module (a deliberate guard,
 * `server/test/requirements.test.ts`): a secret that lives in a file (the hosted deployment's `/run/secrets/...`) is turned into
 * `PLATFORM_MATCH_SERVER_SECRET` by the container's entrypoint, inside the container only (`ops/beta/compose.yml`), exactly as the
 * metrics token is.
 */
export function loadPlatformConfig(env: Record<string, string | undefined> = process.env): PlatformConfig {
  const v = (k: string): string | null => {
    const x = env[k]?.trim();
    return x ? x : null;
  };
  const secret = v('PLATFORM_MATCH_SERVER_SECRET');
  const requireTicket = env.RUMBLE_REQUIRE_TICKET === '1';
  if (requireTicket && !v('PLATFORM_JWKS_URL'))
    throw new Error(
      'RUMBLE_REQUIRE_TICKET=1 needs PLATFORM_JWKS_URL: a server that must check tickets cannot start without the keys',
    );
  const quickTickets = env.PLATFORM_QUICK_TICKETS === '1';
  if (quickTickets && !v('PLATFORM_JWKS_URL'))
    throw new Error(
      'PLATFORM_QUICK_TICKETS=1 needs PLATFORM_JWKS_URL: a server cannot accept tickets it cannot verify',
    );
  return {
    quickTickets,
    jwksUrl: v('PLATFORM_JWKS_URL'),
    audience: v('PLATFORM_HANDOFF_AUDIENCE') ?? 'wahala-rumble',
    internalUrl: v('PLATFORM_INTERNAL_URL')?.replace(/\/+$/, '') ?? null,
    secret,
    requireTicket,
  };
}

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface PlatformDeps {
  fetch?: FetchLike;
  now?: () => number;
  log?: (message: string) => void;
  /** Test hook: a key source instead of the remote JWKS. */
  keys?: Keys;
}

/** What the room stamps on a verified seat (server-side only; a client cannot send these: option keys starting `_` are stripped). */
export interface Verified {
  sub: string;
  name: string;
  restricted: boolean;
  party: string | null;
  /** The outfit look the player owns and wears, and the only fighter it belongs to. */
  look?: { id: string; fighter: string };
}

export type TicketRefusal = 'invalid' | 'wrong_room' | 'replayed' | 'unavailable';

export class PlatformLink {
  readonly tickets: boolean;
  readonly reporting: boolean;
  private readonly injectedKeys: Keys | null;
  private verifier: Promise<{ verify: typeof verifyHandoffTicket; keys: Keys }> | null = null;
  private readonly fetchFn: FetchLike;
  private readonly now: () => number;
  private readonly log: (m: string) => void;
  /** jti -> expiry (ms): a ticket verifies once. Entries are dropped when their ticket would be expired anyway. */
  private readonly used = new Map<string, number>();
  private readonly pending = new Set<Promise<void>>();
  stats = { reported: 0, reportFailed: 0, ticketsAccepted: 0, ticketsRefused: 0, filterFailed: 0 };

  constructor(
    readonly cfg: PlatformConfig,
    deps: PlatformDeps = {},
  ) {
    this.injectedKeys = deps.keys ?? null;
    this.tickets = this.injectedKeys !== null || cfg.jwksUrl !== null;
    this.reporting = cfg.internalUrl !== null && cfg.secret !== null;
    this.fetchFn = deps.fetch ?? ((url, init) => fetch(url, init));
    this.now = deps.now ?? (() => Date.now());
    this.log = deps.log ?? (() => undefined);
  }

  // ------------------------------------------------------------------ tickets

  /** Loads the verifier and the key source once. Rejects when they cannot be loaded (a missing dependency): callers treat that as "tickets unavailable". */
  private load(): Promise<{ verify: typeof verifyHandoffTicket; keys: Keys }> {
    this.verifier ??= (async () => {
      const { verifyHandoffTicket: verify } = await loadVerifier();
      const keys =
        this.injectedKeys ??
        (this.cfg.jwksUrl ? (await loadRemoteKeys()).remoteHandoffKeys(this.cfg.jwksUrl) : null);
      if (!keys) throw new Error('no ticket keys configured');
      return { verify, keys };
    })();
    return this.verifier;
  }

  /**
   * Loads the ticket verifier now. A server that REQUIRES tickets calls this at start-up and refuses to run when it throws: it must
   * never come up unable to check the tickets it demands.
   */
  async ready(): Promise<void> {
    if (this.tickets) await this.load();
  }

  /**
   * Verifies a ticket for a room creation (`roomCode` null: only a host ticket passes) or a join of `roomCode`. Consumes the ticket
   * on success (single use). Never throws.
   */
  async verifyTicket(
    token: unknown,
    roomCode: string | null,
  ): Promise<{ ok: true; who: Verified } | { ok: false; reason: TicketRefusal }> {
    if (!this.tickets) return this.refuse('unavailable');
    let loaded: { verify: typeof verifyHandoffTicket; keys: Keys };
    try {
      loaded = await this.load();
    } catch (e) {
      this.log(`platform tickets unavailable: ${String(e)}`);
      return this.refuse('unavailable');
    }
    this.sweep();
    const r = await loaded.verify(token, {
      keys: loaded.keys,
      audience: this.cfg.audience,
      roomCode,
      now: new Date(this.now()),
    });
    if (!r.ok) return this.refuse(r.reason);
    const claims: TicketClaims = r.claims;
    if (this.used.has(claims.jti)) return this.refuse('replayed');
    // remembered until the ticket could not verify any more (TTL + clock tolerance), then forgotten
    this.used.set(claims.jti, this.now() + 130_000);
    this.stats.ticketsAccepted++;
    return {
      ok: true,
      who: {
        sub: claims.sub,
        name: claims.name,
        restricted: claims.restricted,
        party: claims.party,
        ...(claims.look && { look: { id: claims.look, fighter: claims.char } }),
      },
    };
  }

  private refuse(reason: TicketRefusal): { ok: false; reason: TicketRefusal } {
    this.stats.ticketsRefused++;
    return { ok: false, reason };
  }

  private sweep(): void {
    const t = this.now();
    for (const [jti, until] of this.used) if (until < t) this.used.delete(jti);
  }

  // ------------------------------------------------------------------ signed calls to the platform

  private async post(path: string, body: unknown, timeoutMs: number): Promise<unknown> {
    const { internalUrl, secret } = this.cfg;
    if (!internalUrl || !secret) throw new Error('platform reporting is not configured');
    const raw = JSON.stringify(body);
    const ts = this.now();
    const sig = createHmac('sha256', secret).update(`${ts}.POST.${path}.${raw}`).digest('hex');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await this.fetchFn(`${internalUrl}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-wahala-timestamp': String(ts),
          'x-wahala-signature': sig,
        },
        body: raw,
        signal: ctl.signal,
      });
      if (!res.ok) throw new Error(`platform answered ${res.status}`);
      return await res.json().catch(() => null);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Reports one match fact (`started` / `finished`): fire and forget. Retries a few times in memory with backoff (2 s, 5 s, 15 s,
   * 45 s) on a network error or a 5xx; a 4xx is the platform refusing the content (logged, not retried). Never rejects.
   */
  report(kind: 'started' | 'finished', body: unknown): void {
    if (!this.reporting) return;
    const path = `/internal/v1/matches/${kind}`;
    const run = (async (): Promise<void> => {
      const delays = [0, 2000, 5000, 15_000, 45_000];
      for (let i = 0; i < delays.length; i++) {
        if (delays[i]) await new Promise((r) => setTimeout(r, delays[i]));
        try {
          await this.post(path, body, 2000);
          this.stats.reported++;
          return;
        } catch (e) {
          const m = e instanceof Error ? e.message : String(e);
          const client = /answered 4\d\d/.test(m);
          this.log(`platform ${kind} report failed (attempt ${i + 1}): ${m}`);
          if (client || i === delays.length - 1) {
            this.stats.reportFailed++;
            return;
          }
        }
      }
    })();
    this.pending.add(run);
    void run.finally(() => this.pending.delete(run));
  }

  /**
   * Tells the platform which room is the open founder-controlled TEST SESSION (or that there is none any more), so invited players can ask
   * it for a ticket for that room (`POST /v1/test-session/ticket`) without anybody typing a room code. Signed like a match report. Awaited by
   * the control plane (the panel shows whether testers can really join); a few quick retries, then `false`. Never throws.
   */
  async announceTestSession(
    body: { roomCode: string | null; open: boolean; maxPlayers: number },
    tries = 3,
  ): Promise<boolean> {
    if (!this.reporting) return false;
    for (let i = 0; i < tries; i++) {
      try {
        await this.post('/internal/v1/test-sessions', body, 2000);
        return true;
      } catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        this.log(`platform test-session notice failed (attempt ${i + 1}): ${m}`);
        if (/answered 4\d\d/.test(m)) return false;
        await new Promise((r) => setTimeout(r, 400 * (i + 1)));
      }
    }
    return false;
  }

  /**
   * Tells the platform what QUICK MATCH looks like right now (which casual room is open, or that none is and why). One quick signed call;
   * the caller (the manager) repeats it every few seconds, and the platform treats a silent server as "off". Never throws.
   */
  async announceQuickMatch(body: {
    state: 'open' | 'busy' | 'paused' | 'off';
    roomCode: string | null;
    humans: number;
    maxPlayers: number;
    retryAfterSec: number;
  }): Promise<boolean> {
    if (!this.reporting) return false;
    try {
      await this.post('/internal/v1/quick-match', body, 2000);
      return true;
    } catch (e) {
      this.log(`platform quick-match notice failed: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  /** Test hook: resolves when every report in flight has finished. */
  async idle(): Promise<void> {
    while (this.pending.size > 0) await Promise.allSettled([...this.pending]);
  }

  /**
   * The ids among `recipientIds` that may receive `senderId`'s signals, or null when the platform cannot say (down, slow, not
   * configured): the caller then falls back to "deliver presets". `senderAllowed: false` means the sender is restricted.
   */
  async filter(
    senderId: string,
    recipientIds: readonly string[],
  ): Promise<{ senderAllowed: boolean; recipients: Set<string> } | null> {
    if (!this.reporting) return null;
    try {
      const r = (await this.post(
        '/internal/v1/comms/filter',
        { senderId, recipientIds: recipientIds.slice(0, 64), kind: 'signal' },
        800,
      )) as { senderAllowed?: unknown; recipients?: unknown } | null;
      if (!r || typeof r.senderAllowed !== 'boolean' || !Array.isArray(r.recipients)) return null;
      return {
        senderAllowed: r.senderAllowed,
        recipients: new Set(r.recipients.filter((x): x is string => typeof x === 'string')),
      };
    } catch {
      this.stats.filterFailed++;
      return null;
    }
  }
}
