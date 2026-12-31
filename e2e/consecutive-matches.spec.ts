/**
 * Several matches back to back in ONE page session (the Start tap, the loader, the renderer, the audio engine and the HUD are all
 * long-lived singletons; only the match is rebuilt). `e2e/audio.spec.ts` "a match plays its arena track ..." once failed in CI because
 * the SECOND match of its page session never showed its HUD (docs/CI.md, decision FC-8), so this spec states the whole contract of a
 * second, third and fourth start on its own, with no music-specific steps in the way:
 *  - every start ends with the loading screen gone, the HUD up, the board measured for the HUD rail, nothing left in the loader
 *    (no run in flight, no frame waiter, no loading state) and exactly one more `starts` than before;
 *  - a released match really runs: the hold is lifted and the simulation clock advances on the page's own frames;
 *  - the audio engine follows each start (match scene, the arena's track, one more entry in the playlist history);
 *  - the renderer does not keep GPU resources from the match before (geometries and textures are flat between warm starts).
 * Nothing here raises a timeout or waits longer than the other specs: each wait is the same 120 s HUD allowance `inMatch` gives a
 * software-rendered start.
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseArena, exitMatch, open, startMatch } from './helpers';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface LoadProbe {
  state: unknown;
  starts: number;
  busy: boolean;
  frames: number;
  frameWaiters: number;
  screen: string;
}
interface Snapshot {
  load: LoadProbe;
  tick: number;
  board: number;
  geometries: number;
  textures: number;
  scene: string;
  track: string | null;
  arenaId: string | null;
  history: number;
}

const snapshot = (page: Page): Promise<Snapshot> =>
  page.evaluate(() => {
    const w = (window as any).__WAHALA__;
    const stats = w.stats();
    const music = w.music();
    return {
      load: w.matchLoad(),
      tick: w.getState()?.tick ?? -1, // null between matches
      board: w.store.getState().board?.length ?? 0,
      geometries: stats.geometries,
      textures: stats.textures,
      scene: music.scene,
      track: music.track,
      arenaId: music.arenaId,
      history: music.history.length,
    };
  });

/** The match is released (not frozen by a test hook) and the simulation clock moves on the page's own animation frames. */
async function expectRunning(page: Page): Promise<void> {
  const before = (await snapshot(page)).tick;
  await page.evaluate(() => {
    (window as any).__WAHALA__.controller().frozen = false;
  });
  await expect.poll(async () => (await snapshot(page)).tick, { timeout: 60_000 }).toBeGreaterThan(before);
  await page.evaluate(() => {
    (window as any).__WAHALA__.controller().frozen = true; // the tests below step the clock themselves
  });
}

test.describe('consecutive matches in one page session', () => {
  test('every start reaches its HUD, releases its loader, drives the audio and keeps the GPU resources flat', async ({
    page,
  }, info) => {
    test.skip(
      info.project.name !== 'desktop',
      'one viewport is enough: this is about the lifecycle, not the layout',
    );
    test.setTimeout(480_000); // four matches on software WebGL
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await open(page, '&nobots');
    await page.getByTestId('home-settings-icon').click(); // the first gesture unlocks audio
    await page.getByTestId('settings-close').click();

    // bus park (warm-up) -> market (warm-up: a first visit creates its textures) -> bus park -> bus park again
    const sequence = ['danfoBusPark', 'balogunMarket', 'danfoBusPark', 'danfoBusPark'];
    const seen: Snapshot[] = [];
    for (const [i, arena] of sequence.entries()) {
      await chooseArena(page, arena);
      await startMatch(page, { competitors: 2 }); // HUD visible and loading screen gone, or it fails with the loader's phase
      await expect(page.getByTestId('match-loading')).toHaveCount(0);
      await expect(page.getByTestId('hud')).toBeVisible();

      // the loader is back to rest and counted exactly this start
      const s = await snapshot(page);
      expect(s.load.starts, `match ${i + 1}: starts`).toBe(i + 1);
      expect(s.load.busy, `match ${i + 1}: loader busy`).toBe(false);
      expect(s.load.state, `match ${i + 1}: loading state`).toBeNull();
      expect(s.load.frameWaiters, `match ${i + 1}: frame waiters left`).toBe(0);
      expect(s.load.screen).toBe('playing');
      // the board was measured for the HUD rail (four corners)
      expect(s.board, `match ${i + 1}: board corners`).toBe(4);

      await expectRunning(page);

      // the audio engine followed the start: the match scene, this arena, one more entry in the playlist history
      await expect
        .poll(async () => (await snapshot(page)).track, {
          timeout: 30_000,
          message: `match ${i + 1}: music track`,
        })
        .not.toBeNull();
      const a = await snapshot(page);
      expect(a.scene).toBe('match');
      expect(a.arenaId).toBe(arena);
      expect(a.history, `match ${i + 1}: playlist history`).toBe(i + 1);
      seen.push(a);

      await page.keyboard.press('Escape');
      await expect(page.getByTestId('pause-overlay')).toBeVisible();
      await exitMatch(page);
      await expect(page.getByTestId('title-screen')).toBeVisible();
      const after = await page.evaluate(() => (window as any).__WAHALA__.matchLoad() as LoadProbe);
      expect(after.busy, `after match ${i + 1}: loader busy`).toBe(false);
      expect(after.state).toBeNull();
    }

    // matches 3 and 4 are both warm starts of the same arena: restarting it adds nothing to the GPU (the match before it is released)
    const [, , a3, a4] = seen as [Snapshot, Snapshot, Snapshot, Snapshot];
    expect(Math.abs(a4.textures - a3.textures), 'textures, restart').toBeLessThanOrEqual(3);
    expect(Math.abs(a4.geometries - a3.geometries), 'geometries, restart').toBeLessThanOrEqual(3);
    expect(errors).toEqual([]);
  });
});
