/**
 * QUICK MATCH rules (docs/ops/HOSTED_QUICK_MATCH.md), pure: room caps, pausing for an organised test, back-off, what the platform is told.
 */
import { describe, expect, it } from 'vitest';
import {
  QUICK_DEFAULTS,
  QUICK_MATCH_XP,
  QuickMatchManager,
  loadQuickMatchConfig,
} from '../src/core/quickMatch';
import type { QuickAnnouncement, QuickMatchConfig, QuickPhase, QuickRoomView } from '../src/core/quickMatch';

interface FakeRoom {
  code: string;
  phase: QuickPhase;
  humans: number;
}

function rig(over: Partial<QuickMatchConfig> = {}) {
  const cfg: QuickMatchConfig = { ...QUICK_DEFAULTS, enabled: true, maxHumans: 4, ...over };
  let t = 0;
  let n = 0;
  let paused = false;
  let failCreate = false;
  const rooms: FakeRoom[] = [];
  const said: QuickAnnouncement[] = [];
  const closed: string[] = [];
  let announceOk = true;
  const m = new QuickMatchManager(cfg, {
    now: () => t,
    rooms: () => rooms.map((r): QuickRoomView => ({ ...r, maxHumans: cfg.maxHumans })),
    create: async () => {
      if (failCreate) throw new Error('rooms_full');
      const code = `ROOM${String(++n).padStart(2, '0')}`;
      rooms.push({ code, phase: 'lobby', humans: 0 });
      return code;
    },
    closeEmpty: (code) => {
      closed.push(code);
      const i = rooms.findIndex((r) => r.code === code);
      if (i >= 0) rooms.splice(i, 1);
    },
    paused: () => paused,
    announce: async (a) => {
      said.push(a);
      return announceOk;
    },
  });
  return {
    m,
    rooms,
    said,
    closed,
    advance: (ms: number) => (t += ms),
    pause: (v: boolean) => (paused = v),
    failCreate: (v: boolean) => (failCreate = v),
    announceOk: (v: boolean) => (announceOk = v),
    last: () => said.at(-1)!,
    beat: async (ms = 2000) => {
      t += ms;
      await m.tick();
    },
  };
}

describe('Quick Match manager', () => {
  it('opens exactly one casual lobby and tells the platform which', async () => {
    const r = rig();
    await r.beat();
    await r.beat();
    expect(r.rooms).toHaveLength(1);
    expect(r.last()).toMatchObject({ state: 'open', roomCode: 'ROOM01', humans: 0, maxPlayers: 4 });
  });

  it('does nothing at all when disabled, and says it is off', async () => {
    const r = rig({ enabled: false });
    await r.beat();
    expect(r.rooms).toHaveLength(0);
    expect(r.last().state).toBe('off');
  });

  it('keeps the open lobby up to date as people join, and opens the next one only after the first is no longer joinable', async () => {
    const r = rig();
    await r.beat();
    r.rooms[0]!.humans = 3;
    await r.beat();
    expect(r.last()).toMatchObject({ state: 'open', humans: 3 });
    r.rooms[0]!.humans = 4; // full: its countdown begins
    r.rooms[0]!.phase = 'countdown';
    await r.beat();
    // one casual match is allowed to run (maxPlaying 1): no second lobby while it counts down or plays
    expect(r.rooms).toHaveLength(1);
    expect(r.last().state).toBe('busy');
    r.rooms[0]!.phase = 'playing';
    await r.beat();
    expect(r.rooms).toHaveLength(1);
    expect(r.last()).toMatchObject({ state: 'busy', roomCode: null });
  });

  it('opens a fresh lobby as soon as the running match is over (the results do not hold a match slot)', async () => {
    const r = rig();
    await r.beat();
    r.rooms[0]!.humans = 4;
    r.rooms[0]!.phase = 'playing';
    await r.beat();
    r.rooms[0]!.phase = 'results';
    await r.beat();
    expect(r.rooms).toHaveLength(2);
    expect(r.last()).toMatchObject({ state: 'open', roomCode: 'ROOM02' });
  });

  it('never runs more casual matches than RUMBLE_QUICK_MAX_PLAYING', async () => {
    const r = rig({ maxPlaying: 2 });
    await r.beat();
    r.rooms[0]!.phase = 'playing';
    r.rooms[0]!.humans = 4;
    await r.beat();
    expect(r.rooms).toHaveLength(2); // a second lobby may open
    r.rooms[1]!.phase = 'playing';
    r.rooms[1]!.humans = 4;
    await r.beat();
    await r.beat();
    expect(r.rooms).toHaveLength(2);
    expect(r.last().state).toBe('busy');
  });

  it('pauses while an organised test is open: no new lobby, empty lobbies are closed, a lobby with people is left alone', async () => {
    const r = rig();
    await r.beat();
    r.rooms[0]!.humans = 2;
    r.pause(true);
    await r.beat();
    expect(r.closed).toEqual([]);
    expect(r.last().state).toBe('paused');
    r.rooms[0]!.humans = 0;
    await r.beat();
    expect(r.closed).toEqual(['ROOM01']);
    await r.beat();
    expect(r.rooms).toHaveLength(0);
    r.pause(false);
    await r.beat();
    expect(r.rooms).toHaveLength(1);
    expect(r.last().state).toBe('open');
  });

  it('backs off after a refused creation instead of retrying every beat', async () => {
    const r = rig();
    r.failCreate(true);
    await r.beat();
    expect(r.rooms).toHaveLength(0);
    expect(r.m.stats.createFailed).toBe(1);
    r.failCreate(false);
    await r.beat(2000);
    expect(r.rooms).toHaveLength(0); // still backing off (15 s)
    await r.beat(14_000);
    expect(r.rooms).toHaveLength(1);
  });

  it('repeats the notice so a silent server expires, but not on every beat', async () => {
    const r = rig();
    await r.beat();
    const n = r.said.length;
    await r.beat(2000);
    await r.beat(2000);
    expect(r.said.length).toBe(n);
    await r.beat(8000);
    expect(r.said.length).toBe(n + 1);
  });

  it('retries a notice the platform did not accept', async () => {
    const r = rig();
    r.announceOk(false);
    await r.beat();
    const n = r.said.length;
    r.announceOk(true);
    await r.beat(1000);
    expect(r.said.length).toBe(n + 1);
    expect(r.m.stats.announceFailed).toBeGreaterThan(0);
  });

  it('says "off" when the server shuts down', async () => {
    const r = rig();
    await r.beat();
    await r.m.shutdown();
    expect(r.last().state).toBe('off');
  });

  it('awards nothing: casual matches carry zero XP', () => {
    expect(QUICK_MATCH_XP).toBe(0);
  });
});

describe('Quick Match settings', () => {
  it('are off by default and fail closed on a typo', () => {
    expect(loadQuickMatchConfig({}).enabled).toBe(false);
    expect(loadQuickMatchConfig({ RUMBLE_QUICK_MATCH: '1' }).enabled).toBe(true);
    expect(() => loadQuickMatchConfig({ RUMBLE_QUICK_MATCH: 'yes' })).toThrow(/0 or 1/);
    expect(() => loadQuickMatchConfig({ RUMBLE_QUICK_MAX_HUMANS: '99' })).toThrow(/2 to 32/);
    expect(() => loadQuickMatchConfig({ RUMBLE_QUICK_MAX_PLAYING: '0' })).toThrow(/1 to 8/);
    expect(() => loadQuickMatchConfig({ RUMBLE_QUICK_FILL_SEC: 'x' })).toThrow(/whole number/);
  });
  it('have measured-conservative defaults: one casual match at a time, 16 humans, a 25 s fill window, 3 minutes', () => {
    expect(loadQuickMatchConfig({ RUMBLE_QUICK_MATCH: '1' })).toMatchObject({
      maxHumans: 16,
      maxPlaying: 1,
      fillSec: 25,
      durationSec: 180,
    });
  });
});
