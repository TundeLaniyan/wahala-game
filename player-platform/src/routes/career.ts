/**
 * Career routes (Stage B, first slice). Every route is for the signed-in player and reads or changes ONLY their own career: the
 * player id comes from the access token, never from a path or body. There is no route that takes an XP amount, a level, a result or
 * a list of unlocks; XP exists only as a consequence of the match server's signed `finished` report (`career/service.ts`).
 */
import type { CareerService } from '../career/service';
import { badRequest, notFound } from '../errors';
import type { RouteDef } from '../http/router';
import type { QuickPlayService } from '../matches/quickplay';
import { obj, optStr } from '../util/validate';

export function careerRoutes(career: CareerService, quick: QuickPlayService): RouteDef[] {
  return [
    {
      method: 'GET',
      path: '/v1/me/career',
      auth: 'player',
      rate: 'read',
      summary:
        'Your career: XP, level, progress, banners (owned / locked), the next unlock and recent match outcomes',
      async handler(ctx) {
        return { body: { career: await career.view(ctx.principal.playerId) } };
      },
    },
    {
      method: 'GET',
      path: '/v1/me/career/matches/:ref',
      auth: 'player',
      rate: 'read',
      summary:
        'Your career outcome of one finished match (404 until the platform has processed the match server’s report)',
      async handler(ctx) {
        const s = await career.summaryFor(ctx.principal.playerId, ctx.params.ref ?? '');
        if (!s) throw notFound('this match has not been processed yet');
        return { body: { summary: s } };
      },
    },
    {
      method: 'PUT',
      path: '/v1/me/career/banner',
      auth: 'player',
      rate: 'write',
      maxBytes: 512,
      summary: 'Equip one of the banners you have unlocked (bannerId null = none)',
      async handler(ctx) {
        const o = obj(ctx.json(), ['bannerId']);
        if (o.bannerId === undefined)
          throw badRequest('bannerId is required (a banner id, or null for none)');
        const id = o.bannerId === null ? null : (optStr(o, 'bannerId', 3, 40) ?? null);
        return { body: { career: await career.equip(ctx.principal.playerId, id) } };
      },
    },
    {
      method: 'POST',
      path: '/v1/quick-play/ticket',
      auth: 'player',
      rate: 'write',
      summary:
        'A signed two-minute ticket for a PUBLIC (quick play) match, so the match server can tie the seat to this player',
      async handler(ctx) {
        return { status: 201, body: await quick.ticket(ctx.principal.playerId) };
      },
    },
  ];
}
