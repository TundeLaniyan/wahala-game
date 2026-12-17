/* eslint-disable @typescript-eslint/no-explicit-any */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { open, startMatch } from './helpers';

/**
 * Floor traps are DRAWN as a physical slip / stumble (docs/CAREER_ARSENAL_HAZARDS.md section 9): the fighter does not keep running
 * while the oil carries them, the stumble lasts as long as the sim's daze, and the recovery ends upright. The same specs prove the
 * RULES did not move: oil still carries two tiles, a pothole still dazes for 0.6 s plus the step. The render clock is paused and
 * advanced by hand so a (slow, software-GL) frame never lets a 0.2 s fall run out between two checks.
 */
interface Rig {
  clip: string | null;
  slip: string | null;
}

/** Lays one trap four tiles ahead of the human on an open row (a scratch match: nothing but this test sees it). */
async function scenario(page: Page, kind: 'oil' | 'pothole'): Promise<void> {
  await page.evaluate((k) => {
    const w = (window as any).__WAHALA__;
    w.controller().frozen = true;
    w.stepTicks(200); // through the countdown
    const s = w.getState();
    const p = s.players[0];
    const y = Math.floor(s.height / 2);
    const x0 = Math.max(1, Math.floor(s.width / 2) - 4);
    for (let yy = y - 1; yy <= y + 1; yy++)
      for (let x = x0 - 1; x <= x0 + 8; x++) s.tiles[yy * s.width + x] = 0;
    s.floorHazards = { [y * s.width + x0 + 4]: k };
    p.x = p.stepFromX = x0;
    p.y = p.stepFromY = y;
    p.stepRemaining = 0;
    p.facing = 'right';
    p.slide = null;
    const T: any = {};
    T.me = () => w.getState().players[0];
    T.tick = (n: number) => {
      w.controller().forceIntent(0, { move: 'right' });
      w.advance(n);
    };
    T.until = (cond: () => boolean, max = 400) => {
      for (let i = 0; i < max && !cond(); i++) T.tick(1);
      return cond();
    };
    T.trapX = x0 + 4;
    (window as any).__trap = T;
    w.advance(1);
  }, kind);
}

/** Pauses the fake clock a little ahead of now; it keeps ticking until paused, so a slow frame can overtake the target: retry further out. */
async function pauseClock(page: Page): Promise<void> {
  for (const ahead of [400, 1500, 6000]) {
    try {
      await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + ahead));
      return;
    } catch (error) {
      if (ahead === 6000) throw error;
    }
  }
}

const rig = (page: Page): Promise<Rig | null> =>
  page.evaluate(() => (window as any).__WAHALA__.renderer().debugRig(0) as Rig | null);

// low graphics is the strictest case (fewest particles, no shadow pass) and the one phones use; the pose logic does not depend on quality
for (const quality of ['low'] as const) {
  test.describe(`floor-trap visuals at ${quality} graphics`, () => {
    test.beforeEach(async ({ page }) => {
      test.setTimeout(480_000);
      await page.clock.install();
      if (quality === 'low') await open(page, '&noattract&nobots');
      else {
        await page.goto('./?debug&q=high&seed=7&noattract&nobots');
        await expect(page.getByTestId('title-screen')).toBeVisible();
      }
      await startMatch(page, { waitPlaying: false });
    });

    test('oil: two tiles as before, but the legs stop running, the fighter goes down, and gets up again', async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await scenario(page, 'oil');
      await pauseClock(page);

      // walking up to the slick: a normal run, nothing slipping
      await page.evaluate(() =>
        (window as any).__trap.until(() => (window as any).__trap.me().x >= (window as any).__trap.trapX - 2),
      );
      await page.clock.runFor(250);
      const walking = await rig(page);
      expect(walking?.slip).toBeNull();
      expect(walking?.clip).toBe('Run');

      // onto the oil: the sim now carries them (slide set), and the drawn fighter must NOT be running
      const slideStart = await page.evaluate(() => {
        const T = (window as any).__trap;
        T.until(() => T.me().slide !== null);
        return { x: T.me().x, slide: T.me().slide.remaining };
      });
      expect(slideStart.slide).toBe(2); // the rule: two forced tiles
      await page.clock.runFor(200);
      const sliding = await rig(page);
      expect(sliding?.slip).toBe('oil');
      expect(sliding?.clip, 'the run clip must not play while the oil carries the fighter').not.toMatch(
        /^Run/,
      );

      // the sim carries them exactly the audited two tiles in the facing direction, then control returns
      const end = await page.evaluate(() => {
        const T = (window as any).__trap;
        T.until(() => T.me().slide === null);
        return { x: T.me().x };
      });
      expect(end.x - slideStart.x).toBe(2);

      // the fall lasts as long as the sim's slide (held while it slid), then the get-up finishes upright
      await page.clock.runFor(1200);
      const up = await rig(page);
      expect(up?.slip).toBeNull();
      expect(errors).toEqual([]);
    });

    test("pothole: the stumble lasts the sim's daze (0.6 s + the step), is not a run, and ends upright", async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await scenario(page, 'pothole');
      await pauseClock(page);

      const trig = await page.evaluate(() => {
        const T = (window as any).__trap;
        const w = (window as any).__WAHALA__;
        T.until(() => w.getState().tick < T.me().dazedUntil);
        const s = w.getState();
        return { left: T.me().dazedUntil - s.tick, step: T.me().stepTotal };
      });
      // the rule: ticks(0.6) = 36 on top of the step the fighter was in
      expect(trig.left).toBeGreaterThanOrEqual(36);
      expect(trig.left).toBeLessThanOrEqual(36 + trig.step);

      await page.clock.runFor(200);
      const down = await rig(page);
      expect(down?.slip).toBe('pothole');
      expect(down?.clip).not.toMatch(/^Run/);
      expect(['Stumble', 'Dazed']).toContain(down?.clip);

      // the daze runs out in the sim, the pose eases up and ends (0.5 s) with no leftover tilt
      await page.evaluate(() => {
        const T = (window as any).__trap;
        const w = (window as any).__WAHALA__;
        T.until(() => w.getState().tick >= T.me().dazedUntil);
      });
      await page.clock.runFor(900);
      expect((await rig(page))?.slip).toBeNull();
      expect(errors).toEqual([]);
    });
  });
}
