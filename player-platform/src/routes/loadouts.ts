/**
 * Loadout routes. Player only, and only the caller's own book (the id comes from the access token). No price, no purchase: an
 * outfit look is owned through Career level (or an operator grant), decided by the server on every save.
 */
import { badRequest } from '../errors';
import type { RouteDef } from '../http/router';
import { LOADOUT_SLOTS } from '../loadouts/service';
import type { LoadoutService, SlotInput } from '../loadouts/service';
import { arr, int, obj, str } from '../util/validate';

function slotInput(raw: unknown, index: number): SlotInput {
  const o = obj(raw, ['slot', 'name', 'fighter', 'generator', 'secondary', 'look'], `slots[${index}]`);
  if (o.slot !== undefined && o.slot !== index) throw badRequest(`slots[${index}].slot must be ${index}`);
  return {
    name: str(o, 'name', 0, 64),
    fighter: str(o, 'fighter', 1, 40),
    generator: str(o, 'generator', 1, 40),
    secondary: str(o, 'secondary', 1, 40),
    look: str(o, 'look', 1, 40),
  };
}

export function loadoutRoutes(loadouts: LoadoutService): RouteDef[] {
  return [
    {
      method: 'GET',
      path: '/v1/me/loadouts',
      auth: 'player',
      rate: 'read',
      summary:
        'Your four saved loadouts (book null before the first save) and the outfit looks you may equip',
      async handler(ctx) {
        return { body: await loadouts.view(ctx.principal.playerId) };
      },
    },
    {
      method: 'PUT',
      path: '/v1/me/loadouts',
      auth: 'player',
      rate: 'write',
      maxBytes: 4 * 1024,
      summary: 'Save the whole loadout book (409 with the current book when your revision is out of date)',
      async handler(ctx) {
        const o = obj(ctx.json(), ['revision', 'active', 'slots']);
        const slots = arr(o, 'slots', LOADOUT_SLOTS);
        if (slots.length !== LOADOUT_SLOTS) throw badRequest(`slots must hold exactly ${LOADOUT_SLOTS}`);
        return {
          body: await loadouts.save(ctx.principal.playerId, {
            revision: int(o, 'revision', 0, 1_000_000_000),
            active: int(o, 'active', 0, LOADOUT_SLOTS - 1),
            slots: slots.map(slotInput),
          }),
        };
      },
    },
  ];
}
