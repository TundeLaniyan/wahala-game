/**
 * The Fighter & Loadout screen's actions (docs/CAREER_ARSENAL_STAGE_A.md). The screen edits a WORKING COPY (`draft`) of the
 * selected slot; Save writes it to the book and to storage. Leaving the screen with unsaved edits saves them (nothing the
 * player did is lost); Revert drops them. The real fighter choice stays `GameSettings.character`: every fighter edit and slot
 * change is mirrored there through `commands.updateSettings`, so Quick Match, Ready, saved settings and the match start read
 * exactly what they read before (decision CA5: no parallel setup state).
 */
import { saveSettings } from './settings';
import { patch, useGameStore } from './store';
import type { UiState } from './store';
import {
  LOADOUT_SLOT_COUNT,
  activeLoadout,
  cleanLoadoutName,
  defaultLoadout,
  duplicateSlot,
  loadoutsDiffer,
  repairLook,
  resetSlot,
  saveBook,
  saveSlot,
  selectSlot,
} from './loadouts';
import type { FighterLoadout, LoadoutBook } from './loadouts';
import { announceLoadoutSaved } from './loadoutSyncPort';

const state = (): UiState['loadouts'] => useGameStore.getState().loadouts;

/** The saved copy of the slot being edited. */
export const savedActive = (l: UiState['loadouts'] = state()): FighterLoadout => activeLoadout(l.book);

/** Does the working copy differ from what is saved? */
export const isDirty = (l: UiState['loadouts'] = state()): boolean => loadoutsDiffer(l.draft, savedActive(l));

function setFighterOf(l: FighterLoadout): void {
  const cur = useGameStore.getState().settings;
  if (cur.character === l.fighter) return;
  // the same two steps `commands.updateSettings` takes for this key (a fighter change touches no audio, camera or input setting)
  const settings = { ...cur, character: l.fighter };
  patch({ settings });
  saveSettings(settings);
}

function commitBook(book: LoadoutBook): void {
  saveBook(book);
  const draft = { ...activeLoadout(book) };
  patch({ loadouts: { book, draft } });
  setFighterOf(draft);
  announceLoadoutSaved(book);
}

/** The account's book replaces the local one (saved on this device, not announced back). Unsaved edits are kept. */
export function applyRemoteBook(book: LoadoutBook): void {
  const cur = state();
  const keep = isDirty(cur) && cur.book.active === book.active;
  saveBook(book);
  const draft = keep ? cur.draft : { ...activeLoadout(book) };
  patch({ loadouts: { book, draft } });
  setFighterOf(draft);
}

/** Edits the working copy (name, fighter, generator, look). The fighter is applied to the real settings at once. */
export function editLoadout(
  change: Partial<Pick<FighterLoadout, 'name' | 'fighter' | 'generator' | 'look'>>,
): void {
  const cur = state();
  const draft = { ...cur.draft, ...change };
  draft.look = repairLook(draft.look, draft.fighter); // another fighter wears their own looks only
  patch({ loadouts: { book: cur.book, draft } });
  if (change.fighter) setFighterOf(draft);
}

/** Saves the working copy into its slot. */
export function saveLoadout(): void {
  const cur = state();
  const name = cleanLoadoutName(cur.draft.name, cur.book.active);
  commitBook(saveSlot(cur.book, cur.book.active, { ...cur.draft, name }));
}

/** Saves unsaved edits, if any (leaving the screen, choosing another slot, starting a match). */
export function commitLoadoutDraft(): void {
  if (isDirty()) saveLoadout();
}

/** Drops the unsaved edits. */
export function revertLoadout(): void {
  const cur = state();
  const draft = { ...savedActive(cur) };
  patch({ loadouts: { book: cur.book, draft } });
  setFighterOf(draft);
}

/** Quick switch to another slot (unsaved edits of the slot you leave are saved first). */
export function chooseSlot(slot: number): void {
  commitLoadoutDraft();
  const book = selectSlot(state().book, slot);
  commitBook(book);
}

/** Copies the selected slot into `to` (which becomes the selected slot). */
export function duplicateLoadoutTo(to: number): void {
  commitLoadoutDraft();
  const cur = state();
  commitBook(duplicateSlot(cur.book, cur.book.active, to));
}

/** The next slot after the selected one: the default target of Duplicate. */
export const nextSlot = (active: number): number => (active + 1) % LOADOUT_SLOT_COUNT;

/** Puts the selected slot back to its default. */
export function resetLoadout(): void {
  const cur = state();
  commitBook(resetSlot(cur.book, cur.book.active, defaultLoadout(0).fighter));
}
