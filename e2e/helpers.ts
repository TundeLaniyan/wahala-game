import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export interface TestState {
  tick: number;
  phase: string;
  playTicks: number;
  players: {
    x: number;
    y: number;
    alive: boolean;
    mounted: boolean;
    hasVoucher: boolean;
    entryUntil: number | null;
    characterId: string;
    dazedUntil: number;
  }[];
  generators: { id: number; ownerId: number; x: number; y: number; mode: string; timer: number }[];
  vehicles: { id: number; kind: string; phase: string; damage: number; index: number }[];
  flames: number;
  pickups: number;
  result: unknown;
}

/**
 * What the page said while the test ran (console errors and warnings, uncaught errors, failed requests) and what the test did (the
 * Start tap with the screen it hit). Printed when a match start fails (`inMatch`): the open audio E2E failure (second match never
 * shows its HUD, docs/CI.md) has so far been seen without any of this.
 */
const pageLog = new WeakMap<Page, string[]>();
const note = (page: Page, line: string): void => {
  const l = pageLog.get(page) ?? [];
  l.push(`${new Date().toISOString().slice(11, 23)} ${line}`.slice(0, 300));
  if (l.length > 60) l.shift();
  pageLog.set(page, l);
};

export async function open(page: Page, query = ''): Promise<void> {
  if (!pageLog.has(page)) {
    pageLog.set(page, []);
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') note(page, `console.${m.type()}: ${m.text()}`);
    });
    page.on('pageerror', (e) => note(page, `pageerror: ${e.message}`));
    page.on('requestfailed', (r) =>
      note(page, `requestfailed: ${r.url().slice(-80)} ${r.failure()?.errorText ?? ''}`),
    );
  }
  await page.goto(`./?debug&q=low&seed=7${query}`);
  await expect(page.getByTestId('title-screen')).toBeVisible();
}

/**
 * The menu journey: Home -> Play (Choose How to Play) -> Junction Blast or City Rumble -> Match Setup (battle style,
 * arena, opponents, rules; City Rumble has its three rulesets there) -> fighter -> review -> play. These helpers walk
 * the real journey; nothing is set behind the menu's back.
 */
/** Choose How to Play, from Home or from Match Setup (Back goes there). */
async function openPlay(page: Page): Promise<void> {
  if ((await page.getByTestId('menu-play').count()) > 0) return;
  if ((await page.getByTestId('menu-home').count()) === 0) await page.getByTestId('menu-back').click();
  if ((await page.getByTestId('menu-play').count()) === 0) await page.getByTestId('home-play').click();
}

export async function toClassicSetup(page: Page): Promise<void> {
  if ((await page.getByTestId('classic-setup').count()) > 0) return;
  await openPlay(page);
  await page.getByTestId('home-classic').click();
  await expect(page.getByTestId('classic-setup')).toBeVisible();
}

export async function toRumbleSetup(
  page: Page,
  mode: 'survival' | 'deathmatch' | 'team' = 'survival',
): Promise<void> {
  if ((await page.getByTestId('rumble-setup').count()) > 0) return;
  await openPlay(page);
  await page.getByTestId('home-rumble').click();
  await page.getByTestId(`mode-${mode}`).click();
  await expect(page.getByTestId('rumble-setup')).toBeVisible();
}

/** Classic Battle: picks arena `id` from "Select Arena" on the setup screen. */
export async function chooseArena(page: Page, id: string): Promise<void> {
  await toClassicSetup(page);
  const card = page.getByTestId(`arena-${id}`);
  await card.scrollIntoViewIfNeeded();
  await card.click();
  await expect(card).toHaveAttribute('aria-pressed', 'true');
}

/** City Rumble: picks stage `id` from "Select Arena" on the setup screen. */
export async function chooseStage(page: Page, id: string): Promise<void> {
  const card = page.getByTestId(`rumble-stage-${id}`);
  await card.scrollIntoViewIfNeeded();
  await card.click();
  await expect(card).toHaveAttribute('aria-pressed', 'true');
}

/** Sets a bot difficulty slider (level index 0..6) the way a player would: by value. */
export async function setDifficulty(page: Page, index: number, testId = 'diff-slider'): Promise<void> {
  await page.getByTestId(testId).fill(String(index));
}

/**
 * A returning player's start: Home -> Play -> the game they last set up (Junction Blast or City Rumble) -> START MATCH
 * on Match Setup, which keeps every saved choice. `tap` uses touch taps (phone specs).
 */
export async function playSavedSetup(page: Page, tap = false): Promise<void> {
  await toSavedSetup(page, tap);
  await (tap ? page.getByTestId('setup-start').tap() : page.getByTestId('setup-start').click());
}

/** Home -> Play -> the saved game's card: Match Setup with every saved choice kept. */
export async function toSavedSetup(page: Page, tap = false): Promise<void> {
  const press = (id: string) => (tap ? page.getByTestId(id).tap() : page.getByTestId(id).click());
  const play = await page.evaluate(() => {
    const w = window as unknown as {
      __WAHALA__?: { store: { getState(): { settings: { play: string } } } };
    };
    return w.__WAHALA__?.store.getState().settings.play ?? 'rumble';
  });
  await press('home-play');
  await press(play === 'classic' ? 'home-classic' : 'home-rumble');
}

/** In a match: the pause menu's EXIT MATCH, confirmed ("Leave this match?" -> EXIT MATCH). */
export async function exitMatch(page: Page): Promise<void> {
  if ((await page.getByTestId('pause-overlay').count()) === 0) await page.keyboard.press('Escape');
  await page.getByTestId('quit').click();
  await expect(page.getByTestId('exit-confirm')).toBeVisible();
  await page.getByTestId('exit-confirm-leave').click();
}

/**
 * Starts the match from wherever the menu is: Home replays the saved setup; a setup / fighter
 * screen continues to Ready (picking `character` on the way) and presses Start.
 */
export async function launch(page: Page, character?: string): Promise<void> {
  if (!character && (await page.getByTestId('menu-home').count()) > 0) {
    await playSavedSetup(page);
    return;
  }
  if ((await page.getByTestId('menu-home').count()) > 0) await toSavedSetup(page);
  if ((await page.getByTestId('menu-setup').count()) > 0) await page.getByTestId('menu-continue').click();
  if (character) {
    if ((await page.getByTestId('menu-ready').count()) > 0) await page.getByTestId('edit-fighter').click();
    await page.getByTestId(`char-${character}`).click();
  }
  if ((await page.getByTestId('menu-fighter').count()) > 0) await page.getByTestId('menu-continue').click();
  await page.getByTestId('start-button').click();
  note(page, 'Start tapped');
}

/**
 * A match start has finished: the HUD is up and the loading screen is gone (docs/MATCH_LOADING.md). The model wait and
 * the scene build run after the tap now (they used to run inside the click), so the waits cover a whole start: at most
 * 20 s of model loading, the build, then the first frames. Those are capped at 12 s, but the cap can only act between
 * frames, and on a CI runner's software renderer a first frame that compiles an arena's shaders can take tens of
 * seconds (they block the page either way, so the long allowance costs nothing when frames are quick). A failure prints
 * the loader's phase, the frames drawn and the screen.
 */
export async function inMatch(page: Page): Promise<void> {
  try {
    await expect(page.getByTestId('hud')).toBeVisible({ timeout: 120_000 });
  } catch (error) {
    // The intermittent CI failure of e2e/audio.spec.ts (second match never shows its HUD) printed nothing about the page: say
    // where the app was (screen, menu stack, loader, pending errors) so the next occurrence can be told apart.
    const where = await page
      .evaluate(() => {
        const w = window as unknown as {
          __WAHALA__?: {
            matchLoad(): unknown;
            store: { getState(): { screen: string; menu: { stack: string[] }; settings: { play: string } } };
          };
        };
        const st = w.__WAHALA__?.store.getState();
        return JSON.stringify({
          screen: st?.screen,
          menu: st?.menu.stack,
          play: st?.settings.play,
          load: w.__WAHALA__?.matchLoad(),
          overlays: [...document.querySelectorAll('[data-testid]')]
            .map((e) => e.getAttribute('data-testid'))
            .filter((t) => /^(menu-|match-loading|hud|pause|exit|title)/.test(t ?? ''))
            .slice(0, 12),
        });
      })
      .catch(() => 'unavailable');
    // is the page alive? requestAnimationFrame callbacks in two seconds (a frozen main thread gives 0 or 1), and the tab's visibility
    const alive = await page
      .evaluate(
        () =>
          new Promise<string>((resolve) => {
            let frames = 0;
            const stop = performance.now() + 2000;
            const tick = (): void => {
              frames++;
              if (performance.now() < stop) requestAnimationFrame(tick);
              else resolve(`${frames} animation frames in 2 s, tab ${document.visibilityState}`);
            };
            requestAnimationFrame(tick);
            setTimeout(
              () =>
                resolve(
                  `${frames} animation frames, then no answer for 6 s, tab ${document.visibilityState}`,
                ),
              6000,
            );
          }),
      )
      .catch(() => 'the page did not answer');
    // which work blocked the page: Chromium keeps its long frames with the scripts that ran in them (FC-6: one frame of ~165 s)
    const blocks = await page
      .evaluate(
        () =>
          new Promise<string>((resolve) => {
            type Frame = PerformanceEntry & {
              blockingDuration: number;
              scripts: { duration: number; invoker: string; sourceFunctionName: string; sourceURL: string }[];
            };
            const line = (f: Frame): string =>
              `at ${Math.round(f.startTime)} ms: ${Math.round(f.duration)} ms (blocking ${Math.round(f.blockingDuration)}) ` +
              f.scripts
                .map(
                  (x) =>
                    `${x.invoker} ${x.sourceFunctionName} ${x.sourceURL.split('/').pop()} ${Math.round(x.duration)} ms`,
                )
                .join(' + ');
            new PerformanceObserver((list, o) => {
              o.disconnect();
              const all = list.getEntries() as Frame[];
              resolve(
                all
                  .sort((x, y) => y.duration - x.duration)
                  .slice(0, 5)
                  .map(line)
                  .join('\n'),
              );
            }).observe({ type: 'long-animation-frame', buffered: true });
            setTimeout(() => resolve('(no long frame reported)'), 3000);
          }),
      )
      .catch(() => 'unavailable');
    console.log(`[inMatch] the HUD did not appear: ${where}`);
    console.log(`[inMatch] longest frames of the page:\n${blocks}`);
    console.log(`[inMatch] page liveness: ${alive}`);
    console.log(
      `[inMatch] last page events:\n${(pageLog.get(page) ?? []).slice(-20).join('\n') || '(none recorded)'}`,
    );
    throw new Error(`the HUD did not appear: ${where}`, { cause: error });
  }
  try {
    await expect(page.getByTestId('match-loading')).toHaveCount(0, { timeout: 240_000 });
  } catch (error) {
    const load = await page
      .evaluate(() =>
        JSON.stringify(
          (window as unknown as { __WAHALA__: { matchLoad(): unknown } }).__WAHALA__.matchLoad(),
        ),
      )
      .catch(() => 'unavailable');
    // printed as well as thrown: the list reporter shows a test's output even when its shard runs out of time
    console.log(`[inMatch] the match loading screen did not go: ${load}`);
    throw new Error(`the match loading screen did not go: ${load}`, { cause: error });
  }
}

/** Starts a match (default: Classic Battle, the 2-4 player game most specs were written for). */
export async function startMatch(
  page: Page,
  opts: {
    bots?: boolean;
    competitors?: 2 | 3 | 4;
    character?: string;
    waitPlaying?: boolean;
    game?: 'classic' | 'rumble';
  } = {},
): Promise<void> {
  if ((opts.game ?? 'classic') === 'classic') await toClassicSetup(page);
  else await toRumbleSetup(page);
  if (opts.competitors) await page.getByTestId(`players-${opts.competitors}`).click();
  await launch(page, opts.character);
  await inMatch(page);
  if (opts.waitPlaying !== false) await stepTicks(page, 160);
}

/** Waits until the menu's entrance animations have finished (software WebGL renders a few frames a second). */
export async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  );
}

/** Main menu -> Settings on `tab` (audio / graphics / controls / access). */
export async function openSettings(
  page: Page,
  tab: 'audio' | 'graphics' | 'controls' | 'access' = 'audio',
): Promise<void> {
  await page.getByTestId('home-settings-icon').click();
  await page.getByTestId(`settings-tab-${tab}`).click();
}

/** In a match: pause and open the pause menu's Settings on `tab`. */
export async function pauseSettings(
  page: Page,
  tab: 'audio' | 'graphics' | 'controls' | 'access' = 'audio',
): Promise<void> {
  if ((await page.getByTestId('pause-overlay').count()) === 0) await page.keyboard.press('Escape');
  await page.getByTestId('pause-settings-open').click();
  await page.getByTestId(`settings-tab-${tab}`).click();
}

export async function stepTicks(page: Page, n: number): Promise<void> {
  await page.evaluate((count) => {
    const w = (
      window as unknown as { __WAHALA__: { controller(): { frozen: boolean }; stepTicks(n: number): void } }
    ).__WAHALA__;
    w.controller().frozen = true;
    w.stepTicks(count);
  }, n);
}

export async function getState(page: Page): Promise<TestState> {
  return page.evaluate(() => {
    const w = (window as unknown as { __WAHALA__: { getState(): never } }).__WAHALA__;
    const s = w.getState() as {
      tick: number;
      match: { phase: string; playTicks: number; result: unknown };
      players: TestState['players'];
      generators: TestState['generators'];
      vehicles: TestState['vehicles'];
      flames: unknown[];
      pickups: unknown[];
    };
    return {
      tick: s.tick,
      phase: s.match.phase,
      playTicks: s.match.playTicks,
      players: s.players.map((p) => ({
        x: p.x,
        y: p.y,
        alive: p.alive,
        mounted: p.mounted,
        hasVoucher: p.hasVoucher,
        entryUntil: p.entryUntil,
        characterId: p.characterId,
        dazedUntil: p.dazedUntil,
      })),
      generators: s.generators.map((g) => ({
        id: g.id,
        ownerId: g.ownerId,
        x: g.x,
        y: g.y,
        mode: g.mode,
        timer: g.timer,
      })),
      vehicles: s.vehicles.map((v) => ({
        id: v.id,
        kind: v.kind,
        phase: v.phase,
        damage: v.damage,
        index: v.index,
      })),
      flames: s.flames.length,
      pickups: s.pickups.length,
      result: s.match.result,
    };
  });
}

/** Runs arbitrary code against the live GameState (test setup only). */
export async function mutate(page: Page, fn: string): Promise<void> {
  await page.evaluate((code) => {
    const w = (window as unknown as { __WAHALA__: { getState(): unknown } }).__WAHALA__;
    new Function('s', code)(w.getState());
  }, fn);
}

export async function holdKey(page: Page, key: string, ticks: number): Promise<void> {
  await page.keyboard.down(key);
  await stepTicks(page, ticks);
  await page.keyboard.up(key);
}

/**
 * Drives the floating thumbstick like a thumb: lands somewhere in the lower-left activation zone, slides
 * `dist` px towards `dir`, holds for `ticks` simulation ticks, lifts. `at` picks the landing point as a
 * fraction of the zone (the stick appears wherever the thumb lands).
 */
export async function thumb(
  page: Page,
  dir: 'up' | 'down' | 'left' | 'right',
  ticks: number,
  opts: { at?: [number, number]; dist?: number; settle?: number } = {},
): Promise<void> {
  const box = (await page.getByTestId('stick-zone').boundingBox())!;
  const [fx, fy] = opts.at ?? [0.4, 0.65];
  const x = box.x + box.width * fx;
  const y = box.y + box.height * fy;
  const d = opts.dist ?? 46;
  const v = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + v[0]! * d, y + v[1]! * d, { steps: 4 });
  await stepTicks(page, ticks);
  await page.mouse.up();
  if (opts.settle) await stepTicks(page, opts.settle);
}

/**
 * Campaign progression fixture for the boss-mission specs. The boss of a district is gated behind its earlier sections
 * (the real rule, `bossAvailable`), so a spec that wants the boss mission clears those sections THROUGH THE CONTROLLER'S
 * PUBLIC RESULT PATH (`finishMission` with a `sectionMissionId` runs the real `applySectionResult` reducer, exactly like
 * a played section would): nothing about the gate is bypassed or switched off. Oshodi has two field sections.
 */
export async function clearOshodiSections(page: Page): Promise<void> {
  await page.evaluate(() => {
    const c = (
      window as unknown as { __WAHALA__: { campaign(): { finishMission(o: unknown): void } } }
    ).__WAHALA__.campaign();
    for (const section of ['oshodi.approach', 'oshodi.railEdge']) {
      c.finishMission({
        result: 'won',
        missionId: 'oshodi',
        modifiers: [],
        seconds: 120,
        livesUsed: 0,
        phasesCleared: 3,
        defeat: null,
        stars: 2,
        creditedKills: 0,
        sectionMissionId: section,
        raidBonus: 0,
      });
    }
  });
}
