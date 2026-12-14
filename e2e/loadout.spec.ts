/**
 * Fighter & Loadout (docs/CAREER_ARSENAL_STAGE_A.md): four named, saved slots; the last-used slot returns after a reload; the
 * fighter a slot holds is the fighter the next match plays; the experimental generator exists only behind `?arsenal` and only
 * in a local match; the screen fits a phone in landscape without scrolling.
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { inMatch, launch, open, settled, stepTicks, toClassicSetup } from './helpers';

type Debug = {
  __WAHALA__: {
    getState(): { players: { characterId: string; isBot: boolean; arsenal?: string }[] };
    store: { getState(): { settings: { character: string }; loadouts: { book: { active: number } } } };
  };
};

async function toFighter(page: Page): Promise<void> {
  await toClassicSetup(page);
  await page.getByTestId('menu-continue').click();
  await expect(page.getByTestId('menu-fighter')).toBeVisible();
  await settled(page);
}

const tapOrClick = (page: Page, id: string, tap: boolean) =>
  tap ? page.getByTestId(id).tap() : page.getByTestId(id).click();

test.describe('four loadout slots', () => {
  test('rename, edit, save, switch, and the last-used slot comes back after a reload', async ({
    page,
  }, info) => {
    const tap = info.project.name === 'mobile';
    await open(page, '&nobots&noattract');
    await toFighter(page);
    await expect(page.getByTestId('loadout-slots').locator('button')).toHaveCount(4);

    // slot 1: rename and change the fighter, then Save
    await page.getByTestId('loadout-name').fill('Corner Boy');
    await tapOrClick(page, 'char-lekkiBoy', tap);
    await expect(page.getByTestId('loadout-save')).toHaveText('Save');
    await tapOrClick(page, 'loadout-save', tap);
    await expect(page.getByTestId('loadout-save')).toHaveText(/Saved/);

    // slot 3: another fighter; unsaved edits of slot 3 are kept when switching away
    await tapOrClick(page, 'loadout-slot-2', tap);
    await tapOrClick(page, 'char-campusQueen', tap);
    await page.getByTestId('loadout-name').fill('Shover');
    await tapOrClick(page, 'loadout-slot-0', tap);
    await expect(page.getByTestId('loadout-slot-2')).toContainText('Shover');
    await expect(page.getByTestId('loadout-slot-0')).toContainText('Corner Boy');
    await expect(page.getByTestId('fighter-name')).toHaveText('Lekki Boy');

    // end on slot 3 and reload: slot 3 is restored and its fighter is the real fighter setting
    await tapOrClick(page, 'loadout-slot-2', tap);
    await page.reload();
    await expect(page.getByTestId('title-screen')).toBeVisible();
    const restored = await page.evaluate(() => {
      const s = (window as never as Debug).__WAHALA__.store.getState();
      return { active: s.loadouts.book.active, character: s.settings.character };
    });
    expect(restored).toEqual({ active: 2, character: 'campusQueen' });
    await toFighter(page);
    await expect(page.getByTestId('loadout-name')).toHaveValue('Shover');
    await expect(page.getByTestId('fighter-name')).toHaveText('Campus Queen');
  });

  test('the fighter of the slot in use plays the match', async ({ page }, info) => {
    const tap = info.project.name === 'mobile';
    await open(page, '&noattract');
    await toFighter(page);
    await tapOrClick(page, 'loadout-slot-1', tap);
    await tapOrClick(page, 'char-lekkiBoy', tap);
    await launch(page);
    await inMatch(page);
    await stepTicks(page, 30);
    const human = await page.evaluate(() =>
      (window as never as Debug).__WAHALA__.getState().players.find((p) => !p.isBot),
    );
    expect(human?.characterId).toBe('lekkiBoy');
    expect(human?.arsenal).toBeUndefined(); // the public game plays the standard generator
  });
});

test.describe('experimental generator is local-only and opt-in', () => {
  test('hidden in the normal game: only the standard generator is offered, and a stored choice is not played', async ({
    page,
  }) => {
    await open(page, '&noattract');
    await page.evaluate(() => {
      const book = {
        version: 1,
        active: 0,
        slots: [0, 1, 2, 3].map((i) => ({
          slot: i,
          name: `L${i}`,
          fighter: 'streetBaller',
          generator: 'wideArea',
          secondary: 'fighterMelee',
          look: 'default',
        })),
      };
      localStorage.setItem('wahala.loadouts.v1', JSON.stringify(book));
    });
    await page.reload();
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await toFighter(page);
    await expect(page.getByTestId('gen-quickFuse')).toHaveCount(0);
    await expect(page.getByTestId('loadout-generator-standard-only')).toBeAttached(); // text is dropped on a very short phone screen
    await launch(page);
    await inMatch(page);
    await stepTicks(page, 30);
    const arsenal = await page.evaluate(() =>
      (window as never as Debug).__WAHALA__.getState().players.map((p) => p.arsenal ?? null),
    );
    expect(arsenal.every((a) => a === null)).toBe(true);
  });

  test('with ?arsenal: pick Quick-Fuse in a slot, play it, switch from the pause menu', async ({
    page,
  }, info) => {
    const tap = info.project.name === 'mobile';
    await open(page, '&arsenal&noattract');
    await toFighter(page);
    await tapOrClick(page, 'gen-quickFuse', tap);
    await expect(page.getByTestId('loadout-generator-summary')).toContainText('Fuse 1.8 s');
    await expect(page.getByTestId('loadout-generator-notes')).toContainText('1 tile less');
    await launch(page);
    await inMatch(page);
    await stepTicks(page, 30);
    const mine = () =>
      page.evaluate(
        () => (window as never as Debug).__WAHALA__.getState().players.find((p) => !p.isBot)?.arsenal ?? null,
      );
    expect(await mine()).toBe('quickFuse');
    await expect(page.getByTestId('arsenal-chip')).toHaveCount(0); // classic HUD: the pause menu shows it
    await page.getByTestId('pause-button').dispatchEvent('click');
    await expect(page.getByTestId('pause-overlay')).toBeVisible();
    await expect(page.getByTestId('arsenal-lab')).toBeVisible();
    await page.getByTestId('arsenal-wideArea').dispatchEvent('click');
    expect(await mine()).toBe('wideArea');
    await page.getByTestId('arsenal-standard').dispatchEvent('click');
    expect(await mine()).toBeNull();
  });
});

test.describe('fits a phone in landscape', () => {
  for (const vp of [
    { width: 844, height: 390 },
    { width: 667, height: 375 },
    { width: 915, height: 412 },
  ]) {
    test(`no scrolling at ${vp.width}x${vp.height}`, async ({ page }, info) => {
      test.skip(info.project.name !== 'mobile', 'touch viewport');
      await open(page, '&nobots&noattract');
      await page.setViewportSize(vp);
      await toFighter(page);
      for (const t of [
        'loadout-slots',
        'loadout-name',
        'loadout-save',
        'loadout-generator',
        'fighter-skill',
        'menu-continue',
      ])
        await expect(page.getByTestId(t), t).toBeInViewport({ ratio: 1 });
      const scroll = await page.evaluate(() => {
        const b = document.querySelector<HTMLElement>('.mn-screen-fighter .mn-body')!;
        return b.scrollHeight - b.clientHeight;
      });
      expect(scroll).toBeLessThanOrEqual(1);
    });
  }
});
