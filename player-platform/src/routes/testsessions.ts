/**
 * Test-session routes (docs/ops/CONTROL_CENTRE.md): the match server announces the open founder-controlled test (HMAC-signed); an invited,
 * signed-in player asks whether one is open and for a ticket for its room. Without an open session both player routes answer 404.
 */
import type { RouteDef } from '../http/router';
import type { TestSessionService } from '../testsessions/service';
import { bool, int, obj, optStr } from '../util/validate';

export function testSessionRoutes(service: TestSessionService): RouteDef[] {
  return [
    {
      method: 'POST',
      path: '/internal/v1/test-sessions',
      auth: 'service',
      rate: null,
      maxBytes: 1024,
      summary: 'Match server: the open test room changed (or there is none)',
      async handler(ctx) {
        const o = obj(ctx.json(), ['roomCode', 'open', 'maxPlayers']);
        const roomCode = o.roomCode === null ? null : (optStr(o, 'roomCode', 6, 6) ?? null);
        await service.announce(roomCode, bool(o, 'open'), int(o, 'maxPlayers', 0, 32));
        return { status: 200, body: { ok: true } };
      },
    },
    {
      method: 'GET',
      path: '/v1/test-session',
      auth: 'player',
      rate: 'read',
      summary: 'Player: is a founder-controlled test open? (never the room code)',
      async handler() {
        return { body: await service.status() };
      },
    },
    {
      method: 'POST',
      path: '/v1/test-session/ticket',
      auth: 'player',
      rate: 'write',
      summary: 'Player: a signed two-minute ticket for the open test room (404 when none is open)',
      async handler(ctx) {
        return { status: 201, body: await service.ticket(ctx.principal.playerId) };
      },
    },
  ];
}
