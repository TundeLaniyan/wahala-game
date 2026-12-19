/**
 * QUICK MATCH end to end on a real server (real sockets, real Ed25519 tickets): the SERVER opens the casual lobby and announces it; a ticketed
 * guest joins it; nobody can start, configure or keep it; it starts by itself; and a new lobby opens when the match is over. (One server per
 * file: Colyseus' matchmaker is a process singleton.)
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHandoffSigner } from '../../player-platform/src/handoff/signer';
import { PlatformLink } from '../src/core/platform';
import type { PlatformConfig } from '../src/core/platform';
import { MSG } from '../../src/net/protocol';
import { joinById, until, startTestServer } from './helpers';
import type { TestServer } from './helpers';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

let signer: Awaited<ReturnType<typeof createHandoffSigner>>;
let server: TestServer;
const notices: { state: string; roomCode: string | null; humans: number; maxPlayers: number }[] = [];
const cfg: PlatformConfig = {
  jwksUrl: 'http://platform.invalid/.well-known/jwks.json',
  audience: 'wahala-rumble',
  internalUrl: 'http://platform.invalid',
  secret: 'x'.repeat(32),
  requireTicket: true,
};

const open = (): string | null => {
  const n = notices.at(-1);
  return n && n.state === 'open' ? n.roomCode : null;
};
const ticket = async (sub: string, name: string, room: string): Promise<string> =>
  (await signer.sign({ sub, name, char: 'streetBaller', room, party: null, restricted: false })).token;

beforeAll(async () => {
  signer = await createHandoffSigner({ audience: 'wahala-rumble', clock: () => new Date() });
  const link = new PlatformLink(cfg, {
    keys: signer.keys(),
    fetch: async (url, init) => {
      if (url.endsWith('/internal/v1/quick-match')) notices.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  });
  server = await startTestServer(
    { countdownMs: 150 },
    {
      platform: link,
      quick: { enabled: true, maxHumans: 2, maxPlaying: 1, fillSec: 1, durationSec: 60, resultsLingerSec: 1 },
      quickTickMs: 100,
    },
  );
});
afterAll(async () => {
  await server.close();
});

describe('Quick Match on a real server', () => {
  let code = '';

  it('the server opens a casual lobby by itself and the platform is told which room it is', async () => {
    await until('an open quick match is announced', () => open() !== null);
    code = open()!;
    expect(code).toMatch(/^[A-Z0-9]{6}$/);
    expect(notices.at(-1)).toMatchObject({ state: 'open', humans: 0, maxPlayers: 2 });
  });

  it('a guest without a ticket cannot get in, even knowing the code', async () => {
    await expect(joinById(server, code, 'Walker')).rejects.toThrow(/invited players only/);
  });

  it('a ticket for another room is refused', async () => {
    await expect(joinById(server, code, 'Ada', { ticket: await ticket(A, 'Ada', 'ZZZZZZ') })).rejects.toThrow(
      /not valid for this room/,
    );
  });

  it('a ticketed guest joins; the lobby is a casual one: nobody hosts it, starts it, changes it or keeps it', async () => {
    const ada = await joinById(server, code, 'typed', { ticket: await ticket(A, 'Ada', code) });
    await until('lobby message', () => ada.lobby !== null);
    const lobby = ada.lobby!;
    expect(lobby.private).toBe(false);
    expect(lobby.settings).toMatchObject({ game: 'deathmatch', durationSec: 60, friendlyFire: false });
    expect(lobby.members[0]!.name).toBe('Ada');
    expect(lobby.controlled).toBeUndefined();
    // the join is announced: one of two seats is taken
    await until('humans announced', () => notices.at(-1)?.humans === 1);
    // a player cannot start it, change the settings or ask for a rematch
    ada.room.send(MSG.start, {});
    ada.room.send(MSG.settings, { durationSec: 600 });
    ada.room.send(MSG.rematch, {});
    await until('notices', () => ada.notices.length >= 1);
    expect(ada.lobby!.phase).toBe('lobby');
    expect(ada.lobby!.settings.durationSec).toBe(60);
    // the same account cannot take a second seat
    await expect(joinById(server, code, 'Ada2', { ticket: await ticket(A, 'Ada', code) })).rejects.toThrow();
    await until('it starts by itself after the fill window', () => ada.lobby?.phase === 'playing', 15_000);
    expect(ada.lobby!.settings.arenaId).toBeTruthy();
    // a running casual match: no second lobby, the platform is told "busy"
    await until('busy is announced', () => notices.at(-1)?.state === 'busy');
    expect(notices.at(-1)!.roomCode).toBeNull();
    await ada.leave();
  });

  it('when the match is gone a new casual lobby opens with a new code', async () => {
    await until('a fresh open lobby', () => open() !== null && open() !== code, 20_000);
    const b = await joinById(server, open()!, 'x', { ticket: await ticket(B, 'Bayo', open()!) });
    await until('joined', () => b.lobby !== null);
    expect(b.lobby!.members[0]!.name).toBe('Bayo');
    await b.leave();
  });

  it('the control numbers are on /metrics for the operator', async () => {
    const r = await fetch(`${server.http}/metrics`);
    const body = (await r.json()) as { quickMatch: { created: number; state: string } };
    expect(body.quickMatch.created).toBeGreaterThanOrEqual(2);
  });
});
