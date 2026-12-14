/**
 * Fighter loadouts (docs/CAREER_ARSENAL_STAGE_A.md, decisions CA3-CA8): four named, saved presets of the pre-match choices that
 * exist today. A loadout stores a display name, a fighter (one of the three combat archetypes), a generator configuration, the
 * secondary ability and the appearance. Pure data and pure functions (the screen and the session call them); persistence is a
 * small versioned localStorage record that is repaired field by field and never throws.
 *
 * What is NOT here, on purpose: no stats, no levels, no unlock state. Nothing in a loadout can make a fighter stronger than
 * another player's: the fighter's melee is the archetype's own, the generator is one of the data-defined configurations, and
 * the appearance is cosmetic-only. This is an OFFLINE prototype: it lives in the browser and is not an inventory. A real online
 * career inventory must be server-authoritative (docs/CAREER_ARSENAL_PROGRESSION.md), never read from this record.
 */
import { CHARACTER_IDS } from '../sim';
import type { ArsenalKind, CharacterId } from '../sim';
import { ARSENAL_KINDS } from '../sim';

export const LOADOUT_SLOT_COUNT = 4;
export const LOADOUT_VERSION = 1;
export const LOADOUTS_KEY = 'wahala.loadouts.v1';
export const LOADOUT_NAME_MAX = 16;

/** The secondary ability: today it is the fighter's own melee (B next to a rival); there is no other choice yet. */
export type SecondaryChoice = 'fighterMelee';
/**
 * The appearance: only the default look exists in the game today (cosmetic ids in src/cosmetics are catalogue data and are not
 * rendered yet), so this is a reserved field that lets looks be separated from combat archetypes later without a migration.
 */
export type LookChoice = 'default';

export interface FighterLoadout {
  /** 0 .. 3 (the slot number is the position, never edited). */
  slot: number;
  name: string;
  fighter: CharacterId;
  /** Experimental, local only: a stored non-standard value is ignored (played as standard) unless the arsenal is enabled. */
  generator: ArsenalKind;
  secondary: SecondaryChoice;
  look: LookChoice;
}

export interface LoadoutBook {
  version: typeof LOADOUT_VERSION;
  /** Exactly four slots, in order. */
  slots: FighterLoadout[];
  /** The last-used slot, restored on the next visit. */
  active: number;
}

export const defaultLoadoutName = (slot: number): string => `Loadout ${slot + 1}`;

/** The default fighter of each slot: the three archetypes in order, then the first again. */
const defaultFighter = (slot: number, first: CharacterId): CharacterId =>
  slot === 0 ? first : (CHARACTER_IDS.filter((c) => c !== first)[slot - 1] ?? first);

export function defaultLoadout(slot: number, firstFighter: CharacterId = CHARACTER_IDS[0]!): FighterLoadout {
  return {
    slot,
    name: defaultLoadoutName(slot),
    fighter: defaultFighter(slot, firstFighter),
    generator: 'standard',
    secondary: 'fighterMelee',
    look: 'default',
  };
}

/** A new book. `firstFighter` is the player's current fighter, so an existing player keeps theirs in slot 1. */
export function defaultBook(firstFighter: CharacterId = CHARACTER_IDS[0]!): LoadoutBook {
  return {
    version: LOADOUT_VERSION,
    slots: Array.from({ length: LOADOUT_SLOT_COUNT }, (_, i) => defaultLoadout(i, firstFighter)),
    active: 0,
  };
}

/** A display name: control characters removed, spaces collapsed and trimmed, at most 16 characters; empty = the default. */
export function cleanLoadoutName(raw: unknown, slot: number): string {
  const text = typeof raw === 'string' ? raw : '';
  const cleaned = text
    .replace(/\s+/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim();
  const cut = Array.from(cleaned).slice(0, LOADOUT_NAME_MAX).join('').trim();
  return cut === '' ? defaultLoadoutName(slot) : cut;
}

/** Repairs one slot from anything a record could hold. */
export function repairLoadout(raw: unknown, slot: number, firstFighter: CharacterId): FighterLoadout {
  const base = defaultLoadout(slot, firstFighter);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  return {
    slot,
    name: cleanLoadoutName(r.name, slot),
    fighter: (CHARACTER_IDS as readonly unknown[]).includes(r.fighter)
      ? (r.fighter as CharacterId)
      : base.fighter,
    generator: (ARSENAL_KINDS as readonly unknown[]).includes(r.generator)
      ? (r.generator as ArsenalKind)
      : 'standard',
    secondary: 'fighterMelee',
    look: 'default',
  };
}

/** Rebuilds a valid book from anything (a missing, old or hand-edited record gives defaults for the broken parts only). */
export function repairBook(raw: unknown, firstFighter: CharacterId): LoadoutBook {
  if (!raw || typeof raw !== 'object') return defaultBook(firstFighter);
  const r = raw as { slots?: unknown; active?: unknown; version?: unknown };
  if (typeof r.version === 'number' && r.version > LOADOUT_VERSION) return defaultBook(firstFighter); // a newer game wrote it
  const list = Array.isArray(r.slots) ? r.slots : [];
  const slots = Array.from({ length: LOADOUT_SLOT_COUNT }, (_, i) => repairLoadout(list[i], i, firstFighter));
  const a = typeof r.active === 'number' && Number.isInteger(r.active) ? r.active : 0;
  return { version: LOADOUT_VERSION, slots, active: a >= 0 && a < LOADOUT_SLOT_COUNT ? a : 0 };
}

// ------------------------------------------------------------------ edits (all pure: return a new book)

const withSlot = (book: LoadoutBook, slot: number, next: FighterLoadout): LoadoutBook => ({
  ...book,
  slots: book.slots.map((s, i) => (i === slot ? next : s)),
});

export const activeLoadout = (book: LoadoutBook): FighterLoadout => book.slots[book.active]!;

export function selectSlot(book: LoadoutBook, slot: number): LoadoutBook {
  return slot >= 0 && slot < LOADOUT_SLOT_COUNT && slot !== book.active ? { ...book, active: slot } : book;
}

/** Replaces slot `slot` with a cleaned copy of `next` (the slot number and the fixed fields cannot be changed). */
export function saveSlot(book: LoadoutBook, slot: number, next: FighterLoadout): LoadoutBook {
  if (slot < 0 || slot >= LOADOUT_SLOT_COUNT) return book;
  return withSlot(book, slot, repairLoadout(next, slot, book.slots[slot]!.fighter));
}

/** Copies `from` over `to` (named "<name> copy", trimmed to fit); `to` becomes the active slot. */
export function duplicateSlot(book: LoadoutBook, from: number, to: number): LoadoutBook {
  if (from === to || from < 0 || to < 0 || from >= LOADOUT_SLOT_COUNT || to >= LOADOUT_SLOT_COUNT)
    return book;
  const src = book.slots[from]!;
  const suffix = ' copy';
  const stem = Array.from(src.name)
    .slice(0, LOADOUT_NAME_MAX - suffix.length)
    .join('')
    .trim();
  const copy: FighterLoadout = { ...src, slot: to, name: cleanLoadoutName(`${stem}${suffix}`, to) };
  return { ...withSlot(book, to, copy), active: to };
}

/** Puts one slot back to its default (name, fighter order and standard generator). */
export function resetSlot(book: LoadoutBook, slot: number, firstFighter: CharacterId): LoadoutBook {
  if (slot < 0 || slot >= LOADOUT_SLOT_COUNT) return book;
  return withSlot(book, slot, defaultLoadout(slot, firstFighter));
}

/**
 * The generator a match really uses: the loadout's choice while the experimental arsenal is enabled on this page, else the
 * standard generator (a stored experimental choice is kept but never played in the public game).
 */
export const effectiveGenerator = (l: FighterLoadout, arsenalOn: boolean): ArsenalKind =>
  arsenalOn ? l.generator : 'standard';

// ------------------------------------------------------------------ persistence

export interface LoadoutStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const browserStore = (): LoadoutStore | null => {
  try {
    return (globalThis.localStorage as LoadoutStore | undefined) ?? null;
  } catch {
    return null;
  }
};

/** Whether a saved record exists (no record = a first visit: slot 1 takes the player's current fighter). */
export function hasSavedLoadouts(store: LoadoutStore | null = browserStore()): boolean {
  try {
    return !!store?.getItem(LOADOUTS_KEY);
  } catch {
    return false;
  }
}

export function loadBook(
  firstFighter: CharacterId,
  store: LoadoutStore | null = browserStore(),
): LoadoutBook {
  try {
    const text = store?.getItem(LOADOUTS_KEY) ?? null;
    return text ? repairBook(JSON.parse(text), firstFighter) : defaultBook(firstFighter);
  } catch {
    return defaultBook(firstFighter);
  }
}

/** Saves the book; false when storage is unavailable (the book then lives in memory for this visit). */
export function saveBook(book: LoadoutBook, store: LoadoutStore | null = browserStore()): boolean {
  if (!store) return false;
  try {
    store.setItem(LOADOUTS_KEY, JSON.stringify(book));
    return true;
  } catch {
    return false;
  }
}

/** True when two loadouts differ in anything the player can edit. */
export const loadoutsDiffer = (a: FighterLoadout, b: FighterLoadout): boolean =>
  a.name !== b.name || a.fighter !== b.fighter || a.generator !== b.generator || a.look !== b.look;
