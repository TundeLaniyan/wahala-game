/**
 * Screenshots of the team-combat experiment at real phone gameplay scale (docs/TEAM_COMBAT_EXPERIMENT.md). Only runs when
 * WAHALA_SHOTS=<folder> names where to write them: `WAHALA_SHOTS=docs/screenshots/team-combat npx playwright test
 * e2e/team-experiment-shots.spec.ts --project=mobile`. It asserts nothing about the game; the numbers are tested elsewhere.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { inMatch } from './helpers';

const OUT = process.env.WAHALA_SHOTS;
const LAB = './?debug&q=high&seed=7&noattract&testlab=1';

async function start(page: Page, entry: string, profile = 'A'): Promise<void> {
  await page.goto(LAB);
  await expect(page.getByTestId('testlab-home')).toBeVisible();
  await page.getByTestId(`testlab-entry-${entry}`).tap();
  await page.getByTestId(`experiment-profile-${profile}`).tap();
  await page.getByTestId('testlab-start').tap();
  await inMatch(page);
}

/** Runs the sim `n` ticks, then freezes and draws one frame. */
const settle = (page: Page, n: number) =>
  page.evaluate((k) => {
    const w = (window as any).__WAHALA__;
    w.controller().frozen = true;
    w.stepTicks(k - 1);
    w.advance(1);
  }, n);

/** Puts the local fighter and everybody else near the zone / the middle, to make the marks visible in one frame. */
const gather = (page: Page, around: 'zone' | 'middle') =>
  page.evaluate((where) => {
    const s = (window as any).__WAHALA__.getState();
    // skip the countdown: the shot is of play, not of the "3 2 1" banner
    s.match.phase = 'playing';
    s.match.countdownRemaining = 0;
    s.players.forEach((p: any) => (p.protectedUntil = 0));
    const z = s.junction?.zone;
    const cx = z ? Math.round((z[0] + z[2]) / 2) : Math.round(s.width / 2);
    const cy = z ? Math.round((z[1] + z[3]) / 2) : Math.round(s.height / 2);
    const open = (x: number, y: number) => s.tiles[y * s.width + x] === 0;
    const spots: [number, number][] = [];
    for (let r = 0; r < 9 && spots.length < s.players.length; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++)
          if (Math.max(Math.abs(dx), Math.abs(dy)) === r && open(cx + dx, cy + dy))
            spots.push([cx + dx, cy + dy]);
    // you in the middle, allies close, rivals around them
    const order = [...s.players].sort((a: any, b: any) =>
      a.id === 0
        ? -1
        : b.id === 0
          ? 1
          : (a.team === s.players[0].team ? 0 : 1) - (b.team === s.players[0].team ? 0 : 1),
    );
    order.forEach((p: any, i: number) => {
      const at = spots[i * (where === 'zone' ? 1 : 2)] ?? spots[spots.length - 1]!;
      p.x = p.stepFromX = at[0];
      p.y = p.stepFromY = at[1];
      p.stepRemaining = 0;
    });
  }, around);

test.describe('Team combat screenshots', () => {
  test.skip(!OUT, 'set WAHALA_SHOTS to take screenshots');
  test.beforeEach(async ({ browserName: _b }, info) => {
    test.skip(info.project.name !== 'mobile', 'phone scale only');
  });

  test('Squad Skirmish', async ({ page }) => {
    await start(page, 'teamSquadSkirmish');
    await gather(page, 'middle');
    await settle(page, 20);
    await page.screenshot({ path: `${OUT}/squad-skirmish-mobile.png` });
  });

  test('Hold the Junction: held by your team, then contested', async ({ page }) => {
    await start(page, 'teamHoldJunction');
    await gather(page, 'zone');
    // rivals step out: your team alone in the zone
    await page.evaluate(() => {
      const s = (window as any).__WAHALA__.getState();
      const z = s.junction.zone;
      s.players.forEach((p: any) => {
        if (p.team === s.players[0].team) return;
        p.x = p.stepFromX = z[0] - 4;
        p.y = p.stepFromY = Math.round((z[1] + z[3]) / 2);
        p.stepRemaining = 0;
        p.rootedUntil = s.tick + 100000; // they stay out for the shot
      });
    });
    await settle(page, 130);
    await page.screenshot({ path: `${OUT}/junction-held-mobile.png` });
  });

  test('Hold the Junction: contested', async ({ page }) => {
    await start(page, 'teamHoldJunction');
    await gather(page, 'zone');
    await settle(page, 20);
    await page.screenshot({ path: `${OUT}/junction-contested-mobile.png` });
  });

  test('16 v 16 baseline', async ({ page }) => {
    await start(page, 'teamRumbleBaseline');
    await gather(page, 'middle');
    await settle(page, 20);
    await page.screenshot({ path: `${OUT}/rumble-16v16-mobile.png` });
  });

  test('Test Lab card', async ({ page }) => {
    await page.goto(LAB);
    await page.getByTestId('testlab-entry-teamHoldJunction').tap();
    await page.getByTestId('experiment-profile-B').tap();
    await page.getByTestId('experiment-setup').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/testlab-card-mobile.png` });
  });

  test('Pause menu: recovery A / B / C switch', async ({ page }) => {
    await start(page, 'teamSquadSkirmish');
    await page.getByTestId('pause-button').tap();
    await expect(page.getByTestId('pause-overlay')).toBeVisible();
    await page.getByTestId('experiment-profile-C').tap();
    await page.screenshot({ path: `${OUT}/pause-recovery-switch-mobile.png` });
  });
});
