import { createLocalJWKSet } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyHandoffTicket } from '../src/handoff/verify';
import { QUICK_MATCH_STALE_MS, QUICK_TICKET_GAP_MS } from '../src/quickmatch/service';
import { client, internalCall, newGuest, startHarness } from './helpers';
import type { Api, Harness } from './helpers';

let h: Harness;
let api: Api;
beforeAll(async () => {
  h = await startHarness({ PLATFORM_TICKET_SCOPE: 'test-session' });
  api = client(h.base);
});
afterAll(() => h.close());

const ROOM = 'Q7M2XA';
const announce = (o: Record<string, unknown>) =>
  internalCall(h.base, h.clock, '/internal/v1/quick-match', {
    state: 'open',
    roomCode: ROOM,
    humans: 1,
    maxPlayers: 4,
    retryAfterSec: 0,
    ...o,
  });

describe('Quick Match: platform side', () => {
  it('says plainly when this server pays no Career XP', async () => {
    const off = await startHarness({ PLATFORM_CAREER_ENABLED: '0' });
    try {
      const a = client(off.base);
      const g = await newGuest(a);
      expect((await a.get('/v1/quick-match', g.access)).body.xpAwarded).toBe(false);
    } finally {
      await off.close();
    }
  });

  it('is off until the match server says otherwise, and says so without a room code', async () => {
    const g = await newGuest(api);
    const s = await api.get('/v1/quick-match', g.access);
    expect(s.body).toMatchObject({ state: 'off', xpAwarded: true });
    expect((await api.post('/v1/quick-match/ticket', {}, g.access)).status).toBe(404);
  });

  it('needs a signed-in player; no player and no bad signature can announce a room', async () => {
    expect((await api.get('/v1/quick-match')).status).toBe(401);
    expect((await api.post('/v1/quick-match/ticket', {})).status).toBe(401);
    const g = await newGuest(api);
    const body = { state: 'open', roomCode: ROOM, humans: 0, maxPlayers: 4, retryAfterSec: 0 };
    expect((await api.post('/internal/v1/quick-match', body, g.access)).status).toBeGreaterThanOrEqual(401);
    const bad = await internalCall(h.base, h.clock, '/internal/v1/quick-match', body, {
      secret: 'x'.repeat(40),
    });
    expect(bad.status).toBe(401);
  });

  it('rejects malformed announcements', async () => {
    expect((await announce({ state: 'maybe' })).status).toBe(400);
    expect((await announce({ roomCode: 'bad!' })).status).toBe(400);
    expect((await announce({ roomCode: null })).status).toBe(400);
    expect((await announce({ humans: 99 })).status).toBe(400);
  });

  it('an open room gives a ticket for exactly that room, never a party ticket, and the status hides the code', async () => {
    expect((await announce({})).status).toBe(200);
    const g = await newGuest(api);
    const s = await api.get('/v1/quick-match', g.access);
    expect(s.body).toEqual({ state: 'open', humans: 1, maxPlayers: 4, retryAfterSec: 0, xpAwarded: true });
    expect(JSON.stringify(s.body)).not.toContain(ROOM);
    const t = await api.post('/v1/quick-match/ticket', {}, g.access);
    expect(t.status).toBe(201);
    expect(t.body).toMatchObject({ roomCode: ROOM, audience: 'wahala-rumble' });
    const jwks = createLocalJWKSet(((await api.get('/.well-known/jwks.json')).body ?? {}) as never);
    const ok = await verifyHandoffTicket(t.body.ticket, {
      keys: jwks,
      audience: 'wahala-rumble',
      roomCode: ROOM,
      now: h.clock.now,
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.claims).toMatchObject({ sub: g.id, room: ROOM, party: null });
    const wrong = await verifyHandoffTicket(t.body.ticket, {
      keys: jwks,
      audience: 'wahala-rumble',
      roomCode: 'ZZZZZZ',
      now: h.clock.now,
    });
    expect(wrong).toEqual({ ok: false, reason: 'wrong_room' });
    // the test-session scope still refuses a party's own room
    const party = (await api.post('/v1/parties', {}, g.access)).body.party;
    expect((await api.post(`/v1/parties/${party.id}/match/ticket`, {}, g.access)).status).toBe(403);
  });

  it('one player cannot hoard tickets: a second ask inside the gap is 429', async () => {
    await announce({ humans: 0, maxPlayers: 32 });
    const g = await newGuest(api);
    expect((await api.post('/v1/quick-match/ticket', {}, g.access)).status).toBe(201);
    const again = await api.post('/v1/quick-match/ticket', {}, g.access);
    expect(again.status).toBe(429);
    h.clock.advance(QUICK_TICKET_GAP_MS + 100);
    expect((await api.post('/v1/quick-match/ticket', {}, g.access)).status).toBe(201);
  });

  it('seats handed out count against the cap before the match server has caught up', async () => {
    await announce({ humans: 0, maxPlayers: 2 });
    const [a, b, c] = [await newGuest(api), await newGuest(api), await newGuest(api)];
    expect((await api.post('/v1/quick-match/ticket', {}, a.access)).status).toBe(201);
    expect((await api.post('/v1/quick-match/ticket', {}, b.access)).status).toBe(201);
    const full = await api.post('/v1/quick-match/ticket', {}, c.access);
    expect(full.status).toBe(409);
    expect(full.body.error.retryAfterMs).toBeGreaterThanOrEqual(5000);
    expect((await api.get('/v1/quick-match', c.access)).body.state).toBe('busy');
  });

  it('busy, paused and off give no ticket; paused says why', async () => {
    const g = await newGuest(api);
    await announce({ state: 'busy', roomCode: null, humans: 0, maxPlayers: 0, retryAfterSec: 90 });
    const busy = await api.post('/v1/quick-match/ticket', {}, g.access);
    expect(busy.status).toBe(409);
    expect((await api.get('/v1/quick-match', g.access)).body).toMatchObject({
      state: 'busy',
      retryAfterSec: 90,
    });
    await announce({ state: 'paused', roomCode: null, humans: 0, maxPlayers: 0, retryAfterSec: 60 });
    const paused = await api.post('/v1/quick-match/ticket', {}, g.access);
    expect(paused.status).toBe(409);
    expect(paused.body.error.message).toMatch(/organised test/);
    await announce({ state: 'off', roomCode: null, humans: 0, maxPlayers: 0, retryAfterSec: 0 });
    expect((await api.post('/v1/quick-match/ticket', {}, g.access)).status).toBe(404);
  });

  it('a match server that falls silent is treated as off, never pointing at a vanished room', async () => {
    await announce({});
    const g = await newGuest(api);
    expect((await api.get('/v1/quick-match', g.access)).body.state).toBe('open');
    h.clock.advance(QUICK_MATCH_STALE_MS + 1000);
    expect((await api.get('/v1/quick-match', g.access)).body.state).toBe('off');
    expect((await api.post('/v1/quick-match/ticket', {}, g.access)).status).toBe(404);
  });
});
