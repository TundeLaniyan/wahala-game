/**
 * Fighter loadouts (docs/CAREER_ARSENAL_STAGE_A.md): four slots, rename / edit / save / duplicate / reset, restore of the
 * last-used slot, repair of a broken record, the link to the real settings, and that nothing here can change a rule.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHARACTER_IDS } from '../../src/sim';
import {
  LOADOUTS_KEY,
  LOADOUT_NAME_MAX,
  LOADOUT_SLOT_COUNT,
  activeLoadout,
  cleanLoadoutName,
  defaultBook,
  duplicateSlot,
  effectiveGenerator,
  loadBook,
  repairBook,
  resetSlot,
  saveBook,
  saveSlot,
  selectSlot,
} from '../../src/app/loadouts';

function memoryStore(): Storage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  } as never;
}

describe('loadout model', () => {
  it('has exactly four slots, each a valid archetype with the standard generator', () => {
    const b = defaultBook('campusQueen');
    expect(b.slots).toHaveLength(LOADOUT_SLOT_COUNT);
    expect(b.slots.map((s) => s.slot)).toEqual([0, 1, 2, 3]);
    expect(b.slots[0]!.fighter).toBe('campusQueen'); // an existing player's fighter lands in slot 1
    for (const s of b.slots) {
      expect(CHARACTER_IDS).toContain(s.fighter);
      expect(s.generator).toBe('standard');
      expect(s.secondary).toBe('fighterMelee');
      expect(s.look).toBe('default');
    }
    // all three archetypes are one tap away
    expect(new Set(b.slots.map((s) => s.fighter)).size).toBe(CHARACTER_IDS.length);
  });

  it('cleans names: trims, collapses, strips control characters and angle brackets, caps the length', () => {
    expect(cleanLoadoutName('  My   Build  ', 1)).toBe('My Build');
    expect(cleanLoadoutName('a\u0000b\tc<script>', 0)).toBe('ab cscript');
    expect(cleanLoadoutName('', 2)).toBe('Loadout 3');
    expect(cleanLoadoutName(42, 3)).toBe('Loadout 4');
    expect(Array.from(cleanLoadoutName('x'.repeat(60), 0)).length).toBeLessThanOrEqual(LOADOUT_NAME_MAX);
  });

  it('edits and saves one slot without touching the others', () => {
    const b = defaultBook('streetBaller');
    const next = saveSlot(b, 2, {
      ...b.slots[2]!,
      name: 'Corridor',
      fighter: 'lekkiBoy',
      generator: 'quickFuse',
    });
    expect(next.slots[2]).toMatchObject({
      slot: 2,
      name: 'Corridor',
      fighter: 'lekkiBoy',
      generator: 'quickFuse',
    });
    expect(next.slots.filter((_, i) => i !== 2)).toEqual(b.slots.filter((_, i) => i !== 2));
  });

  it('rejects unknown fighters and generators on save (falls back, never stores them)', () => {
    const b = defaultBook('streetBaller');
    const bad = saveSlot(b, 0, { ...b.slots[0]!, fighter: 'ghost' as never, generator: 'nuke' as never });
    expect(CHARACTER_IDS).toContain(bad.slots[0]!.fighter);
    expect(bad.slots[0]!.generator).toBe('standard');
  });

  it('duplicates a slot into another (named "copy", fitting the cap) and selects the copy', () => {
    let b = defaultBook('streetBaller');
    b = saveSlot(b, 0, { ...b.slots[0]!, name: 'Sixteen chars ok!', generator: 'wideArea' });
    const d = duplicateSlot(b, 0, 3);
    expect(d.active).toBe(3);
    expect(d.slots[3]).toMatchObject({ slot: 3, fighter: b.slots[0]!.fighter, generator: 'wideArea' });
    expect(d.slots[3]!.name.endsWith('copy')).toBe(true);
    expect(Array.from(d.slots[3]!.name).length).toBeLessThanOrEqual(LOADOUT_NAME_MAX);
    expect(duplicateSlot(b, 1, 1)).toBe(b);
    expect(duplicateSlot(b, 0, 9)).toBe(b);
  });

  it('resets one slot to its default', () => {
    let b = defaultBook('streetBaller');
    b = saveSlot(b, 1, { ...b.slots[1]!, name: 'Mine', generator: 'quickFuse', fighter: 'lekkiBoy' });
    const r = resetSlot(b, 1, 'streetBaller');
    expect(r.slots[1]).toEqual(defaultBook('streetBaller').slots[1]);
  });

  it('selects a slot only inside 0..3', () => {
    const b = defaultBook('streetBaller');
    expect(selectSlot(b, 2).active).toBe(2);
    expect(selectSlot(b, 4)).toBe(b);
    expect(selectSlot(b, -1)).toBe(b);
  });

  it('plays the stored generator only when the experimental arsenal is enabled', () => {
    const l = { ...defaultBook('streetBaller').slots[0]!, generator: 'wideArea' as const };
    expect(effectiveGenerator(l, true)).toBe('wideArea');
    expect(effectiveGenerator(l, false)).toBe('standard');
  });
});

describe('loadout persistence', () => {
  it('saves and restores the book including the last-used slot', () => {
    const store = memoryStore();
    let b = defaultBook('streetBaller');
    b = saveSlot(b, 3, { ...b.slots[3]!, name: 'Night', generator: 'wideArea' });
    b = selectSlot(b, 3);
    expect(saveBook(b, store)).toBe(true);
    const back = loadBook('streetBaller', store);
    expect(back).toEqual(b);
    expect(activeLoadout(back).name).toBe('Night');
  });

  it('repairs a corrupt, partial, hostile or newer record without throwing', () => {
    const store = memoryStore();
    store.setItem(LOADOUTS_KEY, '{not json');
    expect(loadBook('lekkiBoy', store)).toEqual(defaultBook('lekkiBoy'));
    expect(repairBook(null, 'lekkiBoy')).toEqual(defaultBook('lekkiBoy'));
    expect(repairBook({ version: 99, slots: [] }, 'lekkiBoy')).toEqual(defaultBook('lekkiBoy'));
    const partial = repairBook(
      {
        version: 1,
        active: 7,
        slots: [{ name: 5, fighter: 'x', generator: 'y' }, null, { name: 'Ok', fighter: 'campusQueen' }],
      },
      'streetBaller',
    );
    expect(partial.slots).toHaveLength(4);
    expect(partial.active).toBe(0);
    expect(partial.slots[2]).toMatchObject({ name: 'Ok', fighter: 'campusQueen', generator: 'standard' });
    expect(partial.slots[0]!.name).toBe('Loadout 1');
  });

  it('survives unavailable storage', () => {
    expect(saveBook(defaultBook('streetBaller'), null)).toBe(false);
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(loadBook('streetBaller', broken)).toEqual(defaultBook('streetBaller'));
    expect(saveBook(defaultBook('streetBaller'), broken)).toBe(false);
  });
});

describe('loadout actions against the real settings', () => {
  let store: ReturnType<typeof memoryStore>;
  beforeEach(() => {
    store = memoryStore();
    vi.stubGlobal('localStorage', store);
    vi.resetModules();
  });
  afterEach(() => vi.unstubAllGlobals());

  async function boot() {
    const actions = await import('../../src/app/loadoutActions');
    const { useGameStore } = await import('../../src/app/store');
    return { actions, useGameStore };
  }

  it('a first visit keeps the saved fighter in slot 1 and a returning visit restores the last-used slot', async () => {
    store.setItem('wahala.settings.v1', JSON.stringify({ character: 'campusQueen' }));
    const { actions, useGameStore } = await boot();
    expect(useGameStore.getState().loadouts.book.slots[0]!.fighter).toBe('campusQueen');
    expect(useGameStore.getState().settings.character).toBe('campusQueen');

    actions.chooseSlot(2);
    actions.editLoadout({ name: 'Third', fighter: 'lekkiBoy' });
    actions.saveLoadout();
    expect(useGameStore.getState().settings.character).toBe('lekkiBoy');

    vi.resetModules(); // the next visit
    const { useGameStore: store2 } = await boot();
    const s = store2.getState();
    expect(s.loadouts.book.active).toBe(2);
    expect(s.loadouts.draft.name).toBe('Third');
    expect(s.settings.character).toBe('lekkiBoy'); // Quick Match and Start read this
  });

  it('switching slots saves unsaved edits; revert drops them; duplicate and reset work', async () => {
    const { actions, useGameStore } = await boot();
    const st = () => useGameStore.getState().loadouts;
    actions.editLoadout({ name: 'Edited' });
    expect(actions.isDirty()).toBe(true);
    actions.revertLoadout();
    expect(st().draft.name).toBe('Loadout 1');
    actions.editLoadout({ name: 'Keep me', generator: 'quickFuse' });
    actions.chooseSlot(1);
    expect(st().book.slots[0]).toMatchObject({ name: 'Keep me', generator: 'quickFuse' });
    expect(st().book.active).toBe(1);
    actions.duplicateLoadoutTo(3);
    expect(st().book.active).toBe(3);
    expect(st().book.slots[3]!.fighter).toBe(st().book.slots[1]!.fighter);
    actions.resetLoadout();
    expect(st().book.slots[3]!.name).toBe('Loadout 4');
    // everything was persisted
    expect(JSON.parse(store.getItem(LOADOUTS_KEY)!).slots[0].name).toBe('Keep me');
  });

  it('never writes the campaign save or the progression profile', async () => {
    const { actions } = await boot();
    actions.editLoadout({ name: 'X', fighter: 'lekkiBoy' });
    actions.saveLoadout();
    const keys = [...store.map.keys()];
    expect(keys.filter((k) => k.startsWith('wahala.campaign') || k.startsWith('wahala.progression'))).toEqual(
      [],
    );
    expect(keys).toContain(LOADOUTS_KEY);
  });
});
