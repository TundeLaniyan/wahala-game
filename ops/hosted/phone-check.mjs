#!/usr/bin/env node
/**
 * The hosted beta page as a guest sees it on a phone, in a real browser against a running hosted stack (docs/ops/HOSTED_VALIDATION.md):
 * the join link, the entry at three landscape sizes (Quick Match on the first screenful with its status sentence, no empty frame), a guest
 * recovery code used from a second device, and a real Quick Match joined over wss. SYNTHETIC: one scripted browser, not a person.
 *
 *   node ops/hosted/phone-check.mjs --url https://rehearsal.wahala.test:18443 --code wb-... [--shots DIR] [--insecure]
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? null : (process.argv[i + 1] ?? '');
};
const url = arg('url');
const code = arg('code');
const shots = arg('shots');
if (!url || !code) {
  console.error('usage: phone-check.mjs --url https://... --code wb-... [--shots DIR] [--insecure]');
  process.exit(2);
}
if (shots) mkdirSync(shots, { recursive: true });

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` (${detail})`}`);
};

const browser = await chromium.launch({
  ...(process.env.WAHALA_CHROMIUM ? { executablePath: process.env.WAHALA_CHROMIUM } : {}),
  args: ['--no-sandbox', '--no-proxy-server'],
});
const phone = async () => {
  const ctx = await browser.newContext({
    viewport: { width: 740, height: 360 },
    hasTouch: true,
    isMobile: true,
    ignoreHTTPSErrors: process.argv.includes('--insecure'),
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check('no page error', false, e.message));
  await page.goto(`${url}/?debug&q=veryLow&noattract#join=${code}`);
  await page.getByTestId('ro-entry').waitFor({ timeout: 90_000 }); // the link opens Play Online by itself
  await page.getByTestId('pf-tab-you').waitFor({ timeout: 60_000 });
  return { ctx, page };
};
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : null);

try {
  const a = await phone();
  check('the join link opens Play Online and signs a guest in without typing the code', true);
  check('the code is gone from the address bar', !a.page.url().includes('join='));
  await a.page.getByTestId('pf-quick-card').waitFor({ timeout: 60_000 });
  for (const [width, height] of [
    [844, 390],
    [740, 360],
    [667, 375],
  ]) {
    await a.page.setViewportSize({ width, height });
    await a.page.waitForTimeout(400);
    const at = `${width}x${height}`;
    const b = await a.page.getByTestId('pf-join-quick').boundingBox();
    check(
      `Quick Match is on the first screenful at ${at}`,
      b && b.y >= 0 && b.y + b.height <= height && b.x + b.width <= width && b.height >= 44,
      JSON.stringify(b),
    );
    check(
      `Quick Match says what is happening at ${at}`,
      await a.page.getByTestId('pf-quick-status').isVisible(),
    );
    const frames = await a.page
      .locator('.ro-entry > .ro-card')
      .evaluateAll((els) => els.filter((e) => e.offsetHeight > 0 && !e.innerText.trim()).length);
    check(`no empty card at ${at}`, frames === 0, `${frames}`);
    await shot(a.page, `entry-${at}`);
  }

  await a.page.getByTestId('pf-recovery-make').tap();
  const recovery = await a.page.getByTestId('pf-recovery-code').textContent({ timeout: 15_000 });
  const name = await a.page.getByTestId('pf-nickname').textContent();
  await a.page.getByTestId('pf-recovery-code').scrollIntoViewIfNeeded();
  await shot(a.page, 'recovery-code');
  const b = await phone();
  const before = await b.page.getByTestId('pf-nickname').textContent();
  await b.page.getByTestId('pf-recover-open').tap();
  await b.page.getByTestId('pf-recover-code').fill(recovery.toLowerCase());
  await b.page.getByTestId('pf-recover-submit').tap();
  const back = b.page.getByTestId('pf-nickname').filter({ hasText: name });
  check(
    'a recovery code opens the same guest on a second phone',
    before !== name &&
      (await back.waitFor({ timeout: 20_000 }).then(
        () => true,
        () => false,
      )),
  );
  await shot(b.page, 'recovered');
  await a.ctx.close();

  await b.page.getByTestId('pf-join-quick').tap();
  const inRoom = await b.page
    .getByTestId('ro-room-code')
    .or(b.page.getByTestId('ro-member'))
    .or(b.page.getByTestId('hud'))
    .first()
    .waitFor({ timeout: 60_000 })
    .then(
      () => true,
      () => false,
    );
  check('one tap on Quick Match joins the casual lobby over wss', inRoom);
  await shot(b.page, 'quick-lobby');
  const playing = await b.page
    .getByTestId('hud')
    .waitFor({ timeout: 180_000 })
    .then(
      () => true,
      () => false,
    );
  check('the casual match starts by itself with bots and shows the game', playing);
  await shot(b.page, 'quick-match');
} catch (e) {
  check('the phone check ran to the end', false, String(e?.message ?? e).slice(0, 300));
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
