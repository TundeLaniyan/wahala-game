/**
 * The founder-controlled TEST SESSION through the whole private-beta stack (docs/ops/CONTROL_CENTRE.md): two real browsers join the test
 * the founder opened from the Control Centre (ticket from the platform, no room code typed), see the controlled lobby, the founder starts
 * strictly (refused until the intended humans are connected and ready), the match plays and ends, everybody returns to the lobby of the SAME
 * room, the founder switches to a bigger preset WITHOUT restarting anything and starts with fewer humans on purpose: that test is INCOMPLETE.
 *
 * Skips itself without WAHALA_TS_E2E_URL (it needs the stack that `npm run test:control-centre-e2e`, scripts/control-centre-e2e.mjs, starts).
 * Real browsers, simulated Cloudflare (the tunnel stand-in): NOT physical phones and NOT the real Cloudflare network.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { expect, request, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';

const BASE = process.env.WAHALA_TS_E2E_URL ?? '';
const PANEL = process.env.WAHALA_TS_E2E_PANEL ?? ''; // http://127.0.0.1:<port>/?k=<token>
const Q = '?debug&q=veryLow&seed=7&noattract&online';
const who = (k: 'A' | 'B') => ({
  gate: process.env[`WAHALA_TS_E2E_GATE_${k}`] ?? '',
  invite: process.env[`WAHALA_TS_E2E_INVITE_${k}`] ?? '',
  cf: process.env[`WAHALA_TS_E2E_CF_${k}`] ?? '',
});
const SHOTS = process.env.WAHALA_TS_E2E_SHOTS ?? '';

test.skip(!BASE || !PANEL, 'needs the control-centre stack: npm run test:control-centre-e2e');
test.use({ actionTimeout: 60_000 });

async function enter(page: Page, k: 'A' | 'B'): Promise<void> {
  const w = who(k);
  if (w.cf) {
    const r = await page.request.get(`${BASE}__cf-access/verify?email=${encodeURIComponent(w.cf)}`);
    expect(r.status(), 'the email check lets an allowed address in').toBe(200);
  }
  const r = await page.goto(`${BASE}__enter?k=${w.gate}`);
  expect(r?.status(), 'the private link opens the door').toBeLessThan(400);
  await page.goto(`${BASE}${Q}`);
  await page.getByTestId('home-rumble-online').click({ timeout: 180_000 });
  await expect(page.getByTestId('pf-invite')).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('pf-invite-code').fill(w.invite);
  await page.getByTestId('pf-invite-submit').click();
  await expect(page.getByTestId('pf-identity')).toBeVisible({ timeout: 60_000 });
}

async function inMatch(page: Page): Promise<void> {
  await expect(page.getByTestId('hud')).toBeVisible({ timeout: 300_000 });
  await expect(page.getByTestId('match-loading')).toHaveCount(0, { timeout: 300_000 });
  await expect
    .poll(async () => page.evaluate(() => (window as any).__WAHALA__.getState().match.phase), {
      timeout: 120_000,
    })
    .toBe('playing');
}

async function shot(p: Page, name: string): Promise<void> {
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }).catch(() => undefined);
}

test('founder-controlled test: join by ticket, strict start, two consecutive matches with a preset change, fewer humans is INCOMPLETE', async ({
  browser,
}) => {
  test.setTimeout(2_400_000);
  const panelUrl = new URL(PANEL);
  const token = panelUrl.searchParams.get('k') ?? '';
  const api: APIRequestContext = await request.newContext({
    baseURL: panelUrl.origin,
    extraHTTPHeaders: { cookie: `wahala_panel=${token}`, 'x-wahala-panel': '1' },
  });
  const state = async (): Promise<any> => (await (await api.get('/api/state')).json()) as any;
  const post = async (path: string, data: unknown = {}) => {
    const r = await api.post(path, { data });
    return { status: r.status(), json: (await r.json()) as any };
  };

  // the panel itself, as the founder sees it (real data)
  const ctxP = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  const panel = await ctxP.newPage();
  await panel.goto(PANEL);
  await expect(panel.locator('body')).toContainText('Control Centre', { timeout: 30_000 });

  // ---- 1. the founder opens the 2-human test; nobody has joined yet, so the strict start is refused
  let r = await post('/api/session', { preset: 'connectivity', durationSec: 180 });
  expect([200, 201]).toContain(r.status);
  expect(r.json.session.config).toMatchObject({ humans: 2, bots: 30, evidence: 'real' });
  r = await post('/api/session/start', {});
  expect(r.status, 'start with nobody there is refused').toBe(409);
  expect(r.json.decision.refusal).toBe('no_humans');
  await shot(panel, 'real-01-open-empty');

  // ---- 2. two real browsers join through their own tickets (no room code is typed anywhere)
  const ctxA = await browser.newContext({ viewport: { width: 1100, height: 760 } });
  const ctxB = await browser.newContext({ viewport: { width: 1100, height: 760 } });
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  await Promise.all([enter(a, 'A'), enter(b, 'B')]);
  for (const p of [a, b]) {
    await expect(
      p.getByTestId('pf-test-card'),
      'the test is offered to a signed-in invited player',
    ).toBeVisible({
      timeout: 60_000,
    });
    await p.getByTestId('pf-join-test').click();
    await expect(p.getByTestId('ro-test-banner')).toBeVisible({ timeout: 60_000 });
    await expect(p.getByTestId('ro-start'), 'a player has no Start in a controlled test').toHaveCount(0);
    await expect(p.getByTestId('ro-room-code'), 'the room code is not shown').toBeHidden();
  }
  await expect(a.getByTestId('ro-test-banner')).toContainText('Connectivity Test');
  // opt-in performance details: A ticks the box, B does not
  await a.getByTestId('ro-telemetry').locator('input').check();
  await expect(b.getByTestId('ro-telemetry').locator('input')).not.toBeChecked();
  await shot(a, 'real-02-controlled-lobby-A');

  // ---- 3. strict start: both connected but not ready -> refused
  await expect.poll(async () => (await state()).session?.counts.connected, { timeout: 30_000 }).toBe(2);
  r = await post('/api/session/start', {});
  expect(r.status).toBe(409);
  expect(r.json.decision.refusal).toBe('not_ready');
  await a.getByTestId('ro-ready').click();
  await b.getByTestId('ro-ready').click();
  await expect.poll(async () => (await state()).session?.counts.ready, { timeout: 30_000 }).toBe(2);
  await shot(panel, 'real-03-ready-to-start');
  r = await post('/api/session/start', {});
  expect(r.status, JSON.stringify(r.json)).toBe(200);

  // ---- 4. match one plays
  await Promise.all([inMatch(a), inMatch(b)]);
  // opt-in telemetry reaches the founder: A shared, B did not
  await expect
    .poll(async () => ((await state()).session?.members ?? []).filter((m: any) => m.telemetry).length, {
      timeout: 120_000,
    })
    .toBe(1);
  const mid = await state();
  expect(mid.session.running.humansAtStart).toBe(2);
  expect(mid.session.running.botsAtStart).toBe(30);
  await shot(panel, 'real-04-playing');
  await Promise.all([
    expect(a.getByTestId('ro-results')).toBeVisible({ timeout: 480_000 }),
    expect(b.getByTestId('ro-results')).toBeVisible({ timeout: 480_000 }),
  ]);
  await shot(panel, 'real-05-results');

  // ---- 5. back to the lobby of the SAME room (no restart), the first report is filed
  r = await post('/api/session/lobby', {});
  expect(r.status).toBe(200);
  await Promise.all([
    expect(a.getByTestId('ro-room')).toHaveAttribute('data-phase', 'lobby', { timeout: 60_000 }),
    expect(b.getByTestId('ro-room')).toHaveAttribute('data-phase', 'lobby', { timeout: 60_000 }),
  ]);
  await expect
    .poll(async () => ((await state()).history as any[]).filter((h) => h.final).length, { timeout: 60_000 })
    .toBe(1);
  const first = (await state()).history[0];
  expect(first.evidence).toBe('real');
  expect(first.targetHumans).toBe(2);
  expect(first.humansAtStart).toBe(2);
  expect(first.peakHumans).toBe(2);
  console.log(`REPORT1 ${JSON.stringify({ verdict: first.verdict, ...first })}`);

  // ---- 6. NEXT capacity from the same panel, nothing restarted: the 4-human preset with only 2 people here
  r = await post('/api/session', { preset: 'gameplay' });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  expect(r.json.session.config).toMatchObject({ humans: 4, bots: 28 });
  await expect(a.getByTestId('ro-test-banner')).toContainText('Gameplay Test', { timeout: 30_000 });
  await a.getByTestId('ro-ready').click();
  await b.getByTestId('ro-ready').click();
  await expect.poll(async () => (await state()).session?.counts.ready, { timeout: 30_000 }).toBe(2);
  r = await post('/api/session/start', {});
  expect(r.status, 'no silent start with fewer humans than the target').toBe(409);
  expect(r.json.decision.refusal).toBe('waiting_for_humans');
  r = await post('/api/session/start', { allowFewer: true });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  await Promise.all([inMatch(a), inMatch(b)]);
  const m2 = (await state()).session.running;
  expect(m2).toMatchObject({ targetHumans: 4, humansAtStart: 2, botsAtStart: 30, belowTarget: true });
  expect(m2.startOverride.allowFewer).toBe(true);
  await Promise.all([
    expect(a.getByTestId('ro-results')).toBeVisible({ timeout: 480_000 }),
    expect(b.getByTestId('ro-results')).toBeVisible({ timeout: 480_000 }),
  ]);
  r = await post('/api/session/lobby', {});
  expect(r.status).toBe(200);
  await expect
    .poll(async () => ((await state()).history as any[]).filter((h) => h.final).length, { timeout: 60_000 })
    .toBe(2);
  const second = (await state()).history[0];
  expect(second.verdict, 'fewer humans than the target is INCOMPLETE even though the match completed').toBe(
    'INCOMPLETE',
  );
  expect(second.completed).toBe(true);
  console.log(`REPORT2 ${JSON.stringify(second)}`);
  await shot(panel, 'real-06-reports');

  // ---- 7. close the test: both players are told, the room is gone, the platform offers no ticket any more
  r = await post('/api/session/close', {});
  expect(r.status).toBe(200);
  await expect.poll(async () => (await state()).session, { timeout: 30_000 }).toBeNull();
  await ctxA.close();
  await ctxB.close();
  await ctxP.close();
});
