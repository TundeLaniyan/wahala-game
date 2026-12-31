import { describe, expect, it } from 'vitest';
import { Lobby } from '../src/core/Lobby';
import {
  TEST_PRESETS,
  TestSession,
  evaluateStart,
  outcomeOf,
  parseTestConfig,
} from '../src/core/testSession';
import type { TestSessionConfig } from '../src/core/testSession';
import { defaultSettings } from '../src/core/options';
import {
  FEEDBACK_COMMENT_MAX,
  cleanComment,
  validateFeedback,
  validateTelemetry,
} from '../../src/net/protocol';

const cfg = (raw: unknown): TestSessionConfig => {
  const r = parseTestConfig(raw);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

describe('test presets and configuration', () => {
  it('has exactly the five capacities, each totalling 32', () => {
    expect(TEST_PRESETS.map((p) => [p.id, p.humans, p.bots])).toEqual([
      ['connectivity', 2, 30],
      ['gameplay', 4, 28],
      ['stability', 8, 24],
      ['performance', 16, 16],
      ['capacity', 32, 0],
    ]);
    for (const p of TEST_PRESETS) expect(p.humans + p.bots).toBe(32);
  });

  it('a preset gets the defaults: free-for-all, random stage, 3 minutes, Standard bots, friendly fire off, real humans', () => {
    expect(cfg({ preset: 'performance' })).toMatchObject({
      preset: 'performance',
      humans: 16,
      bots: 16,
      mode: 'deathmatch',
      arena: 'random',
      durationSec: 180,
      difficulty: 'standard',
      friendlyFire: false,
      evidence: 'real',
    });
  });

  it('refuses a preset with altered numbers, unknown presets and unknown values', () => {
    expect(parseTestConfig({ preset: 'gameplay', humans: 5 }).ok).toBe(false);
    expect(parseTestConfig({ preset: 'gameplay', bots: 20 }).ok).toBe(false);
    expect(parseTestConfig({ preset: 'huge' }).ok).toBe(false);
    expect(parseTestConfig({ preset: 'gameplay', mode: 'survival' }).ok).toBe(false);
    expect(parseTestConfig({ preset: 'gameplay', arena: 'nowhere' }).ok).toBe(false);
    expect(parseTestConfig({ preset: 'gameplay', durationSec: 7 }).ok).toBe(false);
    expect(parseTestConfig({ preset: 'gameplay', difficulty: 'godlike' }).ok).toBe(false);
    expect(parseTestConfig({ preset: 'gameplay', evidence: 'maybe' }).ok).toBe(false);
    expect(parseTestConfig('x').ok).toBe(false);
    expect(parseTestConfig(null).ok).toBe(false);
  });

  it('custom combinations: humans 1..32, humans + bots <= 32 and >= 2', () => {
    expect(cfg({ humans: 6 })).toMatchObject({ preset: 'custom', humans: 6, bots: 26 });
    expect(cfg({ humans: 6, bots: 10 })).toMatchObject({ humans: 6, bots: 10 });
    expect(cfg({ preset: 'custom', humans: 32 })).toMatchObject({ humans: 32, bots: 0 });
    for (const bad of [
      { humans: 0 },
      { humans: 33 },
      { humans: 2.5 },
      { humans: 20, bots: 13 },
      { humans: 1, bots: 0 },
      { humans: 3, bots: -1 },
      { humans: '4' },
      {},
    ])
      expect(parseTestConfig(bad).ok, JSON.stringify(bad)).toBe(false);
  });
});

describe('who may start a test match', () => {
  const m = (ready: boolean, connected = true) => ({ ready, connected });
  const c = { humans: 4, bots: 28 };

  it('waits for the intended humans and never starts a short lobby as if it were the target', () => {
    const d = evaluateStart(c, 'lobby', [m(true), m(true)]);
    expect(d.ok).toBe(false);
    expect(d.refusal).toBe('waiting_for_humans');
    expect(d).toMatchObject({ humans: 2, bots: 30, belowTarget: true });
  });

  it('waits for everybody to be ready', () => {
    const d = evaluateStart(c, 'lobby', [m(true), m(true), m(true), m(false)]);
    expect(d.refusal).toBe('not_ready');
  });

  it('starts with exactly the target, all ready', () => {
    const d = evaluateStart(c, 'lobby', [m(true), m(true), m(true), m(true)]);
    expect(d).toMatchObject({ ok: true, humans: 4, bots: 28, belowTarget: false });
  });

  it('the founder can start with fewer on purpose: bots fill the seats and it is flagged below target', () => {
    const d = evaluateStart(c, 'lobby', [m(true), m(true)], { allowFewer: true });
    expect(d).toMatchObject({ ok: true, humans: 2, bots: 30, belowTarget: true });
  });

  it('the founder can start although somebody is not ready, only when they say so', () => {
    const members = [m(true), m(true), m(true), m(false)];
    expect(evaluateStart(c, 'lobby', members).ok).toBe(false);
    expect(evaluateStart(c, 'lobby', members, { allowUnready: true }).ok).toBe(true);
  });

  it('refuses more humans than the target, an empty room, a wrong phase and an overlapping match', () => {
    expect(
      evaluateStart(
        c,
        'lobby',
        Array.from({ length: 5 }, () => m(true)),
      ).refusal,
    ).toBe('over_target');
    expect(evaluateStart(c, 'lobby', [], { allowFewer: true }).refusal).toBe('no_humans');
    expect(evaluateStart(c, 'playing', [m(true)]).refusal).toBe('not_in_lobby');
    expect(
      evaluateStart(
        c,
        'lobby',
        Array.from({ length: 4 }, () => m(true)),
        {},
        true,
      ).refusal,
    ).toBe('another_match_running');
  });

  it('a custom test with fewer than 32 seats keeps its own total', () => {
    const d = evaluateStart({ humans: 3, bots: 5 }, 'lobby', [m(true), m(true), m(true)]);
    expect(d).toMatchObject({ ok: true, humans: 3, bots: 5 });
    expect(
      evaluateStart({ humans: 3, bots: 5 }, 'lobby', [m(true), m(true)], { allowFewer: true }).bots,
    ).toBe(6);
  });
});

describe('the controlled lobby', () => {
  const make = (humans: number, bots: number): Lobby => {
    const t = 0;
    const lobby = new Lobby(
      {
        maxHumans: 32,
        seats: 32,
        isPrivate: true,
        autoStartMs: 30_000,
        countdownMs: 3000,
        settings: defaultSettings(),
      },
      () => t,
    );
    lobby.configureControlled({ humans, bots, label: 'Test', telemetry: true }, defaultSettings());
    return lobby;
  };
  const join = (l: Lobby, n: number): void => {
    for (let i = 0; i < n; i++) l.join(`s${i}`, { name: `Player ${i}`, characterId: 'ada' as never });
  };

  it('admits only the target, never starts by itself when full, and the host cannot start, change or rematch', () => {
    const l = make(3, 29);
    join(l, 3);
    expect(l.phase).toBe('lobby'); // an ordinary full room would count down
    expect(l.join('extra', { name: 'Extra', characterId: 'ada' as never })).toMatchObject({
      ok: false,
      code: 'full',
    });
    expect(l.start('s0')).toMatchObject({ ok: false, code: 'controlled' });
    expect(l.updateSettings('s0', { durationSec: 180 })).toMatchObject({ ok: false, code: 'controlled' });
    expect(l.rematch('s0')).toMatchObject({ ok: false, code: 'controlled' });
    expect(l.botsToFill).toBe(29);
  });

  it('the founder starts, cancels and returns the room to the lobby; seats are humans + bots', () => {
    const l = make(2, 6);
    join(l, 2);
    expect(l.controlStart().ok).toBe(true);
    expect(l.phase).toBe('countdown');
    expect(l.controlCancel().ok).toBe(true);
    expect(l.phase).toBe('lobby');
    l.controlStart();
    const seats = l.begin();
    expect(seats).toHaveLength(8);
    expect(seats.filter((s) => s.kind === 'human')).toHaveLength(2);
    expect(l.controlToLobby().ok).toBe(false); // not finished yet
    l.endMatch();
    expect(l.controlToLobby().ok).toBe(true);
    expect(l.phase).toBe('lobby');
    expect(l.members.every((x) => !x.ready && x.seat === null)).toBe(true);
    expect(l.view('ABC123').controlled).toMatchObject({ target: 2, botsExpected: 6, label: 'Test' });
  });

  it('an ordinary room is unchanged', () => {
    const l = new Lobby(
      {
        maxHumans: 32,
        seats: 32,
        isPrivate: true,
        autoStartMs: 30_000,
        countdownMs: 3000,
        settings: defaultSettings(),
      },
      () => 0,
    );
    expect(l.view('ABC123').controlled).toBeUndefined();
    expect(l.controlStart()).toMatchObject({ ok: false, code: 'not_controlled' });
  });

  it('a test cannot be reconfigured outside the lobby', () => {
    const l = make(1, 31);
    join(l, 1);
    l.controlStart();
    expect(() =>
      l.configureControlled({ humans: 2, bots: 30, label: 'x', telemetry: true }, defaultSettings()),
    ).toThrow();
  });
});

describe('the session record', () => {
  it('records actual counts, below-target starts, peaks, drops and keeps member ids opaque', () => {
    let t = 0;
    const s = new TestSession('ts-1', cfg({ preset: 'gameplay' }), () => new Date(2026, 0, 1, 0, 0, t++));
    const a = s.memberId('session-abc');
    expect(a).toBe('m1');
    expect(s.memberId('session-abc')).toBe('m1');
    expect(s.sessionOf('m1')).toBe('session-abc');
    s.startMatch({
      humans: 2,
      bots: 30,
      arena: 'rumbleOshodi',
      arenaWasRandom: true,
      override: { allowFewer: true, allowUnready: false },
      connected: 2,
    });
    s.noteDrop('session-abc');
    s.noteReconnect('session-abc');
    s.noteConnected(3);
    s.finishMatch({ endTick: 10800, resultRows: 32, connectedAtEnd: 2 });
    s.returnedToLobby();
    const m = s.matches[0]!;
    expect(m).toMatchObject({
      targetHumans: 4,
      humansAtStart: 2,
      botsAtStart: 30,
      belowTarget: true,
      drops: 1,
      reconnects: 1,
      peakConnectedHumans: 3,
      completed: true,
      returnedToLobby: true,
      evidence: 'real',
    });
    const log = JSON.stringify(s.eventsAfter(0).events);
    expect(log).not.toContain('session-abc');
  });

  it('telemetry: validated, rate limited, summarised', () => {
    const ok = {
      fps: 58,
      frameP95Ms: 21,
      rttP50Ms: 40,
      rttP95Ms: 90,
      jitterMs: 6,
      rttSamples: 10,
      loadMs: 3200,
      errors: 0,
      stalls: 0,
      stallMaxMs: 0,
      device: 'phone',
      browser: 'safari',
    };
    expect(validateTelemetry(ok)).not.toBeNull();
    expect(validateTelemetry({ ...ok, fps: -1 })).toBeNull();
    expect(validateTelemetry({ ...ok, fps: Number.NaN })).toBeNull();
    expect(validateTelemetry({ ...ok, device: 'toaster' })).toBeNull();
    expect(validateTelemetry({ ...ok, extra: 1 })).toBeNull();
    const s = new TestSession('ts-2', cfg({ preset: 'connectivity' }));
    expect(s.addTelemetry('a', validateTelemetry(ok)!, 0)).toBe(true);
    expect(s.addTelemetry('a', validateTelemetry(ok)!, 1000)).toBe(false); // too soon
    expect(s.addTelemetry('a', validateTelemetry({ ...ok, fps: 30 })!, 20_000)).toBe(true);
    expect(s.telemetryOf(s.memberId('a'))).toMatchObject({
      reports: 2,
      fps: 44,
      fpsMin: 30,
      device: 'phone',
    });
    expect(s.telemetryRejected).toBe(1);
  });
});

describe('optional match feedback', () => {
  const ok = { matchId: 'ABC234-1', rating: 4, smooth: 'yes', controlsOk: true, comment: 'good' };

  it('accepts only the exact bounded shape and cleans the comment to one plain line', () => {
    expect(validateFeedback(ok)).toEqual(ok);
    for (const bad of [
      null,
      [],
      { ...ok, extra: 1 },
      { ...ok, rating: 0 },
      { ...ok, rating: 6 },
      { ...ok, rating: 2.5 },
      { ...ok, smooth: 'no' },
      { ...ok, controlsOk: 'yes' },
      { ...ok, matchId: '' },
      { ...ok, matchId: 'x'.repeat(65) },
      { ...ok, comment: 'x'.repeat(FEEDBACK_COMMENT_MAX + 1) },
    ])
      expect(validateFeedback(bad)).toBeNull();
    expect(cleanComment('  a\r\n\tb\u0000\u001b[31m\u202ec  ')).toBe('a b[31mc');
  });

  it('one per player per finished match, latest wins, too fast is dropped, unknown matches are refused', () => {
    const s = new TestSession('ts-f', cfg({ preset: 'connectivity' }));
    const msg = validateFeedback(ok)!;
    s.startMatch({
      humans: 2,
      bots: 30,
      arena: 'rumbleOshodi',
      arenaWasRandom: false,
      override: { allowFewer: false, allowUnready: false },
      connected: 2,
    });
    expect(s.addFeedback('a', msg, 0)).toBe(false); // not finished yet
    s.finishMatch({ endTick: 600, resultRows: 32, connectedAtEnd: 2, matchId: 'ABC234-1' });
    expect(s.addFeedback('a', msg, 10_000)).toBe(true);
    expect(s.addFeedback('a', { ...msg, rating: 1 }, 10_500)).toBe(false); // too soon
    expect(s.addFeedback('a', { ...msg, rating: 2 }, 20_000)).toBe(true);
    expect(s.addFeedback('b', { ...msg, matchId: 'ABC234-9' }, 20_000)).toBe(false);
    expect(s.matches[0]!.feedback.map((f) => [f.member, f.rating])).toEqual([['m1', 2]]);
    expect(JSON.stringify(s.matches)).not.toContain('ABC234');
    expect(s.feedbackRejected).toBe(3);
  });

  it('the outcome names no player', () => {
    const players = [
      { seat: 0, isBot: false },
      { seat: 1, isBot: true },
    ] as never;
    expect(outcomeOf({ draw: false, winnerSeat: 1, winnerTeam: null, players })).toEqual({
      draw: false,
      winnerKind: 'bot',
      winnerTeam: null,
    });
    expect(outcomeOf({ draw: false, winnerSeat: null, winnerTeam: 1, players }).winnerKind).toBe('team');
    expect(outcomeOf({ draw: true, winnerSeat: null, winnerTeam: null, players }).winnerKind).toBeNull();
  });
});
