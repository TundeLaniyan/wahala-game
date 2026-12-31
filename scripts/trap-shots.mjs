// Real frames of the two floor traps (oil slick, pothole) at the normal gameplay camera, one frame per phase:
//   node scripts/trap-shots.mjs --url http://localhost:4180/wahala-game/ --out docs/screenshots/hazard-polish/before \
//        [--devices desktop,mobile] [--q low,high] [--only oil,pothole]
// Needs a running preview server. The simulation is frozen and stepped through the `?debug` hook, so the frames are
// the same for every run: only the render clock (the fall / recovery pose) runs in real time between steps.
// Evidence only: the trap tiles are written into a scratch match; nothing in the game or the sim is touched.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]]);
    return acc;
  }, []),
);
const url = args.url ?? 'http://localhost:4180/wahala-game/';
const out = args.out ?? 'docs/screenshots/hazard-polish/after';
const devices = (args.devices ?? 'desktop').split(',');
const qualities = (args.q ?? 'high').split(',');
const only = new Set((args.only ?? 'oil,pothole').split(','));
// --phases 3-sliding,3-down keeps only those frames (the sim still steps through every phase); --dsf 2 renders at 2x (slow)
const phases = args.phases ? new Set(args.phases.split(',')) : null;
mkdirSync(out, { recursive: true });

const VIEWPORTS = {
  desktop: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: Number(args.dsf ?? 1) },
  mobile: { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};

/** Installed in the page: lays one trap four tiles ahead of the human on an open row and steps the match to a phase. */
const INSTALL = () => {
  const w = window.__WAHALA__;
  const T = {};
  T.s = () => w.getState();
  T.me = () => w.getState().players[0];
  T.tick = (n) => {
    w.controller().forceIntent(0, { move: 'right' });
    w.advance(n);
  };
  T.until = (cond, max = 400) => {
    for (let i = 0; i < max && !cond(); i++) T.tick(1);
    return cond();
  };
  T.setup = (kind) => {
    const s = w.getState();
    const p = s.players[0];
    const y = Math.floor(s.height / 2);
    const x0 = Math.max(1, Math.floor(s.width / 2) - 4);
    for (let yy = y - 1; yy <= y + 1; yy++)
      for (let x = x0 - 1; x <= x0 + 8; x++) s.tiles[yy * s.width + x] = 0;
    s.floorHazards = {};
    s.floorHazards[y * s.width + x0 + 4] = kind;
    p.x = p.stepFromX = x0;
    p.y = p.stepFromY = y;
    p.stepRemaining = 0;
    p.facing = 'right';
    p.slide = null;
    T.x0 = x0;
    T.row = y;
    T.trapX = x0 + 4;
    w.advance(1);
  };
  window.__trap = T;
};

const PHASES = {
  oil: [
    ['1-approach', () => window.__trap.until(() => window.__trap.me().x >= window.__trap.trapX - 2)],
    ['2-onset', () => window.__trap.until(() => window.__trap.me().slide !== null) && window.__trap.tick(2)],
    [
      '3-sliding',
      () => {
        const T = window.__trap;
        T.until(() => T.me().slide === null || T.me().slide.remaining <= 1);
      },
    ],
    [
      '4-recovering',
      () => {
        const T = window.__trap;
        T.until(() => T.me().slide === null);
        T.tick(1);
      },
    ],
  ],
  pothole: [
    ['1-approach', () => window.__trap.until(() => window.__trap.me().x >= window.__trap.trapX - 2)],
    [
      '2-onset',
      () => {
        const T = window.__trap;
        T.until(() => T.s().tick < T.me().dazedUntil);
        T.tick(3);
      },
    ],
    ['3-down', () => window.__trap.tick(14)],
    [
      '4-recovering',
      () => {
        const T = window.__trap;
        T.until(() => T.s().tick >= T.me().dazedUntil);
        T.tick(1);
      },
    ],
  ],
};
// milliseconds of RENDER time that pass after a phase (the fall takes ~160 ms; the get-up ~500 ms)
const SETTLE = { '1-approach': 250, '2-onset': 140, '3-sliding': 220, '3-down': 400, '4-recovering': 220 };

const browser = await chromium.launch({
  executablePath: process.env.WAHALA_CHROMIUM || undefined,
  args: [
    '--no-sandbox',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
  ],
});

for (const device of devices) {
  for (const q of qualities) {
    for (const kind of only) {
      const page = await (await browser.newContext(VIEWPORTS[device])).newPage();
      page.setDefaultTimeout(300000);
      // the render clock must not run while a (very slow, software-GL) screenshot is taken, or a fall that lasts 0.2 s of
      // game time is over before the frame is saved: the clock is installed now and paused once the scenario is set up
      await page.clock.install();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await page.goto(`${url}?debug&noattract&nobots&q=${q}&seed=7`);
      await page.getByTestId('title-screen').waitFor();
      // the real menu journey: Home -> Play -> Junction Blast -> arena -> START MATCH
      await page.getByTestId('home-play').click();
      await page.getByTestId('home-classic').click();
      const card = page.getByTestId('arena-lekkiRoadworks');
      await card.scrollIntoViewIfNeeded();
      await card.click();
      await page.getByTestId('setup-start').click();
      await page.getByTestId('hud').waitFor();
      await page.waitForTimeout(800);
      await page.evaluate(() => {
        const w = window.__WAHALA__;
        w.controller().frozen = true;
        w.stepTicks(200); // through the countdown
      });
      await page.evaluate(INSTALL);
      await page.evaluate((k) => window.__trap.setup(k), kind);
      // the fake clock keeps ticking until it is paused, so aim a little ahead and retry if a slow frame overtook the target
      for (const ahead of [400, 1500, 6000]) {
        try {
          await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + ahead));
          break;
        } catch (e) {
          if (ahead === 6000) throw e;
        }
      }
      for (const [name, run] of PHASES[kind]) {
        await page.evaluate(run);
        await page.clock.runFor(SETTLE[name]); // render time passes only here (rAF frames at 60 Hz of fake time)
        if (phases && !phases.has(name)) continue;
        const file = join(out, `${kind}-${device}-${q}-${name}.png`);
        await page.screenshot({ path: file });
        // the same frame cropped around the trap (the scenario always puts it near the middle of the board), at 2x
        const vp = page.viewportSize();
        await page.screenshot({
          path: file.replace('.png', '-zoom.png'),
          clip: { x: vp.width * 0.27, y: vp.height * 0.34, width: vp.width * 0.4, height: vp.height * 0.4 },
        });
        // what the renderer drew for this frame and which clip / slip the fighter shows (the same numbers before and after)
        const m = await page.evaluate(() => {
          const w = window.__WAHALA__;
          const st = w.stats();
          const rig = w.renderer().debugRig?.(0) ?? null;
          return {
            drawCalls: st.drawCalls,
            triangles: st.triangles,
            geometries: st.geometries,
            textures: st.textures,
            particles: st.particles,
            clip: rig?.clip ?? null,
            slip: rig?.slip ?? null,
          };
        });
        console.log(`METRIC ${kind} ${device} ${q} ${name} ${JSON.stringify(m)}`);
        console.log(file);
      }
      if (errors.length) console.log(`  page errors (${kind}/${device}/${q}):`, errors.slice(0, 3));
      await page.close();
    }
  }
}
await browser.close();
