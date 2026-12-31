/**
 * Where a saved loadout book is announced. The main bundle only calls it; the one listener (the account sync,
 * `online/platform/loadoutSync.ts`) is registered by the lazily loaded online chunk of a platform build. No network code here:
 * in the public offline build nothing ever listens.
 */
import type { LoadoutBook } from './loadouts';

type Listener = (book: LoadoutBook) => void;

let listener: Listener | null = null;

export function onLoadoutSaved(fn: Listener | null): void {
  listener = fn;
}

export const announceLoadoutSaved = (book: LoadoutBook): void => listener?.(book);
