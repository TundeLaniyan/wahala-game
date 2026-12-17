/**
 * Quick-play (public match) tickets against the REAL match server: the operator switch, the ticket kinds and single use. A separate
 * file because the match server's matchmaker is process-global: one server per test file.
 */
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type * as ServerApp from '../../server/src/app';
import type * as ServerLimits from '../../server/src/core/limits';
import type * as ServerOptions from '../../server/src/core/options';
import type * as ServerPlatform from '../../server/src/core/platform';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_SECRET, client, newGuest, startHarness } from './helpers';
import type { Harness } from './helpers';

const serverDir = fileURLToPath(new URL('../../server/', import.meta.url));
const haveServer = existsSync(`${serverDir}node_modules/@colyseus/core`);

interface SdkRoom {
  roomId: string;
  onMessage(type: string, cb: (m: never) => void): void;
  leave(consented?: boolean): Promise<void>;
}
interface Lobby {
  members: { name: string; verified?: boolean; playerId?: string }[];
}
type Sdk = new (url: string) => {
  create(room: string, opts: unknown): Promise<SdkRoom>;
  joinById(id: string, opts: unknown): Promise<SdkRoom>;
  joinOrCreate(room: string, opts: unknown): Promise<SdkRoom>;
};

describe.skipIf(!haveServer)('quick-play tickets on the real match server', () => {
  let h: Harness;
  const servers: { port: number; close(): Promise<void> }[] = [];
  let SdkClass: Sdk;
  const imp = async <T>(rel: string): Promise<T> =>
    (await import(pathToFileURL(`${serverDir}${rel}`).href)) as T;

  beforeAll(async () => {
    h = await startHarness();
    const require = createRequire(`${serverDir}package.json`);
    SdkClass = ((await import(pathToFileURL(require.resolve('@colyseus/sdk')).href)) as { Client: Sdk })
      .Client;
  });
  afterAll(async () => {
    for (const s of servers) await s.close();
    await h?.close();
  });

  const until = async (what: string, cond: () => boolean, timeoutMs = 20_000) => {
    const end = Date.now() + timeoutMs;
    while (!cond()) {
      if (Date.now() > end) throw new Error(`timed out: ${what}`);
      await new Promise((r) => setTimeout(r, 20));
    }
  };

  async function start(quickTickets: boolean) {
    const { startRumbleServer } = await imp<typeof ServerApp>('src/app.ts');
    const { DEFAULT_RUNTIME } = await imp<typeof ServerOptions>('src/core/options.ts');
    const { UNLIMITED_LIMITS } = await imp<typeof ServerLimits>('src/core/limits.ts');
    const { PlatformLink } = await imp<typeof ServerPlatform>('src/core/platform.ts');
    const link = new PlatformLink(
      {
        jwksUrl: `${h.base}/.well-known/jwks.json`,
        audience: 'wahala-rumble',
        internalUrl: h.base,
        secret: TEST_SECRET,
        requireTicket: false,
        ...(quickTickets ? { quickTickets: true } : {}),
      },
      { now: () => h.clock.now.getTime() },
    );
    const srv = await startRumbleServer({
      port: 0,
      host: '127.0.0.1',
      development: true,
      platform: link,
      runtime: {
        ...DEFAULT_RUNTIME,
        fast: true,
        countdownMs: 150,
        reconnectSeconds: 5,
        limits: UNLIMITED_LIMITS,
      },
    });
    servers.push(srv);
    return srv;
  }

  it('with the switch off (the default) a ticket sent to quick play is refused exactly as before', async () => {
    const api = client(h.base);
    const p = await newGuest(api, 'Quick Off');
    const q = (await api.post('/v1/quick-play/ticket', {}, p.access)).body.ticket as string;
    const srv = await start(false);
    try {
      await expect(
        new SdkClass(`http://127.0.0.1:${srv.port}`).joinOrCreate('rumble', {
          name: p.name,
          mode: 'ffa',
          ticket: q,
        }),
      ).rejects.toThrow(/not used for quick play/);
      // and ticketless quick play still works: a guest takes an anonymous seat
      const lobbies: Lobby[] = [];
      const room = await new SdkClass(`http://127.0.0.1:${srv.port}`).joinOrCreate('rumble', {
        name: 'Anon Typed',
        mode: 'ffa',
      });
      room.onMessage('lobby', (m) => lobbies.push(m as unknown as Lobby));
      await until('anonymous in the lobby', () => (lobbies.at(-1)?.members.length ?? 0) === 1);
      expect(lobbies.at(-1)!.members[0]!.verified).toBeFalsy();
      await room.leave();
    } finally {
      await srv.close();
      servers.length = 0;
    }
  }, 120_000);

  it('quick play takes a quick-play ticket only when the operator switched it on, and only that kind of ticket', async () => {
    const api = client(h.base);
    const p = await newGuest(api, 'Quick Lagos');
    const q = (await api.post('/v1/quick-play/ticket', {}, p.access)).body.ticket as string;
    const srv = await start(true);
    try {
      const open = new SdkClass(`http://127.0.0.1:${srv.port}`);
      // a private-room ticket and a host ticket never stand in for a quick-play ticket
      const party = (await api.post('/v1/parties', { mode: 'ffa' }, p.access)).body.party;
      const host = (await api.post(`/v1/parties/${party.id}/match/ticket`, {}, p.access)).body
        .ticket as string;
      await expect(open.joinOrCreate('rumble', { name: p.name, mode: 'ffa', ticket: host })).rejects.toThrow(
        /ticket/,
      );
      // the quick-play ticket seats the player as a VERIFIED platform player in a public room
      const lobbies: Lobby[] = [];
      const room = await open.joinOrCreate('rumble', { name: 'Typed Name', mode: 'ffa', ticket: q });
      room.onMessage('lobby', (m) => lobbies.push(m as unknown as Lobby));
      await until('verified in the public lobby', () => (lobbies.at(-1)?.members.length ?? 0) === 1);
      expect(lobbies.at(-1)!.members[0]).toMatchObject({ verified: true, playerId: p.id, name: p.name });
      // single use
      await expect(open.joinOrCreate('rumble', { name: p.name, mode: 'ffa', ticket: q })).rejects.toThrow(
        /ticket/,
      );
      // a quick ticket is not valid for a private room code either
      const priv = await new SdkClass(`http://127.0.0.1:${srv.port}`).create('rumble', {
        private: true,
        name: 'Host Typed',
      });
      const q2 = (await api.post('/v1/quick-play/ticket', {}, (await newGuest(api, 'Quick Two')).access)).body
        .ticket as string;
      await expect(
        new SdkClass(`http://127.0.0.1:${srv.port}`).joinById(priv.roomId, { name: 'Intruder', ticket: q2 }),
      ).rejects.toThrow(/ticket/);
      await priv.leave();
      await room.leave();
    } finally {
      await srv.close();
      servers.length = 0;
    }
  }, 120_000);
});
