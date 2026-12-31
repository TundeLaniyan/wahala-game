/**
 * The account sync of the saved loadouts (online/platform/loadoutSync.ts): the account wins on sign-in, an empty account takes the
 * local book, later saves are pushed, another device's newer book wins, and a platform that does not answer changes nothing.
 */
import { describe, expect, it } from 'vitest';
import { defaultBook, saveSlot } from '../../src/app/loadouts';
import type { LoadoutBook } from '../../src/app/loadouts';
import type { PlatformError } from '../../src/online/platform/client';
import {
  SYNC_CONFLICT_NOTE,
  SYNC_FAILED_NOTE,
  createLoadoutSync,
  toWire,
} from '../../src/online/platform/loadoutSync';
import type { SyncClient } from '../../src/online/platform/loadoutSync';
import type { LoadoutBookWire } from '../../src/online/platform/types';

const error = (status: number): PlatformError => ({
  code: status === 409 ? 'conflict' : 'network',
  message: 'x',
  status,
  requestId: null,
  retryAfterMs: null,
});

function setup() {
  const server = { book: null as LoadoutBookWire | null, owned: [] as string[], down: false, session: true };
  const puts: LoadoutBookWire[] = [];
  const client: SyncClient = {
    hasSession: () => server.session,
    async loadouts() {
      if (server.down) return { ok: false, error: error(0) };
      return { ok: true, value: { book: server.book, ownedLooks: server.owned } };
    },
    async saveLoadouts(book) {
      if (server.down) return { ok: false, error: error(0) };
      if (book.revision !== (server.book?.revision ?? 0)) return { ok: false, error: error(409) };
      puts.push(book);
      server.book = { ...book, revision: book.revision + 1 };
      return { ok: true, value: { book: server.book, ownedLooks: server.owned } };
    },
  };
  let book: LoadoutBook = defaultBook('streetBaller');
  let shown = { signedIn: false, owned: [] as string[], note: null as string | null };
  const sync = createLoadoutSync(client, {
    book: () => book,
    apply: (b) => (book = b),
    show: (s) => (shown = s),
  });
  const rename = (name: string): void => {
    book = saveSlot(book, 0, { ...book.slots[0]!, name });
  };
  return { server, puts, sync, rename, book: () => book, shown: () => shown };
}

describe('loadout account sync', () => {
  it('uploads the local book to an account that has none, and pushes later saves', async () => {
    const t = setup();
    t.rename('Local');
    await t.sync.pull();
    expect(t.server.book).toMatchObject({ revision: 1 });
    expect(t.server.book!.slots[0]!.name).toBe('Local');
    t.rename('Later');
    await t.sync.saved();
    expect(t.server.book!.slots[0]!.name).toBe('Later');
    expect(t.server.book!.revision).toBe(2);
    expect(t.shown()).toEqual({ signedIn: true, owned: [], note: null });
  });

  it('the account’s book wins on sign-in, keeping the local-only generator choice', async () => {
    const t = setup();
    t.server.owned = ['skin_baller_night_court'];
    const remote = toWire(defaultBook('streetBaller'), [], 4);
    remote.slots[0] = { ...remote.slots[0]!, name: 'Cloud', look: 'skin_baller_night_court' };
    t.server.book = remote;
    await t.sync.pull();
    expect(t.book().slots[0]).toMatchObject({ name: 'Cloud', look: 'skin_baller_night_court' });
    expect(t.shown().owned).toEqual(['skin_baller_night_court']);
    expect(t.puts).toHaveLength(0);
  });

  it('never sends an experimental generator or a look the account does not own', () => {
    const b = defaultBook('streetBaller');
    b.slots[0] = { ...b.slots[0]!, generator: 'wideArea', look: 'skin_baller_night_court' };
    expect(toWire(b, [], 0).slots[0]).toMatchObject({ generator: 'standard', look: 'default' });
  });

  it('another device’s newer book wins a conflict', async () => {
    const t = setup();
    await t.sync.pull();
    t.server.book = { ...t.server.book!, revision: 9 };
    t.server.book.slots = t.server.book.slots.map((s) => ({ ...s, name: 'Other phone' }));
    t.rename('Mine');
    await t.sync.saved();
    expect(t.book().slots[0]!.name).toBe('Other phone');
    expect(t.shown().note).toBe(SYNC_CONFLICT_NOTE);
  });

  it('a platform that is down changes nothing, says so quietly, and the save goes up later', async () => {
    const t = setup();
    await t.sync.pull();
    t.server.down = true;
    t.rename('Kept');
    await t.sync.saved();
    expect(t.book().slots[0]!.name).toBe('Kept');
    expect(t.shown().note).toBe(SYNC_FAILED_NOTE);
    t.server.down = false;
    await t.sync.pull();
    expect(t.server.book!.slots[0]!.name).toBe('Kept');
    expect(t.shown().note).toBeNull();
  });

  it('without a session nothing is sent and nothing is owned', async () => {
    const t = setup();
    t.server.session = false;
    await t.sync.pull();
    await t.sync.saved();
    expect(t.puts).toHaveLength(0);
    expect(t.shown()).toEqual({ signedIn: false, owned: [], note: null });
  });
});
