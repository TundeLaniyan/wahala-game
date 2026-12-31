/**
 * QUICK MATCH as the platform knows it (docs/ops/HOSTED_QUICK_MATCH.md).
 *
 * The match server (HMAC-signed call, every few seconds) says which casual room is open, or that none is and why. A signed-in player asks for a
 * ticket and gets one for exactly that room, if it still has a seat. Nothing here creates, configures or starts anything: the server owns the
 * room, and the match server still verifies every ticket (signature, audience, room, single use, two minutes). A server that falls silent is
 * treated as off after `QUICK_MATCH_STALE_MS`, so players are never pointed at a room whose server vanished.
 *
 * In memory on purpose: it is a few seconds old by design, the server repeats it, and a restarted platform learns the picture again within a
 * heartbeat. The issued ticket is recorded like every other (`handoff_tickets`), which is what lets the room's match be reported.
 */
import { ApiError, notFound } from '../errors';
import type { Db } from '../db/types';
import type { HandoffSigner } from '../handoff/signer';
import type { IdentityService } from '../identity/service';
import { capabilitiesFor } from '../identity/capabilities';
import type { Clock } from '../util/clock';

/** An announcement older than this is ignored (the server beats every ~10 s). */
export const QUICK_MATCH_STALE_MS = 45_000;
/** The same player may be given a ticket at most this often (a seat-hogging loop is not "playing"). */
export const QUICK_TICKET_GAP_MS = 4_000;
const ROOM_RE = /^[A-Za-z0-9]{6}$/;

export type QuickState = 'open' | 'busy' | 'paused' | 'off';

export interface QuickAnnouncement {
  state: QuickState;
  roomCode: string | null;
  humans: number;
  maxPlayers: number;
  retryAfterSec: number;
}

export interface QuickStatus {
  /** `open`: a Quick Match can be joined now. `busy`: casual matches are at their limit. `paused`: the host is running an organised test. `off`: not offered. */
  state: QuickState;
  humans: number;
  maxPlayers: number;
  retryAfterSec: number;
  /**
   * A Quick Match is a PUBLIC match (decision RC4): it pays Career XP by the ordinary public rules while Career is switched on here
   * (`PLATFORM_CAREER_ENABLED`), and nothing otherwise. The page says which. The award itself is only ever made from the signed report.
   */
  xpAwarded: boolean;
}

export interface QuickMatchDeps {
  db: Db;
  clock: Clock;
  identity: IdentityService;
  signer: HandoffSigner;
  /** Whether this platform pays Career XP at all (`CareerService.enabled`). */
  careerEnabled: boolean;
}

export class QuickMatchService {
  private last: { a: QuickAnnouncement; at: number } | null = null;
  /** Seats handed out since the last announcement (the server's own count lags by up to a second). */
  private reserved = 0;
  private readonly lastTicket = new Map<string, number>();

  constructor(private readonly d: QuickMatchDeps) {}

  private nowMs(): number {
    return this.d.clock().getTime();
  }

  /** The match server's notice. */
  announce(a: QuickAnnouncement): void {
    if (a.roomCode !== null && !ROOM_RE.test(a.roomCode))
      throw new ApiError('bad_request', 'roomCode must be 6 letters or digits');
    if (a.state === 'open' && a.roomCode === null)
      throw new ApiError('bad_request', 'an open quick match needs a room code');
    this.last = { a, at: this.nowMs() };
    this.reserved = 0;
  }

  private current(): QuickAnnouncement | null {
    if (!this.last || this.nowMs() - this.last.at > QUICK_MATCH_STALE_MS) return null;
    return this.last.a;
  }

  status(): QuickStatus {
    const a = this.current();
    if (!a || a.state === 'off')
      return { state: 'off', humans: 0, maxPlayers: 0, retryAfterSec: 0, xpAwarded: this.d.careerEnabled };
    const full = a.state === 'open' && a.humans + this.reserved >= a.maxPlayers;
    return {
      state: full ? 'busy' : a.state,
      humans: Math.min(a.maxPlayers, a.humans + this.reserved),
      maxPlayers: a.maxPlayers,
      retryAfterSec: full ? Math.max(5, a.retryAfterSec) : a.retryAfterSec,
      xpAwarded: this.d.careerEnabled,
    };
  }

  /** A signed two-minute ticket for the open casual room. 404 when none is offered; 429 when the player is asking too fast; 409 when it is full. */
  async ticket(
    me: string,
  ): Promise<{ ticket: string; roomCode: string; expiresAt: string; audience: string }> {
    const a = this.current();
    if (!a || a.state === 'off') throw notFound();
    const st = this.status();
    if (st.state !== 'open' || a.roomCode === null)
      throw new ApiError(
        'conflict',
        st.state === 'paused'
          ? 'the host is running an organised test right now: try again later'
          : 'every Quick Match is full right now: try again in a moment',
        { retryAfterMs: Math.max(5, st.retryAfterSec) * 1000 },
      );
    const now = this.nowMs();
    const before = this.lastTicket.get(me);
    if (before !== undefined && now - before < QUICK_TICKET_GAP_MS)
      throw new ApiError('rate_limited', 'you are asking too quickly: wait a few seconds', {
        retryAfterMs: QUICK_TICKET_GAP_MS - (now - before),
      });
    if (this.lastTicket.size > 5000) {
      for (const [k, t] of this.lastTicket) if (now - t > QUICK_TICKET_GAP_MS) this.lastTicket.delete(k);
    }
    this.lastTicket.set(me, now);
    const profile = await this.d.identity.profile(me);
    const caps = capabilitiesFor(profile.kind, profile.ageGroup);
    const signed = await this.d.signer.sign({
      sub: me,
      name: profile.displayName,
      char: profile.selectedCharacter,
      room: a.roomCode,
      party: null,
      restricted: !(caps.textChat || caps.voice),
    });
    await this.d.db.query(
      'INSERT INTO handoff_tickets (jti, player_id, party_id, room_code, issued_at, expires_at) VALUES ($1,$2,NULL,$3,$4,$5)',
      [signed.jti, me, a.roomCode, signed.issuedAt, signed.expiresAt],
    );
    this.reserved++;
    return {
      ticket: signed.token,
      roomCode: a.roomCode,
      expiresAt: signed.expiresAt.toISOString(),
      audience: this.d.signer.audience,
    };
  }
}
