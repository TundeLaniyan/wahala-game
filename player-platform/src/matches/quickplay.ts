/**
 * Quick-play (public match) tickets. A public room has no code the platform could name in advance, so its ticket carries the
 * `QUICK_ROOM` marker instead: "this signed-in player may take a seat in a public match". The match server verifies it exactly like
 * any other ticket (signature, audience, expiry, single use) and then knows WHICH platform player holds the seat, which is what makes
 * career XP possible in public matches at all. Without a ticket a quick-play seat is an anonymous guest and earns nothing.
 */
import type { Db } from '../db/types';
import { capabilitiesFor } from '../identity/capabilities';
import type { IdentityService } from '../identity/service';
import type { HandoffSigner } from '../handoff/signer';
import { QUICK_ROOM } from '../handoff/verify';
import type { Clock } from '../util/clock';

export class QuickPlayService {
  constructor(
    private readonly d: { db: Db; clock: Clock; identity: IdentityService; signer: HandoffSigner },
  ) {}

  async ticket(me: string): Promise<{ ticket: string; expiresAt: string; audience: string }> {
    const profile = await this.d.identity.profile(me);
    const caps = capabilitiesFor(profile.kind, profile.ageGroup);
    const signed = await this.d.signer.sign({
      sub: me,
      name: profile.displayName,
      char: profile.selectedCharacter,
      room: QUICK_ROOM,
      party: null,
      restricted: !(caps.textChat || caps.voice),
    });
    await this.d.db.query(
      'INSERT INTO handoff_tickets (jti, player_id, party_id, room_code, issued_at, expires_at) VALUES ($1,$2,NULL,$3,$4,$5)',
      [signed.jti, me, QUICK_ROOM, signed.issuedAt, signed.expiresAt],
    );
    return {
      ticket: signed.token,
      expiresAt: signed.expiresAt.toISOString(),
      audience: this.d.signer.audience,
    };
  }
}
