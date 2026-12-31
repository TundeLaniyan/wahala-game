/**
 * The open founder-controlled test session, as the platform knows it (docs/ops/CONTROL_CENTRE.md).
 *
 * The match server (HMAC-signed call) says "this room is the open test" or "there is none"; a signed-in, invited player asks for a ticket and
 * gets one for exactly that room. Nothing else changes about admission: the match server still verifies the ticket's signature, audience,
 * room and single use, and the room itself holds only the humans the test expects. No session = no ticket (404, the same answer as an
 * unknown route), so the endpoint cannot be used to learn anything while no test runs.
 */
import { ApiError, notFound } from '../errors';
import type { Db } from '../db/types';
import type { HandoffSigner } from '../handoff/signer';
import type { IdentityService } from '../identity/service';
import { capabilitiesFor } from '../identity/capabilities';
import { HOUR, addMs } from '../util/clock';
import type { Clock } from '../util/clock';

/** An open session older than this is treated as closed (a match server that vanished cannot leave testers pointed at a dead room). */
export const TEST_SESSION_MAX_AGE_MS = 24 * HOUR;
const ROOM_RE = /^[A-Za-z0-9]{6}$/;

export interface TestSessionDeps {
  db: Db;
  clock: Clock;
  identity: IdentityService;
  signer: HandoffSigner;
}

export class TestSessionService {
  constructor(private readonly d: TestSessionDeps) {}

  /** The match server's notice. `roomCode: null` + `open: false` = "this server just started: there is no test room". */
  async announce(roomCode: string | null, open: boolean, maxPlayers: number): Promise<void> {
    const now = this.d.clock();
    if (roomCode !== null && !ROOM_RE.test(roomCode))
      throw new ApiError('bad_request', 'roomCode must be 6 letters or digits');
    await this.d.db.tx(async (q) => {
      if (roomCode === null) {
        await q.query('UPDATE test_sessions SET closed_at = $1 WHERE closed_at IS NULL', [now]);
        return;
      }
      if (!open) {
        await q.query('UPDATE test_sessions SET closed_at = $2 WHERE room_code = $1 AND closed_at IS NULL', [
          roomCode,
          now,
        ]);
        return;
      }
      // one open session: opening another closes any other; announcing the same room again only updates its size
      await q.query('UPDATE test_sessions SET closed_at = $2 WHERE closed_at IS NULL AND room_code <> $1', [
        roomCode,
        now,
      ]);
      await q.query(
        `INSERT INTO test_sessions (room_code, max_players, opened_at) VALUES ($1, $2, $3)
         ON CONFLICT (room_code) DO UPDATE SET max_players = EXCLUDED.max_players, closed_at = NULL`,
        [roomCode, Math.min(32, Math.max(1, Math.round(maxPlayers))), now],
      );
    });
  }

  private async open(): Promise<{ room_code: string; max_players: number } | null> {
    const since = addMs(this.d.clock(), -TEST_SESSION_MAX_AGE_MS);
    const r = await this.d.db.query<{ room_code: string; max_players: number }>(
      'SELECT room_code, max_players FROM test_sessions WHERE closed_at IS NULL AND opened_at > $1 LIMIT 1',
      [since],
    );
    return r.rows[0] ?? null;
  }

  /** Whether a test is open (never the code): lets the page show or hide "Join the test". */
  async status(): Promise<{ open: boolean; maxPlayers: number }> {
    const s = await this.open();
    return { open: s !== null, maxPlayers: s?.max_players ?? 0 };
  }

  /** A signed two-minute ticket for the open test room, for a signed-in player. */
  async ticket(
    me: string,
  ): Promise<{ ticket: string; roomCode: string; expiresAt: string; audience: string }> {
    const s = await this.open();
    if (!s) throw notFound();
    const profile = await this.d.identity.profile(me);
    const caps = capabilitiesFor(profile.kind, profile.ageGroup);
    const signed = await this.d.signer.sign({
      sub: me,
      name: profile.displayName,
      char: profile.selectedCharacter,
      room: s.room_code,
      party: null,
      restricted: !(caps.textChat || caps.voice),
    });
    await this.d.db.query(
      'INSERT INTO handoff_tickets (jti, player_id, party_id, room_code, issued_at, expires_at) VALUES ($1,$2,NULL,$3,$4,$5)',
      [signed.jti, me, s.room_code, signed.issuedAt, signed.expiresAt],
    );
    return {
      ticket: signed.token,
      roomCode: s.room_code,
      expiresAt: signed.expiresAt.toISOString(),
      audience: this.d.signer.audience,
    };
  }
}
