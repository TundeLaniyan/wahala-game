/**
 * Keeps the four saved loadouts in step with the player's account (online platform builds only; this file is part of the online
 * chunk). The rules: on the first look at the account in a page visit the server's book wins if there is one, else the local one
 * is uploaded; later saves are pushed; another device's newer book (409) wins. A failure never blocks anything: the game keeps
 * its local book and says so quietly. The server alone says which outfit looks are owned; that answer is held in memory only.
 */
import { LOADOUT_VERSION, repairBook } from '../../app/loadouts';
import type { LoadoutBook } from '../../app/loadouts';
import type { PlatformClient } from './client';
import type { LoadoutBookWire, LoadoutView } from './types';

export const SYNC_FAILED_NOTE = 'Not synced to your account yet: kept on this device.';
export const SYNC_CONFLICT_NOTE = 'Your account had newer loadouts: showing those.';

/** What the sync reads and writes in the game. */
export interface LocalLoadouts {
  book(): LoadoutBook;
  /** Replace the local book with the account's (saved, not announced back). */
  apply(book: LoadoutBook): void;
  /** Sign-in and ownership as the Fighter Builder shows them. */
  show(state: { signedIn: boolean; owned: string[]; note: string | null }): void;
}

export type SyncClient = Pick<PlatformClient, 'hasSession' | 'loadouts' | 'saveLoadouts'>;

/**
 * The book as the platform accepts it: the experimental generators are local-only, and a look the account does not own goes up as
 * the default (the server would refuse it).
 */
export function toWire(book: LoadoutBook, owned: readonly string[], revision: number): LoadoutBookWire {
  return {
    revision,
    active: book.active,
    slots: book.slots.map((s) => ({
      slot: s.slot,
      name: s.name,
      fighter: s.fighter,
      generator: 'standard',
      secondary: s.secondary,
      look: owned.includes(s.look) ? s.look : 'default',
    })),
  };
}

/** The account's book as a local one; each slot keeps this device's (local-only) generator choice. */
export function fromWire(server: LoadoutBookWire, local: LoadoutBook): LoadoutBook {
  return repairBook(
    {
      version: LOADOUT_VERSION,
      active: server.active,
      slots: server.slots.map((s, i) => ({ ...s, generator: local.slots[i]?.generator })),
    },
    local.slots[0]!.fighter,
  );
}

export function createLoadoutSync(client: SyncClient, local: LocalLoadouts) {
  /** The account's revision as last seen; null = not read in this page visit. */
  let revision: number | null = null;
  let owned: string[] = [];
  /** A local save the account has not taken yet. */
  let pending = false;
  let busy: Promise<void> | null = null;

  const show = (note: string | null): void => local.show({ signedIn: true, owned: [...owned], note });

  function signedOut(): void {
    revision = null;
    owned = [];
    pending = false;
    local.show({ signedIn: false, owned: [], note: null });
  }

  /** The account's answer replaces the local book. */
  function take(view: LoadoutView, note: string | null): void {
    owned = view.ownedLooks;
    revision = view.book?.revision ?? 0;
    pending = false;
    show(note);
    if (view.book) local.apply(fromWire(view.book, local.book()));
  }

  async function push(): Promise<void> {
    while (pending && revision !== null) {
      pending = false;
      const r = await client.saveLoadouts(toWire(local.book(), owned, revision));
      if (r.ok) {
        owned = r.value.ownedLooks;
        revision = r.value.book?.revision ?? revision;
        show(null);
      } else if (r.error.status === 409) {
        const now = await client.loadouts();
        if (now.ok) take(now.value, SYNC_CONFLICT_NOTE);
        else show(SYNC_FAILED_NOTE);
        return;
      } else {
        pending = true; // tried again with the next save or the next look at the account
        show(SYNC_FAILED_NOTE);
        return;
      }
    }
  }

  async function read(): Promise<void> {
    const before = JSON.stringify(local.book());
    const r = await client.loadouts();
    if (!r.ok) {
      if (!client.hasSession()) signedOut();
      else if (pending) show(SYNC_FAILED_NOTE);
      return;
    }
    // saved here while the answer was on its way, or a save still waiting: this device's book is the newer one
    const localWins = pending || JSON.stringify(local.book()) !== before;
    if (r.value.book && !localWins) return take(r.value, null);
    owned = r.value.ownedLooks;
    revision = r.value.book?.revision ?? 0;
    pending = true;
    show(null);
    await push();
  }

  const run = (job: () => Promise<void>): Promise<void> => {
    const next = (busy ?? Promise.resolve()).then(job).catch(() => show(SYNC_FAILED_NOTE));
    busy = next;
    return next;
  };

  return {
    /** Read the account (sign-in, or the Fighter Builder opening). Does nothing without a session. */
    pull(): Promise<void> {
      if (!client.hasSession()) {
        signedOut();
        return Promise.resolve();
      }
      return run(read);
    },
    /** The player saved: send it. Before the first read the read itself sends or replaces it. */
    saved(): Promise<void> {
      if (!client.hasSession() || revision === null) return Promise.resolve();
      pending = true;
      return run(push);
    },
  };
}

export type LoadoutSync = ReturnType<typeof createLoadoutSync>;
