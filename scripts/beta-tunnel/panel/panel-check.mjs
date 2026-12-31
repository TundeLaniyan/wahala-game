#!/usr/bin/env node
// Browser check of the Control Centre panel against the mock API (dev tool; no Docker needed).
//
//   node scripts/beta-tunnel/panel/panel-check.mjs            run the assertions (exit code 1 on any failure)
//   node scripts/beta-tunnel/panel/panel-check.mjs --shots    also write screenshots to docs/measurements/control-centre/
//
// Needs the repo's Playwright and Chromium (set WAHALA_CHROMIUM=/opt/pw-browsers/chromium when offline).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startMock } from './mock-server.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOT_DIR = path.resolve(HERE, '../../../docs/measurements/control-centre');
const WANT_SHOTS = process.argv.includes('--shots');

const results = [];
function ck(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  -> ${detail}` : ''}\n`);
}

async function launch() {
  const attempts = [{}];
  if (process.env.WAHALA_CHROMIUM) attempts.unshift({ executablePath: process.env.WAHALA_CHROMIUM });
  attempts.push({ executablePath: '/opt/pw-browsers/chromium' });
  let lastErr;
  for (const opts of attempts) {
    try {
      return await chromium.launch(opts);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

const SECRET_RE = /@|__enter|wb-MOCK|trycloudflare|K7M4QX/;

async function main() {
  const mock = await startMock(0);
  const browser = await launch();
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 2,
    permissions: ['clipboard-read', 'clipboard-write'],
    colorScheme: 'light',
  });

  async function open(scenario, { width = 1280, height = 900, scheme } = {}) {
    const page = await ctx.newPage();
    await page.setViewportSize({ width, height });
    if (scheme) await page.emulateMedia({ colorScheme: scheme });
    page.__errors = [];
    page.on('console', (m) => {
      // The browser logs every non-2xx answer; the 409 of the safe-stop warning is the contract working, not an error.
      if (m.type() === 'error' && !/status of 409/.test(m.text())) page.__errors.push(`console: ${m.text()}`);
    });
    page.on('pageerror', (e) => page.__errors.push(`pageerror: ${e.message}`));
    page.__posts = [];
    page.on('request', (r) => {
      if (r.method() === 'POST') page.__posts.push({ url: new URL(r.url()).pathname, body: r.postData() });
    });
    await page.goto(`${mock.url}/?scenario=${scenario}`);
    await page
      .waitForFunction(() => document.getElementById('pill-tunnel')?.dataset.s !== 'unknown', null, {
        timeout: 8000,
      })
      .catch(() => {});
    await page.waitForSelector('#presets .preset', { timeout: 8000 });
    return page;
  }
  const text = (page, sel) => page.locator(sel).innerText();
  const shot = async (page, name, full = true) => {
    if (!WANT_SHOTS) return;
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`), fullPage: full });
  };
  const noErrors = (page, label) =>
    ck(`${label}: no console or page errors`, page.__errors.length === 0, page.__errors.join(' | '));

  // ------------------------------------------------------------------ idle
  {
    const page = await open('idle');
    const btns = page.locator('#presets .preset');
    ck('idle: five capacity buttons', (await btns.count()) === 5, String(await btns.count()));
    const expect = [
      ['2-Player Test', '2 humans + 30 bots'],
      ['4-Player Test', '4 humans + 28 bots'],
      ['8-Player Test', '8 humans + 24 bots'],
      ['16-Player Test', '16 humans + 16 bots'],
      ['32-Player Test', '32 humans + 0 bots'],
    ];
    for (let i = 0; i < 5; i++) {
      const t = await btns.nth(i).innerText();
      ck(
        `idle: button ${i + 1} shows "${expect[i][0]}" and "${expect[i][1]}"`,
        t.includes(expect[i][0]) && t.includes(expect[i][1]),
        t.replace(/\n/g, ' | '),
      );
    }
    const heights = await btns.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    ck(
      'idle: capacity buttons are at least 44px tall',
      heights.every((x) => x >= 44),
      heights.join(','),
    );
    ck(
      'idle: no capacity button is selected',
      (await page.locator('#presets .preset[aria-pressed="true"]').count()) === 0,
    );
    ck(
      'idle: empty lobby explains itself',
      (await text(page, '#lobby-empty')).includes('No test room is open'),
    );
    ck(
      'idle: unavailable metric reads "not available", not 0',
      (await text(page, '.spark[data-metric="tickHz"] .spark-now')).includes('not available'),
    );
    ck(
      'idle: missing container stats read "not available"',
      (await text(page, '#docker-body')).includes('not available'),
    );
    ck(
      'idle: monitoring says it is the game own traffic',
      (await text(page, '#sec-monitor')).includes('not your household internet use'),
    );
    ck('idle: stop button exists and is a <button>', (await page.locator('button#stop-btn').count()) === 1);
    ck('idle: build version shown', (await text(page, '#build-commit')).includes('7989af4'));

    // custom validation
    await page.locator('#advanced > summary').click();
    await page.fill('#custom-humans', '30');
    await page.fill('#custom-bots', '5');
    ck(
      'idle: custom 30 + 5 is refused live',
      (await page.locator('#custom-apply').isDisabled()) && (await text(page, '#custom-msg')).includes('32'),
    );
    await page.fill('#custom-humans', '1');
    await page.fill('#custom-bots', '0');
    ck('idle: custom 1 + 0 is refused (needs 2 fighters)', await page.locator('#custom-apply').isDisabled());
    await page.fill('#custom-humans', '6');
    await page.fill('#custom-bots', '20');
    ck('idle: custom 6 + 20 is accepted', !(await page.locator('#custom-apply').isDisabled()));

    // first click opens the room with the form values
    await page.check('input[name="mode"][value="team"]');
    await page.check('#friendly-fire');
    await page.locator('#presets .preset[data-preset="gameplay"]').click();
    await page.waitForSelector('#lobby-live:not([hidden])', { timeout: 5000 });
    const open1 = page.__posts.find((p) => p.url === '/api/session');
    const b1 = open1 ? JSON.parse(open1.body) : {};
    ck(
      'idle: first click opens the room with the form values',
      b1.preset === 'gameplay' && b1.mode === 'team' && b1.friendlyFire === true,
      open1 && open1.body,
    );
    ck(
      'idle: selected button is shown selected',
      (await page.locator('#presets .preset[data-preset="gameplay"]').getAttribute('aria-pressed')) ===
        'true',
    );
    // lobby change re-POSTs
    const before = page.__posts.length;
    await page.selectOption('#difficulty', 'hard');
    await page.waitForTimeout(500);
    const last = page.__posts.slice(before).find((p) => p.url === '/api/session');
    ck(
      'idle: changing a field in the lobby re-POSTs /api/session',
      last && JSON.parse(last.body).difficulty === 'hard',
      last && last.body,
    );
    // testers
    await page.fill('#add-emails', 'newbie@example.com, not-an-email\nada@example.com');
    await page.click('#add-btn');
    await page.waitForFunction(() =>
      document.getElementById('add-lists').textContent.includes('newbie@example.com'),
    );
    const lists = await text(page, '#add-lists');
    ck(
      'idle: add shows added / already / bad',
      lists.includes('Added (1)') &&
        lists.includes('Already on the list (1)') &&
        lists.includes('Not valid (1)'),
      lists,
    );
    ck('idle: restart callout shown after adding', await page.locator('#restart-callout').isVisible());
    ck(
      'idle: restart callout wording',
      (await text(page, '#restart-callout')).includes(
        "Cloudflare's email list is fixed when the tunnel opens",
      ),
    );
    await page.fill('#tester-filter', 'newbie');
    await page.waitForTimeout(100);
    ck('idle: tester filter narrows the table', (await page.locator('#testers-body tr').count()) === 1);
    await page.locator('#testers-body tr button', { hasText: 'Copy invitation' }).click();
    await page.waitForTimeout(500);
    const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
    ck(
      'idle: Copy invitation puts the invitation on the clipboard',
      clip.includes('__enter?k='),
      clip.slice(0, 40),
    );
    await page.locator('#testers-body tr button', { hasText: 'Remove' }).click();
    ck(
      'idle: removing a tester asks for confirmation',
      await page.locator('#confirm-dialog').evaluate((d) => d.open),
    );
    await page.click('#confirm-ok');
    await page.waitForTimeout(600);
    ck('idle: tester removed after confirming', (await page.locator('#testers-body tr').count()) === 0);
    // privacy of the page chrome
    const leak = await page.evaluate(() => ({
      title: document.title,
      href: location.href,
      local: JSON.stringify({ ...localStorage }),
      session: JSON.stringify({ ...sessionStorage }),
    }));
    for (const k of Object.keys(leak))
      ck(
        `privacy: ${k} holds no email, link, code or address`,
        !SECRET_RE.test(leak[k]),
        leak[k].slice(0, 120),
      );
    // harness
    await page.locator('#close-btn').click();
    await page.waitForSelector('#lobby-empty:not([hidden])');
    await page.selectOption('#harness-preset', 'connectivity');
    await page.click('#harness-run');
    await page.waitForFunction(() =>
      document.getElementById('harness-status').textContent.includes('Running'),
    );
    ck(
      'idle: harness shows running state',
      (await text(page, '#harness-status')).includes('simulated clients'),
    );
    await page.click('#harness-cancel');
    await page.waitForFunction(() =>
      document.getElementById('harness-status').textContent.includes('Cancelled'),
    );
    ck('idle: harness can be cancelled', true);
    // history report view
    await page.locator('#history-body tr').first().locator('button', { hasText: 'View' }).click();
    await page.waitForFunction(() =>
      document.getElementById('report-pre').textContent.includes('Test report'),
    );
    ck('idle: clicking a history row shows its Markdown report', true);
    const histText = await text(page, '#sec-history');
    ck(
      'idle: SIMULATED evidence badge and the acceptance statement are shown',
      histText.includes('SIMULATED') && histText.includes('never count as real-human acceptance'),
    );
    ck(
      'idle: all four verdicts appear with text',
      ['PASS', 'WARNING', 'FAIL', 'INCOMPLETE'].every((v) => histText.includes(v)),
    );
    ck(
      'idle: history download links',
      (await page.locator('#history-body a[href$="report.md"]').count()) >= 4 &&
        (await page.locator('#history-csv').count()) === 1,
    );
    await shot(page, 'mock-idle-desktop-light');
    noErrors(page, 'idle');
    await page.close();
  }

  // ------------------------------------------------------------------ filling
  {
    const page = await open('filling');
    ck(
      'filling: counts line',
      (await text(page, '#stat-connected')) === '3 / 4' &&
        (await text(page, '#stat-ready')) === '2 / 4' &&
        (await text(page, '#stat-bots')) === '28' &&
        (await text(page, '#stat-bots-now')).includes('29 if you start now'),
    );
    ck('filling: phase badge says Lobby', (await text(page, '#phase-badge')) === 'Lobby');
    ck(
      'filling: START is disabled with its message beside it',
      (await page.locator('#start-btn').isDisabled()) &&
        (await text(page, '#start-msg')).includes('Waiting for 1 more human'),
    );
    ck('filling: warning callout lists the warning', (await text(page, '#warnings')).includes('Bayo'));
    ck(
      'filling: verified tag and no-telemetry text',
      (await text(page, '#members-body')).includes('VERIFIED') &&
        (await text(page, '#members-body')).includes('no telemetry (not shared)'),
    );
    ck('filling: telemetry shown when shared', (await text(page, '#members-body')).includes('safari'));
    ck('filling: friendly fire is disabled outside Team', await page.locator('#friendly-fire').isDisabled());
    // room code secret
    const html0 = await page.content();
    ck(
      'room code: hidden until revealed (not in the page text)',
      !html0.includes('K7M4QX') && (await page.locator('#room-code-wrap').isHidden()),
    );
    await page.click('#room-reveal');
    ck(
      'room code: shown after Reveal, with a Copy button',
      (await text(page, '#room-code')) === 'K7M4QX' && (await page.locator('#room-copy').isVisible()),
    );
    await page.waitForTimeout(1300);
    ck('room code: stays revealed across polls', (await text(page, '#room-code')) === 'K7M4QX');
    await page.click('#room-reveal');
    ck('room code: hidden again and cleared from the page', !(await page.content()).includes('K7M4QX'));
    // fewer-humans path
    ck('fewer: disabled while players are not ready', await page.locator('#fewer-btn').isDisabled());
    await page.check('#allow-unready');
    await page.waitForFunction(() => !document.getElementById('fewer-btn').disabled);
    await page.click('#fewer-btn');
    const dlgOpen = await page.locator('#confirm-dialog').evaluate((d) => d.open);
    const dlgText = await text(page, '#confirm-dialog');
    ck(
      'fewer: asks for confirmation naming INCOMPLETE and the target',
      dlgOpen && dlgText.includes('recorded as INCOMPLETE for a 4-player test'),
      dlgText.slice(0, 120),
    );
    await page.click('#confirm-cancel');
    await page.waitForTimeout(300);
    ck('fewer: cancelling sends nothing', !page.__posts.some((p) => p.url === '/api/session/start'));
    await page.click('#fewer-btn');
    await page.click('#confirm-ok');
    await page.waitForTimeout(600);
    const startPost = page.__posts.find((p) => p.url === '/api/session/start');
    const sb = startPost ? JSON.parse(startPost.body) : {};
    ck(
      'fewer: confirming sends allowFewer + allowUnready',
      sb.allowFewer === true && sb.allowUnready === true,
      startPost && startPost.body,
    );
    ck('fewer: countdown badge shown', (await text(page, '#phase-badge')).startsWith('Starting in'));
    ck('fewer: Cancel countdown button appears', await page.locator('#cancel-btn').isVisible());
    await page.click('#cancel-btn');
    await page.waitForFunction(() => document.getElementById('phase-badge').textContent === 'Lobby');
    ck('fewer: cancelling the countdown returns to the lobby', true);
    noErrors(page, 'filling');
    await page.close();
  }
  {
    const page = await open('filling');
    await page.click('#room-reveal');
    await shot(page, 'mock-filling-desktop-light');
    await page.close();
  }

  // ------------------------------------------------------------------ ready, full cycle
  {
    const page = await open('ready');
    ck(
      'ready: START enabled, no message',
      !(await page.locator('#start-btn').isDisabled()) && (await text(page, '#start-msg')) === '',
    );
    ck(
      'ready: stale Cloudflare list callout from the server flag',
      await page.locator('#restart-callout').isVisible(),
    );
    ck(
      'ready: tester not on the list is flagged',
      (await text(page, '#testers-body')).includes('needs restart'),
    );
    await shot(page, 'mock-ready-desktop-light');
    await page.click('#start-btn');
    await page.waitForFunction(
      () => /^Starting in/.test(document.getElementById('phase-badge').textContent),
      null,
      { timeout: 4000 },
    );
    ck('cycle: countdown shown', true);
    await page.waitForFunction(() => document.getElementById('phase-badge').textContent === 'Playing', null, {
      timeout: 8000,
    });
    ck('cycle: playing', true);
    await page.waitForFunction(() => document.getElementById('phase-badge').textContent === 'Results', null, {
      timeout: 20000,
    });
    ck('cycle: results', true);
    ck(
      'cycle: Return to lobby and Rematch appear',
      (await page.locator('#back-btn').isVisible()) && (await page.locator('#rematch-btn').isVisible()),
    );
    ck(
      'cycle: match record table has the match',
      (await page.locator('#matches-body tr').count()) === 1 &&
        (await text(page, '#matches-body')).includes('4 / 4'),
    );
    await page.waitForTimeout(1200);
    ck(
      'cycle: report appears in the history',
      (await text(page, '#history-body tr:first-child')).includes('PASS'),
    );
    await page.click('#back-btn');
    await page.waitForFunction(() => document.getElementById('phase-badge').textContent === 'Lobby');
    ck(
      'cycle: return to lobby keeps the same test selected (no auto-start)',
      (await page.locator('#presets .preset[data-preset="gameplay"]').getAttribute('aria-pressed')) ===
        'true' && (await page.locator('#start-btn').isDisabled()),
    );
    noErrors(page, 'ready');
    await page.close();
  }

  // ------------------------------------------------------------------ playing
  {
    const page = await open('playing');
    ck(
      'playing: phase badge Playing and presets locked',
      (await text(page, '#phase-badge')) === 'Playing' &&
        (await page.locator('#presets .preset').first().isDisabled()),
    );
    ck(
      'playing: settings locked with explanation',
      (await page.locator('#arena').isDisabled()) && (await text(page, '#config-note')).includes('locked'),
    );
    ck(
      'playing: bot plays badge for the dropped player',
      (await text(page, '#members-body')).includes('bot plays'),
    );
    ck('playing: nine monitoring cards', (await page.locator('.spark').count()) === 9);
    ck(
      'playing: step p99 over the warn line is flagged with text',
      (await page.locator('.spark[data-metric="stepP99"]').getAttribute('data-level')) === 'warn' &&
        (await text(page, '.spark[data-metric="stepP99"] .spark-flag')).includes('warning'),
    );
    ck(
      'playing: CPU in range is not coloured',
      (await page.locator('.spark[data-metric="cpu"]').getAttribute('data-level')) === 'ok',
    );
    ck(
      'playing: tick rate has a value',
      /\d/.test(await text(page, '.spark[data-metric="tickHz"] .spark-now')),
    );
    const d = await page.locator('.spark[data-metric="cpu"] .line').getAttribute('d');
    ck('playing: sparkline path drawn', !!d && d.startsWith('M'));
    ck(
      'playing: container table lists services with CPU',
      (await text(page, '#docker-body')).includes('rumble'),
    );
    ck('playing: START disabled while playing', await page.locator('#start-btn').isDisabled());
    ck(
      'playing: Close test asks for confirmation',
      await (async () => {
        await page.click('#close-btn');
        const open = await page.locator('#confirm-dialog').evaluate((x) => x.open);
        await page.click('#confirm-cancel');
        return open && !page.__posts.some((p) => p.url === '/api/session/close');
      })(),
    );
    // safe stop: 409 -> warning in dialog -> only re-sent on confirm
    await page.click('#stop-btn');
    await page.waitForFunction(() => document.getElementById('confirm-dialog').open);
    ck(
      'stop: 409 warning shown in the confirm dialog',
      (await text(page, '#confirm-body')).includes('Stopping'),
    );
    await page.click('#confirm-cancel');
    await page.waitForTimeout(300);
    const stops = page.__posts.filter((p) => p.url === '/api/infra/stop');
    ck(
      'stop: declining sends no confirm:true',
      stops.length === 1 && JSON.parse(stops[0].body).confirm === false,
      JSON.stringify(stops),
    );
    await shot(page, 'mock-playing-desktop-light');
    noErrors(page, 'playing');
    await page.close();
  }

  // ------------------------------------------------------------------ results, stale, unauth
  {
    const page = await open('results');
    ck('results: match record visible', (await page.locator('#matches-body tr').count()) === 1);
    await shot(page, 'mock-results-desktop-light');
    noErrors(page, 'results');
    await page.close();
  }
  {
    const page = await open('stale');
    await page.waitForSelector('#conn-banner:not([hidden])', { timeout: 15000 });
    ck(
      'stale: "not reachable" banner after repeated failures',
      (await text(page, '#conn-banner')).includes('npm run beta:tunnel'),
    );
    ck(
      'stale: last data kept and greyed',
      (await page.evaluate(() => document.body.classList.contains('stale'))) &&
        (await text(page, '#phase-badge')) === 'Playing',
    );
    await shot(page, 'mock-stale-desktop-light', false);
    await page.close();
  }
  {
    const p2 = await ctx.newPage();
    await p2.goto(`${mock.url}/?scenario=unauth`);
    await p2.waitForSelector('#auth-banner:not([hidden])', { timeout: 8000 });
    ck(
      'unauth: 401 shows the "open from the launcher address" message',
      (await text(p2, '#auth-banner')).includes(
        'Open the Control Centre from the address printed by the launcher',
      ),
    );
    await p2.close();
  }

  // ------------------------------------------------------------------ dark and phone, and the 390 px width rule
  {
    const page = await open('playing', { scheme: 'dark' });
    await shot(page, 'mock-playing-desktop-dark');
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    ck('dark: body background is dark', bg !== 'rgb(243, 244, 246)', bg);
    await page.close();
    const page2 = await open('filling', { scheme: 'dark' });
    await shot(page2, 'mock-filling-desktop-dark');
    await page2.close();
  }
  for (const scenario of ['idle', 'filling', 'ready', 'playing', 'results']) {
    const page = await open(scenario, { width: 390, height: 844 });
    if (scenario === 'idle') {
      await page.locator('#history-body tr').first().locator('button', { hasText: 'View' }).click();
      await page.waitForSelector('#report-view:not([hidden])');
    }
    await page.waitForTimeout(400);
    const bad = await page.evaluate(() => {
      const vw = window.innerWidth;
      const out = [];
      for (const el of document.body.querySelectorAll('*')) {
        if (
          el.closest('dialog:not([open])') ||
          el.closest('.sr-only') ||
          el.classList.contains('sr-only') ||
          el.closest('svg') ||
          el.closest('.skip')
        )
          continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (r.right > vw + 1 || r.left < -1)
          out.push(
            `${el.tagName.toLowerCase()}#${el.id || ''}.${String(el.className).slice(0, 30)} right=${Math.round(r.right)}`,
          );
      }
      return { out: out.slice(0, 6), scroll: document.documentElement.scrollWidth, vw };
    });
    ck(
      `phone 390px (${scenario}): no element wider than the viewport`,
      bad.out.length === 0 && bad.scroll <= bad.vw,
      JSON.stringify(bad),
    );
    await shot(page, `mock-${scenario}-phone`);
    noErrors(page, `phone ${scenario}`);
    await page.close();
  }

  // ------------------------------------------------------------------ a whole testing round by tapping, on a phone
  for (const [width, height] of [
    [390, 844],
    [844, 390],
  ]) {
    await phoneRound(browser, mock, width, height);
  }

  await browser.close();
  await mock.close();
  const failed = results.filter((r) => !r.ok);
  process.stdout.write(`\n${results.length - failed.length} of ${results.length} checks passed\n`);
  process.exit(failed.length ? 1 : 0);
}

/** Elements a finger must hit that are lower than 44px, and anything that would make the page scroll sideways. */
function phoneLayout(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const small = [];
    const targets =
      'button, summary, a[href]:not(.skip), label.choice, select, input[type=search], input[type=number]';
    for (const el of document.querySelectorAll(targets)) {
      if (el.closest('dialog:not([open])') || el.closest('.sr-only')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.height < 43.5)
        small.push(
          `${el.tagName}#${el.id}.${el.className} "${el.textContent.trim().slice(0, 24)}" ${r.height}`,
        );
    }
    const wide = [...document.querySelectorAll('.table-wrap')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0)
      .map((el) => el.querySelector('table')?.id);
    return { small: small.slice(0, 6), wide, scroll: document.documentElement.scrollWidth, vw };
  });
}

/** Every step of a testing day, by touch only: size, room, invitation, counts, start, monitor, lobby, again, downloads, feedback. */
async function phoneRound(browser, mock, width, height) {
  const tag = `phone ${width}x${height}`;
  const ctx = await browser.newContext({
    viewport: { width, height },
    hasTouch: true,
    isMobile: true,
    acceptDownloads: true,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const posts = [];
  page.on('request', (r) => r.method() === 'POST' && posts.push(new URL(r.url()).pathname));
  await page.goto(`${mock.url}/?scenario=idle`);
  await page.waitForSelector('#presets .preset');
  const layout = async (where) => {
    const l = await phoneLayout(page);
    ck(`${tag}: ${where}: no sideways scrolling`, l.scroll <= l.vw && l.wide.length === 0, JSON.stringify(l));
    ck(`${tag}: ${where}: tap targets are at least 44px`, l.small.length === 0, l.small.join(' | '));
  };
  await layout('start');

  // one tap selects each of the five sizes
  for (const id of ['connectivity', 'gameplay', 'stability', 'performance', 'capacity', 'connectivity']) {
    const before = posts.filter((p) => p === '/api/session').length;
    await page.locator(`#presets .preset[data-preset="${id}"]`).tap();
    const ok = await page
      .waitForSelector(`#presets .preset[data-preset="${id}"][aria-pressed="true"]`, { timeout: 4000 })
      .then(() => true)
      .catch(() => false);
    ck(
      `${tag}: one tap selects ${id}`,
      ok && posts.filter((p) => p === '/api/session').length === before + 1,
    );
  }
  ck(
    `${tag}: every size shows its latest capacity result, NOT TESTED by default`,
    (await page.locator('#presets .preset[data-preset="stability"] .preset-result').innerText()) ===
      'Real people: NOT TESTED',
  );

  const first = page.locator('#testers-body tr button', { hasText: 'Copy invitation' }).first();
  await first.tap();
  await page.waitForTimeout(500);
  const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  ck(`${tag}: Copy invitation copies the invitation`, clip.includes('__enter?k='), clip.slice(0, 30));

  const startMatch = async (n) => {
    await page.waitForFunction(
      () =>
        document.getElementById('stat-connected').textContent === '2 / 2' &&
        document.getElementById('stat-ready').textContent === '2 / 2' &&
        !document.getElementById('start-btn').disabled,
      null,
      { timeout: 25_000 },
    );
    ck(`${tag}: match ${n}: connected and ready counts are shown`, true);
    await layout(`lobby before match ${n}`);
    await page.locator('#start-btn').tap();
    await page.waitForFunction(() => document.getElementById('phase-badge').textContent === 'Playing', null, {
      timeout: 10_000,
    });
    ck(
      `${tag}: match ${n}: started by one tap, monitoring is live`,
      await page.locator('.spark').first().isVisible(),
    );
    await page.locator('#sec-monitor').scrollIntoViewIfNeeded();
    await layout(`monitoring match ${n}`);
    await page.waitForFunction(() => document.getElementById('phase-badge').textContent === 'Results', null, {
      timeout: 25_000,
    });
  };
  await startMatch(1);
  await page.locator('#back-btn').tap();
  await page.waitForFunction(() => document.getElementById('phase-badge').textContent === 'Lobby');
  ck(`${tag}: return to lobby by one tap`, true);
  await startMatch(2);
  ck(
    `${tag}: a second match is launched in the same room`,
    (await page.locator('#matches-body tr').count()) === 2,
  );

  await page.locator('#history-body tr').first().locator('button', { hasText: 'View' }).tap();
  await page.waitForSelector('#report-feedback li', { timeout: 5000 });
  const fb = await page.locator('#report-feedback').innerText();
  ck(
    `${tag}: the feedback is readable`,
    fb.includes('2 responses') && fb.includes('P1: 4/5'),
    fb.slice(0, 120),
  );
  ck(
    `${tag}: a comment with markup stays text`,
    fb.includes('<img src=x') && (await page.locator('#report-feedback img').count()) === 0,
  );
  await layout('report');
  for (const ext of ['json', 'md']) {
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 5000 }),
      page.locator(`#history-body tr a[href$="report.${ext}"]`).first().tap(),
    ]);
    ck(`${tag}: report.${ext} downloads by tapping`, download.suggestedFilename().endsWith(`.${ext}`));
  }
  if (WANT_SHOTS) {
    await page.screenshot({ path: path.join(SHOT_DIR, `mock-round-${width}x${height}.png`), fullPage: true });
  }
  ck(`${tag}: no page errors`, errors.length === 0, errors.join(' | '));
  await ctx.close();
}

main().catch((e) => {
  process.stderr.write(`panel-check crashed: ${e && e.stack ? e.stack : e}\n`);
  process.exit(2);
});
