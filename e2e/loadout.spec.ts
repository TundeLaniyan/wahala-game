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

  test('all four loadouts keep their name, fighter and generator after a reload, and copy / reset work', async ({
    page,
  }, info) => {
    const tap = info.project.name === 'mobile';
    await open(page, '&arsenal&nobots&noattract');
    await toFighter(page);
    const plan = [
      { name: 'Corner Boy', fighter: 'char-lekkiBoy', gen: 'gen-quickFuse' },
      { name: 'Shover', fighter: 'char-campusQueen', gen: 'gen-wideArea' },
      { name: 'Hooper', fighter: 'char-streetBaller', gen: 'gen-standard' },
      { name: 'Wide Boy', fighter: 'char-lekkiBoy', gen: 'gen-wideArea' },
    ];
    for (const [i, p] of plan.entries()) {
      await tapOrClick(page, `loadout-slot-${i}`, tap);
      await page.getByTestId('loadout-name').fill(p.name);
      await tapOrClick(page, p.fighter, tap);
      await tapOrClick(page, p.gen, tap);
      await tapOrClick(page, 'loadout-save', tap);
      await expect(page.getByTestId('loadout-save')).toHaveText(/Saved/);
    }
    // slot 4 is open: its "Copy to slot 1" chip copies it over slot 1 (which opens); Reset puts slot 1 back to its default
    await tapOrClick(page, 'loadout-duplicate', tap);
    await expect(page.getByTestId('loadout-name')).toHaveValue(/Wide Boy/);
    await expect(page.getByTestId('gen-wideArea')).toHaveAttribute('aria-checked', 'true');
    await tapOrClick(page, 'loadout-reset', tap);
    await expect(page.getByTestId('loadout-name')).toHaveValue('Loadout 1');
    await expect(page.getByTestId('gen-standard')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('loadout-save')).toHaveText(/Saved/); // a reset is saved at once

    await page.reload();
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await toFighter(page);
    const expected = [
      { name: 'Loadout 1', fighter: null, gen: 'gen-standard' },
      { name: 'Shover', fighter: 'Campus Queen', gen: 'gen-wideArea' },
      { name: 'Hooper', fighter: 'Street Baller', gen: 'gen-standard' },
      { name: 'Wide Boy', fighter: 'Lekki Boy', gen: 'gen-wideArea' },
    ];
    for (const [i, e] of expected.entries()) {
      await tapOrClick(page, `loadout-slot-${i}`, tap);
      await expect(page.getByTestId('loadout-name')).toHaveValue(e.name);
      if (e.fighter) await expect(page.getByTestId('fighter-name')).toHaveText(e.fighter);
      await expect(page.getByTestId(e.gen)).toHaveAttribute('aria-checked', 'true');
    }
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

test.describe('outfit looks', () => {
  type Looks = {
    __WAHALA__: {
      store: { setState(s: { looks: { signedIn: boolean; owned: string[]; note: null } }): void };
      renderer(): { debugRig(id: number): { skin: string | null } | null };
    };
  };
  const worn = (page: Page) =>
    page.evaluate(() => (window as never as Looks).__WAHALA__.renderer().debugRig(0)?.skin ?? null);

  test('offline a look can be previewed with its requirement, never equipped or worn', async ({
    page,
  }, info) => {
    const tap = info.project.name === 'mobile';
    await open(page, '&nobots&noattract');
    await toFighter(page);
    await expect(page.getByTestId('look-status')).toHaveAttribute('data-state', 'equipped');
    await tapOrClick(page, 'look-skin_baller_night_court', tap);
    await expect(page.getByTestId('look-preview')).toHaveAttribute('data-look', 'skin_baller_night_court');
    await expect(page.getByTestId('look-status')).toContainText('Locked: Career level 2, online');
    await expect(page.getByTestId('look-equip')).toHaveCount(0);
    // a hand-edited save does not wear it either
    await page.evaluate(() => {
      const slots = [0, 1, 2, 3].map(() => ({
        name: 'Edited',
        fighter: 'streetBaller',
        look: 'skin_baller_night_court',
      }));
      localStorage.setItem('wahala.loadouts.v1', JSON.stringify({ version: 1, active: 0, slots }));
    });
    await page.reload();
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await toFighter(page);
    await expect(page.getByTestId('look-default')).toHaveAttribute('data-state', 'equipped');
    await launch(page);
    await inMatch(page);
    await stepTicks(page, 30);
    expect(await worn(page)).toBeNull();
  });

  test('an owned look is previewed, equipped, kept and worn in the match', async ({ page }, info) => {
    const tap = info.project.name === 'mobile';
    await open(page, '&nobots&noattract');
    await toFighter(page);
    // what the account would answer (the offline build has no account; only this page's memory is set)
    await page.evaluate(() =>
      (window as never as Looks).__WAHALA__.store.setState({
        looks: { signedIn: true, owned: ['skin_baller_night_court'], note: null },
      }),
    );
    await tapOrClick(page, 'look-skin_baller_night_court', tap);
    await expect(page.getByTestId('look-status')).toHaveAttribute('data-state', 'owned');
    await tapOrClick(page, 'look-equip', tap);
    await expect(page.getByTestId('look-status')).toHaveAttribute('data-state', 'equipped');
    await launch(page);
    await inMatch(page);
    await stepTicks(page, 30);
    expect(await worn(page)).toBe('skin_baller_night_court');
  });
});

// the landscape phones in common use: iPhone SE, iPhone mini, iPhone 12-15, iPhone Pro, iPhone Pro Max, Pixel, Galaxy
const PHONES = [
  { width: 667, height: 375 },
  { width: 740, height: 360 },
  { width: 800, height: 360 },
  { width: 812, height: 375 },
  { width: 844, height: 390 },
  { width: 851, height: 393 },
  { width: 852, height: 393 },
  { width: 915, height: 412 },
  { width: 932, height: 430 },
];

test.describe('fits a phone in landscape', () => {
  for (const vp of PHONES) {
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
        'look-default',
        'menu-continue',
      ])
        await expect(page.getByTestId(t), t).toBeInViewport({ ratio: 1 });
      const scroll = await page.evaluate(() => {
        const b = document.querySelector<HTMLElement>('.mn-screen-fighter .mn-body')!;
        return b.scrollHeight - b.clientHeight;
      });
      expect(scroll).toBeLessThanOrEqual(1);
      // the line about a previewed look floats over the screen: it must be wholly on it
      await page.getByTestId('look-skin_baller_night_court').tap();
      await expect(page.getByTestId('look-status')).toBeInViewport({ ratio: 1 });
    });

    test(`generator test view (?arsenal): every control reachable at ${vp.width}x${vp.height}`, async ({
      page,
    }, info) => {
      test.skip(info.project.name !== 'mobile', 'touch viewport');
      await open(page, '&arsenal&nobots&noattract');
      await page.setViewportSize(vp);
      await toFighter(page);
      // the three generator buttons, Save and Continue are on screen at once; the plain-language notes may scroll inside their panel
      for (const t of [
        'loadout-slots',
        'loadout-name',
        'loadout-save',
        'gen-standard',
        'gen-quickFuse',
        'gen-wideArea',
        'menu-continue',
      ])
        await expect(page.getByTestId(t), t).toBeInViewport({ ratio: 1 });
      const page_scrolls = await page.evaluate(() => document.scrollingElement!.scrollHeight - innerHeight);
      expect(page_scrolls).toBeLessThanOrEqual(0);
      // the notes can be reached by scrolling the panel (or already show)
      await page.getByTestId('loadout-generator-notes').scrollIntoViewIfNeeded();
      await expect(page.getByTestId('loadout-generator-notes')).toBeInViewport();
    });
  }
});
