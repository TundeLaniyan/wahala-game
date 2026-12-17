/**
 * What the match server tells the player platform so that career XP can be decided there (and never here): the source of the
 * match, and a measurement of what each human seat actually did. Pure unit tests: no sockets, no clocks.
 */
import { describe, expect, it } from 'vitest';
import { CHARACTER_IDS } from '../../src/sim';
import { RumbleMatch } from '../src/core/RumbleMatch';
import type { SeatSpec } from '../src/core/RumbleMatch';
import { matchSourceOf } from '../src/core/matchSource';
import { loadPlatformConfig } from '../src/core/platform';

describe('the source of a match is decided from the server’s own state, strictest label first', () => {
  const room = (o: Partial<Parameters<typeof matchSourceOf>[0]> = {}) =>
    matchSourceOf({ testFast: false, testSession: null, isPrivate: false, ...o });

  it('a quick-play room is public and a party leader’s room is private', () => {
    expect(room()).toBe('public');
    expect(room({ isPrivate: true })).toBe('private');
  });

  it('a Control Centre test session is beta_test, or simulated when the founder declared the run simulated', () => {
    expect(room({ isPrivate: true, testSession: { evidence: 'real' } })).toBe('beta_test');
    expect(room({ isPrivate: true, testSession: { evidence: 'simulated' } })).toBe('simulated');
    expect(room({ testSession: { evidence: 'real' } })).toBe('beta_test'); // never `public`, whatever else is set
  });

  it('the automated test-fast mode is simulated whatever else is true of the room', () => {
    expect(room({ testFast: true })).toBe('simulated');
    expect(room({ testFast: true, isPrivate: true })).toBe('simulated');
    expect(room({ testFast: true, testSession: { evidence: 'real' } })).toBe('simulated');
  });
});

describe('quick-play tickets are an explicit operator switch', () => {
  it('are off unless PLATFORM_QUICK_TICKETS=1, and cannot be on without the keys to verify them', () => {
    expect(loadPlatformConfig({}).quickTickets).toBeFalsy();
    expect(
      loadPlatformConfig({ PLATFORM_JWKS_URL: 'http://x/jwks', PLATFORM_QUICK_TICKETS: '0' }).quickTickets,
    ).toBe(false);
    expect(
      loadPlatformConfig({ PLATFORM_JWKS_URL: 'http://x/jwks', PLATFORM_QUICK_TICKETS: '1' }).quickTickets,
    ).toBe(true);
    expect(() => loadPlatformConfig({ PLATFORM_QUICK_TICKETS: '1' })).toThrow(/PLATFORM_JWKS_URL/);
  });
});

describe('per-seat measurements for the platform', () => {
  const seats: SeatSpec[] = Array.from({ length: 6 }, (_, i) => ({
    name: i < 3 ? `Human${i}` : `BOT ${i}`,
    characterId: CHARACTER_IDS[i]!,
    kind: i < 3 ? 'human' : 'bot',
  }));
  const make = () => {
    const m = new RumbleMatch({
      matchId: 'm-career',
      arenaId: 'rumbleOshodi',
      game: 'deathmatch',
      durationSec: 120,
      seats,
      seed: 11,
      graceSeconds: 1,
      dropPolicy: 'bot',
    });
    for (const s of [0, 1, 2]) m.connect(s);
    return m;
  };

  it('lists only the human seats and counts the seconds a human really held a direction or pressed a button', () => {
    const m = make();
    let seq = 0;
    for (let t = 0; t < 600; t++) {
      // seat 0 plays (a direction held, a generator now and then); seat 1 is connected but idle; seat 2 only taps a button once
      m.input(0, { s: ++seq, m: t % 120 < 60 ? 'right' : 'left', h: false, b: t % 90 === 0 ? 1 : 0 }, t * 16);
      if (t === 100) m.input(2, { s: 1, m: null, h: false, b: 1 }, t * 16);
      m.step();
    }
    const by = new Map(m.seatMeasurements().map((x) => [x.seat, x]));
    expect([...by.keys()]).toEqual([0, 1, 2]); // bots have no entry
    expect(by.get(0)!.activeSeconds).toBeGreaterThan(5); // seconds of real play (a fighter that dies stops counting)
    expect(by.get(1)!.activeSeconds).toBe(0); // idle: nothing to be paid for
    expect(by.get(2)!.activeSeconds).toBeLessThan(0.1);
    for (const x of by.values()) expect(x).toMatchObject({ autopilotSeconds: 0, absentSeconds: 0, drops: 0 });
  });

  it('separates the grace window (absent) from bot-controlled time, and counts the drop', () => {
    const m = make();
    for (let t = 0; t < 60; t++) m.step();
    m.disconnect(1);
    for (let t = 0; t < 60 + 120; t++) m.step(); // 1 s grace (absent), then a bot plays 2 s
    const x = m.seatMeasurements().find((s) => s.seat === 1)!;
    expect(x.drops).toBe(1);
    expect(x.absentSeconds).toBeGreaterThanOrEqual(0.9);
    expect(x.absentSeconds).toBeLessThanOrEqual(1.1);
    expect(x.autopilotSeconds).toBeGreaterThanOrEqual(1.9);
    expect(x.autopilotSeconds).toBeLessThanOrEqual(2.1);
    // and the client results message is unchanged (these numbers are not on it)
    expect(Object.keys(m.results())).not.toContain('seatMeasurements');
  });

  it('a seat that comes back within the grace window loses no control time to a bot', () => {
    const m = make();
    for (let t = 0; t < 30; t++) m.step();
    m.disconnect(2);
    for (let t = 0; t < 30; t++) m.step(); // half a second away
    m.connect(2);
    for (let t = 0; t < 120; t++) m.step();
    const x = m.seatMeasurements().find((s) => s.seat === 2)!;
    expect(x.autopilotSeconds).toBe(0);
    expect(x.absentSeconds).toBeLessThanOrEqual(0.6);
    expect(m.results().players[2]!.controlledByBotAtEnd).toBe(false);
  });

  it('a seat replaced for good ends the match under bot control (the platform reads that as leaving early)', () => {
    const m = make();
    for (let t = 0; t < 120; t++) m.step();
    m.replaceWithBot(0);
    for (let t = 0; t < 120; t++) m.step();
    expect(m.results().players[0]!.controlledByBotAtEnd).toBe(true);
    expect(m.seatMeasurements().find((s) => s.seat === 0)!.autopilotSeconds).toBeGreaterThanOrEqual(1.9);
  });
});
