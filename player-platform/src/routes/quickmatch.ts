/**
 * Quick Match routes (docs/ops/HOSTED_QUICK_MATCH.md). The match server announces which casual room is open (HMAC-signed, service auth);
 * a signed-in player asks what is on offer (never a room code) and for a ticket for the open room. Players cannot name, create or configure
 * anything; there is no administrative route here.
 */
import { ApiError } from '../errors';
import type { RouteDef } from '../http/router';
import type { QuickMatchService, QuickState } from '../quickmatch/service';
import { int, obj, optStr } from '../util/validate';

const STATES: readonly QuickState[] = ['open', 'busy', 'paused', 'off'];

export function quickMatchRoutes(service: QuickMatchService): RouteDef[] {
  return [
    {
      method: 'POST',
      path: '/internal/v1/quick-match',
      auth: 'service',
      rate: null,
      maxBytes: 1024,
      summary: 'Match server: which casual Quick Match room is open now (or why none is)',
      async handler(ctx) {
        const o = obj(ctx.json(), ['state', 'roomCode', 'humans', 'maxPlayers', 'retryAfterSec']);
        const state = optStr(o, 'state', 3, 8);
        if (!state || !(STATES as readonly string[]).includes(state))
          throw new ApiError('bad_request', 'unknown state');
        service.announce({
          state: state as QuickState,
          roomCode:
            o.roomCode === null || o.roomCode === undefined ? null : (optStr(o, 'roomCode', 6, 6) ?? null),
          humans: int(o, 'humans', 0, 32),
          maxPlayers: int(o, 'maxPlayers', 0, 32),
          retryAfterSec: int(o, 'retryAfterSec', 0, 3600),
        });
        return { status: 200, body: { ok: true } };
      },
    },
    {
      method: 'GET',
      path: '/v1/quick-match',
      auth: 'player',
      rate: 'read',
      summary: 'Player: is a Quick Match open? (never the room code)',
      async handler() {
        return { body: service.status() };
      },
    },
    {
      method: 'POST',
      path: '/v1/quick-match/ticket',
      auth: 'player',
      rate: 'write',
      summary:
        'Player: a signed two-minute ticket for the open casual room (404 when not offered, 409 when full or paused)',
      async handler(ctx) {
        return { status: 201, body: await service.ticket(ctx.principal.playerId) };
      },
    },
  ];
}
