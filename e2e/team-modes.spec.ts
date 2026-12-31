/**
 * Squad Skirmish and Hold the Junction as ordinary City Rumble modes (decisions RC2-RC3), started from the normal menu
 * on a landscape phone: the fixed rosters, the HUD (four squads / zone status), the ally and rival shapes, the results
 * and the rematch, and Match Setup fitting the three short phone sizes with START always in view.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { inMatch, open, settled, stepTicks } from './helpers';

const SHOTS = process.env.WAHALA_SHOT_DIR || 'e2e-shots';

const sim = (page: Page, read: string): Promise<any> =>
  page.evaluate(`(() => { const s = window.__WAHALA__.getState(); return ${read}; })()`);

async function toModeSetup(page: Page, mode: string): Promise<void> {
  await open(page, '&noattract');
  await page.getByTestId('home-play').tap();
  await page.getByTestId('home-rumble').tap();
  await page.getByTestId(`mode-${mode}`).tap();
}

async function startFromSetup(page: Page): Promise<void> {
  await page.getByTestId('setup-start').tap();
  await inMatch(page);
  await stepTicks(page, 240); // past the countdown
}

/** Ally and rival marks over the heads (decision TC6): two shapes, told apart here by their sizes. */
const marks = (page: Page) =>
  page.evaluate(() => {
    const out = { ally: 0, rival: 0 };
    (window as any).__WAHALA__.renderer().scene.traverse((o: any) => {
      if (!o.isSprite || o.renderOrder !== 34) return;
      if (o.scale.x === 0.4) out.ally++;
      else out.rival++;
    });
    return out;
  });

test.describe('Team modes from the normal menu', () => {
  test.beforeEach(async ({ browserName: _b }, info) => {
    test.skip(info.project.name !== 'mobile', 'one phone-sized project is enough');
    test.setTimeout(6 * 60_000);
  });

  test('Squad Skirmish: 16 fighters, four squad cards, marks by shape, results and rematch', async ({
    page,
  }) => {
    await toModeSetup(page, 'squad');
    await expect(page.getByTestId('format-fighters')).toContainText('4 squads of 4 · 16 fighters');
    await expect(page.getByTestId('format-minutes')).toHaveText('3 min');
    await expect(page.getByTestId('rumble-16')).toHaveCount(0);
    await expect(page.getByTestId('ff-on')).toHaveCount(0);
    await startFromSetup(page);
    expect(await sim(page, '[s.settings.teamFormat, s.settings.combatProfile, s.players.length]')).toEqual([
      'squad',
      'lockout20',
      16,
    ]);
    await expect(page.getByTestId('team-scores')).toHaveAttribute('data-teams', '4');
    await expect(page.getByTestId('team-scores')).toContainText('YOUR SQUAD');
    expect(await marks(page)).toEqual({ ally: 3, rival: 12 });
    await page.screenshot({ path: `${SHOTS}/team-modes-squad-hud.png` });

    // run the clock out with one squad ahead
    await page.evaluate(() => {
      const s = (window as any).__WAHALA__.getState();
      s.players.find((p: any) => p.team === 2).stats.kills += 90;
      s.match.playTicks = s.config.match.durationTicks - 2;
    });
    await stepTicks(page, 10);
    await expect(page.getByTestId('results')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('result-title')).toHaveText('GOLD SQUAD WINS');
    await expect(page.getByTestId('result-detail')).toContainText('next best squad');
    await page.screenshot({ path: `${SHOTS}/team-modes-squad-results.png` });
    await page.getByTestId('rematch').tap();
    await inMatch(page);
    expect(await sim(page, '[s.settings.teamFormat, s.players.length]')).toEqual(['squad', 16]);
  });

  test('Hold the Junction: 8 fighters, the zone and its status, points on the results', async ({ page }) => {
    await toModeSetup(page, 'junction');
    await expect(page.getByTestId('mode-goal')).toContainText('First to 60 points');
    await expect(page.getByTestId('format-fighters')).toContainText('4 v 4 · 8 fighters');
    await startFromSetup(page);
    expect(await sim(page, '[s.settings.teamFormat, s.players.length, s.junction.zone.length]')).toEqual([
      'junction',
      8,
      4,
    ]);
    await expect(page.getByTestId('zone-status')).toBeVisible();
    await expect(page.getByTestId('team-scores')).toContainText('/60');
    expect(await marks(page)).toEqual({ ally: 3, rival: 4 });
    await page.screenshot({ path: `${SHOTS}/team-modes-junction-hud.png` });

    await page.evaluate(() => {
      const s = (window as any).__WAHALA__.getState();
      s.junction.points[0] = 60;
    });
    await stepTicks(page, 10);
    await expect(page.getByTestId('results')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('result-title')).toHaveText('GREEN WINS!');
    await expect(page.getByTestId('result-detail')).toContainText('on zone points');
    await expect(page.getByTestId('rumble-results').getByTestId('zone-status')).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/team-modes-junction-results.png` });
  });

  test('Match Setup fits the short phones: START in view, no page scroll, 44 px modes', async ({ page }) => {
    await toModeSetup(page, 'junction');
    for (const [width, height] of [
      [844, 390],
      [740, 360],
      [667, 375],
    ] as const) {
      await page.setViewportSize({ width, height });
      await settled(page);
      const at = `${width}x${height}`;
      const start = (await page.getByTestId('setup-start').boundingBox())!;
      expect(start.y + start.height, `START in view at ${at}`).toBeLessThanOrEqual(height + 0.5);
      expect(start.x + start.width, `START in view at ${at}`).toBeLessThanOrEqual(width + 0.5);
      expect(start.height, `START height at ${at}`).toBeGreaterThanOrEqual(44);
      for (const mode of ['deathmatch', 'squad', 'junction', 'survival', 'team']) {
        const b = (await page.getByTestId(`mode-${mode}`).boundingBox())!;
        expect(b.height, `${mode} height at ${at}`).toBeGreaterThanOrEqual(44);
        expect(b.x + b.width, `${mode} width at ${at}`).toBeLessThanOrEqual(width + 0.5);
      }
      const over = await page.evaluate(() => [
        document.documentElement.scrollHeight - window.innerHeight,
        document.documentElement.scrollWidth - window.innerWidth,
      ]);
      expect(Math.max(...over), `no page scroll at ${at}`).toBeLessThanOrEqual(1);
      await page.screenshot({ path: `${SHOTS}/team-modes-setup-${at}.png` });
    }
  });
});
