import { createLocalJWKSet } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyHandoffTicket } from '../src/handoff/verify';
import { TEST_SESSION_MAX_AGE_MS } from '../src/testsessions/service';
import { client, internalCall, newGuest, startHarness } from './helpers';
import type { Api, Harness } from './helpers';

let h: Harness;
let api: Api;
beforeAll(async () => {
  h = await startHarness();
  api = client(h.base);
});
afterAll(() => h.close());

const ROOM = 'K7M2QX';
const announce = (roomCode: string | null, open: boolean, maxPlayers = 8) =>
  internalCall(h.base, h.clock, '/internal/v1/test-sessions', { roomCode, open, maxPlayers });
const jwks = async () => (await api.get('/.well-known/jwks.json')).body;

describe('founder-controlled test session: platform side', () => {
  it('no open test: players get 404 and the status says closed (never a room code)', async () => {
    await announce(null, false);
    const g = await newGuest(api);
    expect((await api.get('/v1/test-session', g.access)).body).toEqual({ open: false, maxPlayers: 0 });
    expect((await api.post('/v1/test-session/ticket', {}, g.access)).status).toBe(404);
  });

  it('needs a signed-in player: no token, no ticket, and no player can announce a session', async () => {
    expect((await api.get('/v1/test-session')).status).toBe(401);
    expect((await api.post('/v1/test-session/ticket', {})).status).toBe(401);
    const g = await newGuest(api);
    expect(
      (await api.post('/internal/v1/test-sessions', { roomCode: ROOM, open: true, maxPlayers: 4 }, g.access))
        .status,
    ).toBeGreaterThanOrEqual(401);
    const bad = await internalCall(
      h.base,
      h.clock,
      '/internal/v1/test-sessions',
      { roomCode: ROOM, open: true, maxPlayers: 4 },
      { secret: 'x'.repeat(40) },
    );
    expect(bad.status).toBe(401);
  });

  it('an announced session gives each player a ticket for exactly that room, verifiable with the public key only', async () => {
    expect((await announce(ROOM, true, 4)).status).toBe(200);
    const g = await newGuest(api);
    const status = (await api.get('/v1/test-session', g.access)).body;
    expect(status).toEqual({ open: true, maxPlayers: 4 });
    expect(JSON.stringify(status)).not.toContain(ROOM);
    const t = await api.post('/v1/test-session/ticket', {}, g.access);
    expect(t.status).toBe(201);
    expect(t.body).toMatchObject({ roomCode: ROOM, audience: 'wahala-rumble' });
    const v = await verifyHandoffTicket(t.body.ticket, {
      keys: createLocalJWKSet((await jwks()) as never),
      audience: 'wahala-rumble',
      roomCode: ROOM,
      now: h.clock.now,
    });
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.claims).toMatchObject({ sub: g.id, name: g.name, room: ROOM, party: null });
    const wrong = await verifyHandoffTicket(t.body.ticket, {
      keys: createLocalJWKSet((await jwks()) as never),
      audience: 'wahala-rumble',
      roomCode: 'ZZZZZZ',
      now: h.clock.now,
    });
    expect(wrong).toEqual({ ok: false, reason: 'wrong_room' });
  });

  it('opening another room closes the first; closing it again removes tickets; a restart notice clears everything', async () => {
    await announce(ROOM, true);
    await announce('ABC234', true);
    const g = await newGuest(api);
    expect((await api.post('/v1/test-session/ticket', {}, g.access)).body.roomCode).toBe('ABC234');
    await announce('ABC234', false);
    expect((await api.post('/v1/test-session/ticket', {}, g.access)).status).toBe(404);
    await announce(ROOM, true);
    await announce(null, false);
    expect((await api.post('/v1/test-session/ticket', {}, g.access)).status).toBe(404);
  });

  it('a session the match server never closed stops giving tickets after a day', async () => {
    await announce(ROOM, true);
    const g = await newGuest(api);
    expect((await api.post('/v1/test-session/ticket', {}, g.access)).status).toBe(201);
    h.clock.advance(TEST_SESSION_MAX_AGE_MS + 60_000);
    const fresh = await newGuest(api);
    expect((await api.post('/v1/test-session/ticket', {}, fresh.access)).status).toBe(404);
  });

  it('a malformed announcement is refused', async () => {
    for (const body of [
      { roomCode: 'bad', open: true, maxPlayers: 4 },
      { roomCode: ROOM, open: 'yes', maxPlayers: 4 },
      { roomCode: ROOM, open: true, maxPlayers: 99 },
      {},
    ]) {
      const r = await internalCall(h.base, h.clock, '/internal/v1/test-sessions', body);
      expect(r.status, JSON.stringify(body)).toBe(400);
    }
  });
});
