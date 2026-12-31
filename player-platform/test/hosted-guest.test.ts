import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig, validateConfig } from '../src/config';
import { createRateLimiter } from '../src/http/rateLimit';
import { client, internalCall, newGuest, startHarness } from './helpers';
import type { Harness } from './helpers';

/**
 * Hosted guest access (docs/ops/HOSTED_GUEST_ACCESS.md): open nickname-only guests are safe to host only because (1) strangers can
 * never get a ticket for a room of their own (`PLATFORM_TICKET_SCOPE=test-session`) and (2) everybody together is capped.
 */
const open: Harness[] = [];
afterAll(async () => {
  for (const h of open) await h.close();
});
const ROOM = 'K7M2QX';

describe('ticket scope: test-session', () => {
  it('a guest gets a ticket for the founder-opened test room, and for nothing else', async () => {
    const h = await startHarness({ PLATFORM_TICKET_SCOPE: 'test-session' });
    open.push(h);
    const api = client(h.base);
    await internalCall(h.base, h.clock, '/internal/v1/test-sessions', {
      roomCode: ROOM,
      open: true,
      maxPlayers: 4,
    });
    const g = await newGuest(api);
    const t = await api.post('/v1/test-session/ticket', {}, g.access);
    expect(t.status).toBe(201);
    expect(t.body.roomCode).toBe(ROOM);
    // a party of one's own, and the host ticket that would open a bot-filled room, are refused
    const party = (await api.post('/v1/parties', {}, g.access)).body.party;
    const own = await api.post(`/v1/parties/${party.id}/match/ticket`, {}, g.access);
    expect(own.status).toBe(403);
    expect(own.body.error.code).toBe('forbidden');
  });

  it('with the default scope the party ticket is unchanged', async () => {
    const h = await startHarness();
    open.push(h);
    const api = client(h.base);
    const g = await newGuest(api);
    const party = (await api.post('/v1/parties', {}, g.access)).body.party;
    expect((await api.post(`/v1/parties/${party.id}/match/ticket`, {}, g.access)).status).toBe(201);
  });

  it('a typo never widens it: any value other than all / test-session is a configuration error', () => {
    const base = { PLATFORM_ENV: 'test', PLATFORM_MOCK_IDP: '1' };
    expect(loadConfig(base).ticketScope).toBe('all');
    expect(validateConfig(loadConfig({ ...base, PLATFORM_TICKET_SCOPE: 'test-session' }))).toEqual([]);
    expect(validateConfig(loadConfig({ ...base, PLATFORM_TICKET_SCOPE: 'test-sesion' })).join(' ')).toMatch(
      /TICKET_SCOPE/,
    );
    expect(validateConfig(loadConfig({ ...base, PLATFORM_TICKET_SCOPE: 'none' })).join(' ')).toMatch(
      /TICKET_SCOPE/,
    );
  });
});

describe('everyone-together guest creation cap', () => {
  it('stops a flood spread over many addresses, answers 429 with a wait, and refills over time', async () => {
    // 60 an hour = 1 a minute with a burst of 5; the per-address limit is set high so only the global cap is under test
    const h = await startHarness(
      { PLATFORM_GUEST_HOURLY_CAP: '60', PLATFORM_GUEST_CREATE_RATE: '100/600' },
      { limiter: createRateLimiter(() => new Date(h!.clock.now)) },
    );
    open.push(h);
    const api = client(h.base);
    for (let i = 0; i < 5; i++) expect((await api.post('/v1/auth/guest', {})).status).toBe(201);
    const refused = await api.post('/v1/auth/guest', {});
    expect(refused.status).toBe(429);
    expect(refused.body.error.code).toBe('rate_limited');
    h.clock.advance(61_000);
    expect((await api.post('/v1/auth/guest', {})).status).toBe(201);
    expect((await api.post('/v1/auth/guest', {})).status).toBe(429);
  });

  it('a refused invite does not spend the shared budget (strangers cannot drain it by guessing)', async () => {
    const h = await startHarness(
      {
        PLATFORM_GUEST_HOURLY_CAP: '60',
        PLATFORM_GUEST_CREATE_RATE: '100/600',
        PLATFORM_INVITE_REQUIRED: '1',
        PLATFORM_INVITE_CODES: 'beta-A7xQ2mK9pL',
      },
      { limiter: createRateLimiter(() => new Date(h!.clock.now)) },
    );
    open.push(h);
    const api = client(h.base);
    for (let i = 0; i < 20; i++)
      expect((await api.post('/v1/auth/guest', { inviteCode: 'wrong-wrong-wrong' })).status).toBe(403);
    for (let i = 0; i < 5; i++)
      expect((await api.post('/v1/auth/guest', { inviteCode: 'beta-A7xQ2mK9pL' })).status).toBe(201);
  });

  it('is off by default', () => {
    expect(loadConfig({}).guestHourlyCap).toBe(0);
    expect(loadConfig({ PLATFORM_GUEST_HOURLY_CAP: '300' }).guestHourlyCap).toBe(300);
  });
});
