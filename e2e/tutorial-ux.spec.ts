/**
 * Tutorial UX audit (docs/WAHALA_COMPLETE_MENU_UX_AUDIT.md): what a first-time player actually meets.
 *  - the lesson column's Exit / Restart / Pause / Skip / Lessons buttons stay ON SCREEN and tap-sized on every phone
 *    landscape size (measured before the fix: Skip was below the fold at 844 x 390; Restart / Skip / Exit were out of
 *    reach at 740 x 360 and 667 x 375, and the buttons were 25-32 px high);
 *  - the third beginner lesson teaches City Rumble's ROUND blast (the Home screen's QUICK START is a City Rumble) and is
 *    completed with the real controls; finishing it offers PLAY A MATCH, which starts the Quick Start;
 *  - every lesson says which rules it teaches, and the feature is named "Learn to Play" everywhere.
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { getState, holdKey, inMatch, open, stepTicks, thumb } from './helpers';

async function openFirstLesson(page: Page): Promise<void> {
  await page.getByTestId('home-academy').click({ timeout: 120_000 });
  await expect(page.getByTestId('menu-academy')).toBeVisible();
  await page.getByTestId('academy-continue').click();
  await expect(page.getByTestId('how-to-play')).toBeVisible();
}

async function practiceFromList(page: Page, lessonId: string): Promise<void> {
  await page.getByTestId('htp-lessons').click();
  await page.getByTestId(`htp-practise-${lessonId}`).click();
  await expect(page.getByTestId('how-to-play')).toHaveAttribute('data-lesson', lessonId);
  await expect(page.getByTestId('how-to-play')).toHaveAttribute('data-mode', 'practice');
}

/** Every listed control is fully inside the viewport and at least 44 px tall (a thumb target). */
async function expectReachable(
  page: Page,
  ids: string[],
  vp: { width: number; height: number },
): Promise<void> {
  for (const id of ids) {
    const box = await page.getByTestId(id).boundingBox();
    expect(box, `${id} exists`).not.toBeNull();
    expect(box!.y, `${id} top is on screen`).toBeGreaterThanOrEqual(-0.5);
    expect(box!.y + box!.height, `${id} bottom is on screen`).toBeLessThanOrEqual(vp.height + 0.5);
    expect(box!.x + box!.width, `${id} right edge is on screen`).toBeLessThanOrEqual(vp.width + 0.5);
    expect(box!.height, `${id} is tap-sized`).toBeGreaterThanOrEqual(43.5);
  }
}

test.describe('Learn to Play: first-time player experience', () => {
  test.setTimeout(420_000);

  for (const vp of [
    { width: 844, height: 390 },
    { width: 750, height: 336 },
    { width: 740, height: 360 },
    { width: 667, height: 375 },
  ]) {
    test(`phone ${vp.width}x${vp.height}: Exit, Lessons, Restart, Pause and Skip are always on screen and tap-sized`, async ({
      page,
    }, info) => {
      test.skip(!info.project.use.isMobile, 'mobile project only');
      await page.setViewportSize(vp);
      await open(page, '&noattract');
      await openFirstLesson(page);
      // the demonstration: Again / Pause / Skip demo, Lessons, Exit, and the lesson-skip row
      await expectReachable(
        page,
        ['htp-lessons', 'htp-exit', 'htp-replay', 'htp-try', 'htp-skip', 'htp-prev'],
        vp,
      );
      await page.screenshot({ path: `e2e-shots/mobile-${vp.width}x${vp.height}-lesson-demo.png` });
      await page.getByTestId('htp-try').click();
      await expect(page.getByTestId('how-to-play')).toHaveAttribute('data-mode', 'practice');
      // the practice: Restart / Pause, Skip, Lessons, Exit
      await expectReachable(
        page,
        ['htp-lessons', 'htp-exit', 'htp-restart', 'htp-pause', 'htp-skip', 'htp-prev'],
        vp,
      );
      await page.screenshot({ path: `e2e-shots/mobile-${vp.width}x${vp.height}-lesson-practice.png` });
      // the scrolling middle never hides the buttons: the footer sits below it
      const foot = (await page.getByTestId('htp-foot').boundingBox())!;
      const scroll = (await page.getByTestId('htp-scroll').boundingBox())!;
      expect(scroll.y + scroll.height).toBeLessThanOrEqual(foot.y + 0.5);
    });
  }

  test('lesson 3 teaches City Rumble round blasts with the real controls; finishing it offers PLAY A MATCH', async ({
    page,
  }, info) => {
    const mobile = !!info.project.use.isMobile;
    await open(page, '&noattract');
    await page.getByTestId('home-academy').click({ timeout: 120_000 });
    await expect(page.getByTestId('menu-academy')).toBeVisible();
    // the first-match path is the first three lessons of Beginner, and each lesson names its rules
    await expect(page.getByTestId('academy-lesson-rumble-blast')).toContainText('City Rumble');
    await expect(page.getByTestId('academy-lesson-escape')).toContainText('Junction Blast');
    await expect(page.getByTestId('academy-lesson-move')).toContainText('All modes');
    await page.getByTestId('academy-lesson-rumble-blast').click();
    await expect(page.getByTestId('how-to-play')).toBeVisible({ timeout: 120_000 });
    await expect(page.getByTestId('how-to-play').getByTestId('rules-badge')).toHaveAttribute(
      'data-rules',
      'rumble',
    );
    await practiceFromList(page, 'rumble-blast');
    await inMatch(page);
    await stepTicks(page, 2);

    const walk = async (key: string, dir: 'up' | 'down' | 'left' | 'right', tiles: number) => {
      for (let i = 0; i < tiles; i++) {
        if (mobile) await thumb(page, dir, 4, { settle: 12 });
        else {
          await holdKey(page, key, 4);
          await stepTicks(page, 12);
        }
      }
    };
    const placeGenerator = async () => {
      if (mobile) {
        // a real tap is down then up: leaving the button held would swallow the next press
        await page.getByTestId('btn-place').dispatchEvent('pointerdown');
        await stepTicks(page, 1);
        await page.getByTestId('btn-place').dispatchEvent('pointerup');
      } else await page.keyboard.press('Space');
      await stepTicks(page, 3);
    };

    // task 1: stand on the marker next to the diagonal TARGET, place, run clear: the round blast catches it
    await walk('ArrowUp', 'up', 2);
    await walk('ArrowRight', 'right', 3);
    expect((await getState(page)).players[0]).toMatchObject({ x: 3, y: 8 });
    await placeGenerator();
    await walk('ArrowLeft', 'left', 3);
    await stepTicks(page, 240);
    await expect(page.getByTestId('htp-task-0')).toHaveAttribute('data-done', 'true');
    // task 2: on your own, place one and leave the circle
    await placeGenerator();
    await walk('ArrowUp', 'up', 5);
    await stepTicks(page, 260);
    await expect(page.getByTestId('htp-complete')).toBeVisible();
    await expect(page.getByTestId('htp-complete')).toContainText('enough for a first match');
    await expect(page.getByTestId('rules-badge').first()).toBeVisible();
    await page.screenshot({ path: `e2e-shots/${info.project.name}-rumble-blast-complete.png` });

    // the off-ramp: a Quick Start, the same offline City Rumble as Home's QUICK START
    const play = page.getByTestId('htp-play-match');
    await expect(play).toBeVisible();
    expect((await play.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await play.click();
    await expect(page.getByTestId('how-to-play')).toHaveCount(0);
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            (window as unknown as { __WAHALA__: { quickPlan(): unknown } }).__WAHALA__.quickPlan(),
          ),
        {
          timeout: 60_000,
        },
      )
      .not.toBeNull();
  });

  test('the feature is called Learn to Play, not Training Academy, on the first-visit card and in the lesson list', async ({
    page,
  }) => {
    await open(page, '&onboarding&noattract');
    const card = page.getByTestId('first-visit');
    await expect(card).toContainText('Learn to Play');
    await expect(card).not.toContainText('Training Academy');
    await page.getByTestId('first-visit-tutorial').click();
    await expect(page.getByTestId('how-to-play')).toBeVisible({ timeout: 120_000 });
    await page.getByTestId('htp-lessons').click();
    await expect(page.getByTestId('htp-list')).toContainText('Learn to Play');
    await expect(page.getByTestId('htp-list')).not.toContainText('Training Academy');
    // each row carries its rules badge
    await expect(page.getByTestId('htp-lesson-escape').getByTestId('rules-badge')).toHaveAttribute(
      'data-rules',
      'junction',
    );
    await expect(page.getByTestId('htp-lesson-trap-agbero').getByTestId('rules-badge')).toHaveAttribute(
      'data-rules',
      'pilot',
    );
  });
});
