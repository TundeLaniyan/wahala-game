/**
 * The saved fighter loadouts of one player: four named slots and the slot in use, the ONLY writer of `loadout_books`. The client
 * sends a whole book; every field is validated here, and an outfit look is accepted only if THIS server says the player owns it
 * (career unlocks and entitlements, through `CommerceService`: no second ownership record). Guests save like anyone else, and a
 * guest upgrade keeps the player id, so the book follows.
 */
import { lookById } from '../../../src/assets/fighterLooks';
import { cleanLoadoutName } from '../../../src/app/loadoutName';
import { CHARACTER_IDS } from '../../../src/sim/data/characters';
import type { CareerService } from '../career/service';
import type { CommerceService } from '../commerce/service';
import type { Db, Queryable } from '../db/types';
import { ApiError, badRequest, forbidden } from '../errors';
import type { Clock } from '../util/clock';

export const LOADOUT_SLOTS = 4;
/** The only generator an online loadout may hold: the experimental ones are local-only and refused here. */
export const ONLINE_GENERATOR = 'standard';

export interface SavedSlot {
  slot: number;
  name: string;
  fighter: string;
  generator: typeof ONLINE_GENERATOR;
  secondary: 'fighterMelee';
  look: string;
}

export interface SavedBook {
  revision: number;
  active: number;
  slots: SavedSlot[];
}

export interface LoadoutView {
  /** Null until the player's first save. */
  book: SavedBook | null;
  /** The outfit looks this player may equip (the default look needs no entry). */
  ownedLooks: string[];
}

/** One slot as the client sent it (types checked by the route, values here). */
export interface SlotInput {
  name: string;
  fighter: string;
  generator: string;
  secondary: string;
  look: string;
}

interface Row {
  revision: number;
  active_slot: number;
  slots: SavedSlot[];
}

export class LoadoutService {
  constructor(
    private readonly d: { db: Db; clock: Clock; career: CareerService; commerce: CommerceService },
  ) {}

  private async row(q: Queryable, playerId: string): Promise<Row | null> {
    const r = await q.query<Row>(
      'SELECT revision, active_slot, slots FROM loadout_books WHERE player_id = $1',
      [playerId],
    );
    return r.rows[0] ?? null;
  }

  /** A stored look the player no longer owns (a career reset, a revoked grant) reads back as the default. */
  private bookOf(row: Row, owned: ReadonlySet<string>): SavedBook {
    return {
      revision: row.revision,
      active: row.active_slot,
      slots: row.slots.map((s) => ({
        ...s,
        look: s.look !== 'default' && owned.has(s.look) ? s.look : 'default',
      })),
    };
  }

  private async viewWith(q: Queryable, playerId: string): Promise<LoadoutView> {
    const ownedLooks = await this.d.commerce.ownedLooks(q, playerId);
    const row = await this.row(q, playerId);
    return { book: row ? this.bookOf(row, new Set(ownedLooks)) : null, ownedLooks };
  }

  async view(playerId: string): Promise<LoadoutView> {
    // looks a player's level already reached before looks existed (or before a retuned curve) are granted now
    await this.d.career.grantDueLooks(playerId);
    return this.viewWith(this.d.db, playerId);
  }

  private check(input: SlotInput, slot: number, owned: ReadonlySet<string>): SavedSlot {
    const where = `slots[${slot}]`;
    if (!(CHARACTER_IDS as readonly string[]).includes(input.fighter))
      throw badRequest(`${where}.fighter must be one of: ${CHARACTER_IDS.join(', ')}`);
    if (input.generator !== ONLINE_GENERATOR)
      throw badRequest(`${where}.generator must be "standard": other generators are not allowed online`);
    if (input.secondary !== 'fighterMelee') throw badRequest(`${where}.secondary must be "fighterMelee"`);
    if (input.look !== 'default') {
      if (lookById(input.look)?.fighter !== input.fighter)
        throw badRequest(`${where}.look is not a look of that fighter`);
      if (!owned.has(input.look)) throw forbidden('You have not unlocked that look yet.');
    }
    return {
      slot,
      name: cleanLoadoutName(input.name, slot),
      fighter: input.fighter,
      generator: ONLINE_GENERATOR,
      secondary: 'fighterMelee',
      look: input.look,
    };
  }

  /** Replaces the whole book. `revision` is the one the client last saw (0 = none yet); anything else answers 409. */
  async save(
    playerId: string,
    input: { revision: number; active: number; slots: SlotInput[] },
  ): Promise<LoadoutView> {
    await this.d.career.grantDueLooks(playerId);
    const now = this.d.clock();
    return this.d.db.tx(async (q) => {
      const ownedLooks = await this.d.commerce.ownedLooks(q, playerId);
      const owned = new Set(ownedLooks);
      const slots = input.slots.map((s, i) => this.check(s, i, owned));
      const values = [playerId, input.active, JSON.stringify(slots), now];
      // one statement each way: two saves racing on the same revision cannot both win
      const written =
        input.revision === 0
          ? await q.query(
              `INSERT INTO loadout_books (player_id, revision, active_slot, slots, updated_at)
               VALUES ($1, 1, $2, $3::jsonb, $4) ON CONFLICT (player_id) DO NOTHING`,
              values,
            )
          : await q.query(
              `UPDATE loadout_books SET revision = revision + 1, active_slot = $2, slots = $3::jsonb, updated_at = $4
                WHERE player_id = $1 AND revision = $5`,
              [...values, input.revision],
            );
      if (written.rowCount === 0)
        throw new ApiError('conflict', 'your loadouts were changed elsewhere', {
          details: await this.viewWith(q, playerId),
        });
      return this.viewWith(q, playerId);
    });
  }

  /** The look of the slot in use when it holds `fighter` and is still owned, else null. For the match ticket. */
  async activeLook(playerId: string, fighter: string): Promise<string | null> {
    const row = await this.row(this.d.db, playerId);
    const slot = row?.slots[row.active_slot];
    if (!slot || slot.fighter !== fighter || lookById(slot.look)?.fighter !== fighter) return null;
    const owned = await this.d.commerce.ownedLooks(this.d.db, playerId);
    return owned.includes(slot.look) ? slot.look : null;
  }

  /** Account deletion. */
  async erase(q: Queryable, playerId: string): Promise<void> {
    await q.query('DELETE FROM loadout_books WHERE player_id = $1', [playerId]);
  }
}
