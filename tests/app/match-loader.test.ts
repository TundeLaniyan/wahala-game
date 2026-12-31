/**
 * The match loading lifecycle (app/matchLoader.ts, decisions ML1-ML8) with fake paint, time and frames: a tap is
 * acknowledged before any heavy work, duplicate taps start nothing, slow model loading shows the real count and never
 * waits for ever, a failed start offers Retry / Back, the match is held until its first frames are drawn, and the
 * loading screen never outlives the start.
 */
import { describe, expect, it, vi } from 'vitest';
import { MatchLoader, loadStep, loadTitle } from '../../src/app/matchLoader';
import type { MatchLoadState } from '../../src/app/matchLoader';

/** A manually driven clock: `wait(ms)` resolves when `advance` passes it. */
function rig(
  o: {
    assets?: Promise<unknown> | null;
    counts?: () => { done: number; total: number } | null;
    models?: () => Promise<unknown> | null;
  } = {},
) {
  const log: (MatchLoadState | null)[] = [];
  const holds: boolean[] = [];
  let now = 0;
  const timers: { at: number; resolve: () => void }[] = [];
  let frames: (() => void) | null = null;
  const paints: (() => void)[] = [];
  const deps = {
    publish: (s: MatchLoadState | null) => log.push(s && { ...s }),
    afterPaint: () => new Promise<void>((r) => paints.push(r)),
    assetsPending: () => o.assets ?? null,
    assetCounts: () => o.counts?.() ?? null,
    framesDrawn: () => new Promise<void>((r) => (frames = r)),
    hold: (h: boolean) => holds.push(h),
    wait: (ms: number) => new Promise<void>((r) => timers.push({ at: now + ms, resolve: r })),
    modelsPending: o.models,
  };
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  return {
    log,
    holds,
    deps,
    paint: async () => {
      await flush();
      while (paints.length) paints.shift()!();
      await flush();
    },
    frame: async () => {
      await flush();
      frames?.();
      await flush();
    },
    advance: async (ms: number) => {
      now += ms;
      for (const t of timers.filter((t) => t.at <= now)) t.resolve();
      await flush();
    },
    phases: () => log.map((s) => s?.phase ?? null),
  };
}

const opts = { assetWaitMs: 20_000, sceneWaitMs: 12_000, firstFrames: 2 };

describe('the match loader', () => {
  it('shows the loading screen before the heavy start, holds the match until its first frames, then goes', async () => {
    const r = rig();
    const loader = new MatchLoader(r.deps, opts);
    const start = vi.fn();
    const done = loader.run('match', start, vi.fn());
    await Promise.resolve();
    // acknowledged at once; nothing heavy has run yet
    expect(r.phases()).toEqual(['starting']);
    expect(start).not.toHaveBeenCalled();
    expect(r.holds).toEqual([true]); // held from the tap: nothing plays on behind the loading screen
    await r.paint(); // the loading screen painted -> the arena is built after one more paint
    await r.paint();
    expect(start).toHaveBeenCalledTimes(1);
    expect(r.holds).toEqual([true]); // no simulation time while the screen is up
    expect(r.phases().at(-1)).toBe('scene');
    await r.frame();
    expect(await done).toBe(true);
    expect(r.phases().at(-1)).toBeNull(); // removed once the first frames are drawn
    expect(r.holds).toEqual([true, false]);
    expect(loader.busy).toBe(false);
  });

  it('rapid taps: only the first starts a session', async () => {
    const r = rig();
    const loader = new MatchLoader(r.deps, opts);
    const start = vi.fn();
    const first = loader.run('match', start, vi.fn());
    const second = loader.run('match', start, vi.fn());
    const third = loader.run('rematch', start, vi.fn());
    expect(await second).toBe(false);
    expect(await third).toBe(false);
    await r.paint();
    await r.paint();
    await r.frame();
    expect(await first).toBe(true);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('slow model loading shows the real count and never waits for ever', async () => {
    let counts = { done: 3, total: 31 };
    const r = rig({ assets: new Promise(() => {}), counts: () => counts });
    const loader = new MatchLoader(r.deps, opts);
    const start = vi.fn();
    const done = loader.run('mission', start, vi.fn());
    await r.paint();
    expect(r.log.at(-1)).toMatchObject({ phase: 'assets', kind: 'mission', assets: { done: 3, total: 31 } });
    expect(loadStep(r.log.at(-1)!)).toBe('Loading fighters and vehicles 3 / 31');
    counts = { done: 17, total: 31 };
    await r.advance(250);
    expect(r.log.at(-1)).toMatchObject({ phase: 'assets', assets: { done: 17, total: 31 } });
    expect(start).not.toHaveBeenCalled();
    // the preload never settles (a stuck connection): after the limit the match starts anyway (drawn fallbacks)
    for (let t = 0; t < 20_000; t += 250) await r.advance(250);
    await r.paint();
    expect(start).toHaveBeenCalledTimes(1);
    await r.frame();
    expect(await done).toBe(true);
  });

  it('models that finish loading let the start go on at once', async () => {
    let settle!: () => void;
    const r = rig({
      assets: new Promise<void>((res) => (settle = res)),
      counts: () => ({ done: 30, total: 31 }),
    });
    const loader = new MatchLoader(r.deps, opts);
    const start = vi.fn();
    const done = loader.run('match', start, vi.fn());
    await r.paint();
    settle();
    await r.advance(0);
    await r.paint();
    expect(start).toHaveBeenCalledTimes(1);
    await r.frame();
    expect(await done).toBe(true);
  });

  it('a failed start shows the reason with Retry and Back; Retry runs the same start, Back undoes it', async () => {
    const r = rig();
    const loader = new MatchLoader(r.deps, opts);
    let fail = true;
    const start = vi.fn(() => {
      if (fail) throw new Error('WebGL context lost');
    });
    const back = vi.fn();
    const done = loader.run('raid', start, back);
    await r.paint();
    await r.paint();
    expect(await done).toBe(false);
    expect(r.log.at(-1)).toMatchObject({ phase: 'failed', kind: 'raid', error: 'WebGL context lost' });
    expect(r.holds).toEqual([true]); // held under the failure screen (a field mission must not play on behind it)
    expect(loader.busy).toBe(true); // a Play tap behind the failure screen starts nothing
    expect(await loader.run('match', vi.fn(), vi.fn())).toBe(false);
    // Retry: the same start again, this time it works
    fail = false;
    const again = loader.retry();
    await r.paint();
    await r.paint();
    await r.frame();
    expect(await again).toBe(true);
    expect(start).toHaveBeenCalledTimes(2);
    expect(back).not.toHaveBeenCalled();
    // a second failure, then Back
    fail = true;
    const third = loader.run('match', start, back);
    await r.paint();
    await r.paint();
    expect(await third).toBe(false);
    loader.back();
    expect(back).toHaveBeenCalledTimes(1);
    expect(r.holds.at(-1)).toBe(false); // Back releases it
    expect(r.log.at(-1)).toBeNull();
    expect(loader.busy).toBe(false);
  });

  it('a first frame that never comes does not leave the loading screen over the match', async () => {
    const r = rig();
    const loader = new MatchLoader(r.deps, opts);
    const done = loader.run('match', vi.fn(), vi.fn());
    await r.paint();
    await r.paint();
    expect(r.phases().at(-1)).toBe('scene');
    await r.advance(12_000);
    expect(await done).toBe(true);
    expect(r.phases().at(-1)).toBeNull();
    expect(r.holds.at(-1)).toBe(false);
  });

  it('clear() removes a failure screen (leaving for the menu) and never a start in flight', async () => {
    const r = rig();
    const loader = new MatchLoader(r.deps, opts);
    const run = loader.run('match', vi.fn(), vi.fn());
    loader.clear(); // in flight: ignored, the start finishes normally
    await r.paint();
    await r.paint();
    await r.frame();
    expect(await run).toBe(true);
    const failing = loader.run(
      'match',
      () => {
        throw new Error('x');
      },
      vi.fn(),
    );
    await r.paint();
    await r.paint();
    await failing;
    loader.clear();
    expect(r.log.at(-1)).toBeNull();
    expect(loader.busy).toBe(false);
  });

  it('names the kind of start', () => {
    expect(loadTitle('match')).toBe('Starting the match');
    expect(loadTitle('rematch')).toBe('Setting up the rematch');
    expect(loadTitle('mission')).toBe('Heading into the district');
    expect(loadTitle('raid')).toBe('Breaking into the raid');
  });

  it('waits for the on-demand character models the first frames asked for, then for the frames that draw them', async () => {
    let arrive!: () => void;
    const models = new Promise<void>((r) => (arrive = r));
    let pending: Promise<void> | null = null;
    const r = rig({ models: () => pending });
    const loader = new MatchLoader(r.deps, { ...opts, modelWaitMs: 6_000 });
    const done = loader.run('mission', () => (pending = models), vi.fn());
    await r.paint();
    await r.paint();
    await r.frame(); // the first frames requested the models
    expect(r.phases().at(-1)).toBe('scene'); // still up: the models are loading
    expect(r.holds).toEqual([true]);
    arrive();
    await r.frame(); // the frames that draw them
    expect(await done).toBe(true);
    expect(r.phases().at(-1)).toBeNull();
    expect(r.holds).toEqual([true, false]);
  });

  it('consecutive starts in one session each get a clean run: own id, own hold and release, nothing left over (decision FC-8)', async () => {
    const r = rig();
    const loader = new MatchLoader(r.deps, opts);
    const starts = vi.fn();
    const ids = (): number[] => [...new Set(r.log.filter((s) => s !== null).map((s) => s!.id))];

    // 1: the first frames never come (a slow renderer): the screen goes on the timer
    const first = loader.run('match', starts, vi.fn());
    await r.paint();
    await r.paint();
    await r.advance(12_000);
    expect(await first).toBe(true);
    expect(loader.busy).toBe(false);
    expect(loader.state).toBeNull();

    // 2: the next start begins from the first phase again (an earlier timer or frame never skips a phase of it)
    const second = loader.run('match', starts, vi.fn());
    await Promise.resolve();
    expect(r.phases().at(-1)).toBe('starting');
    expect(loader.busy).toBe(true);
    await r.paint();
    await r.paint();
    expect(r.phases().at(-1)).toBe('scene');
    // the old run's 12 s timer is long gone: moving the clock on does not release a screen it never owned
    await r.advance(11_000);
    expect(r.phases().at(-1)).toBe('scene');
    await r.frame();
    expect(await second).toBe(true);

    // 3: a failed start, Retry, then success: the hold is taken per attempt and released at the end
    let attempts = 0;
    const flaky = (): void => {
      if (++attempts === 1) throw new Error('boom');
    };
    const third = loader.run('match', flaky, vi.fn());
    await r.paint();
    await r.paint();
    expect(await third).toBe(false);
    expect(r.phases().at(-1)).toBe('failed');
    const retry = loader.retry();
    await r.paint();
    await r.paint();
    await r.frame();
    expect(await retry).toBe(true);

    expect(starts).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual([1, 2, 3, 4]); // one id per attempt, in order
    expect(r.holds).toEqual([true, false, true, false, true, true, false]); // 1, 2, then 3 (held again on retry, released once)
    expect(r.phases().at(-1)).toBeNull();
    expect(loader.busy).toBe(false);
  });

  it('a slow model download never keeps the screen: it goes after modelWaitMs with the fallback look', async () => {
    const r = rig({ models: () => new Promise(() => {}) });
    const loader = new MatchLoader(r.deps, { ...opts, modelWaitMs: 6_000 });
    const done = loader.run('raid', vi.fn(), vi.fn());
    await r.paint();
    await r.paint();
    await r.frame();
    expect(r.phases().at(-1)).toBe('scene');
    await r.advance(6_000);
    await r.frame();
    expect(await done).toBe(true);
    expect(r.phases().at(-1)).toBeNull();
  });
});
