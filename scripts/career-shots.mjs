#!/usr/bin/env node
/**
 * Career Stage B screenshots from the REAL stack (docs/CAREER_STAGE_B.md section "Screenshots"): the real player platform (in-memory
 * Postgres engine), the real platform-enabled client build in a real browser, and match reports signed with the real HMAC secret
 * (standing in for the match server, which cannot be driven to a full 32-fighter match from a script). Nothing here writes XP, a
 * level or an unlock except through the platform's own signed-report path.
 *
 *   PLATFORM=http://127.0.0.1:4601 PAGE=http://127.0.0.1:4173/wahala-game/ SECRET=<48 chars> OUT=docs/screenshots/career-stage-b \
 *     node scripts/career-shots.mjs
 */
import { createHmac, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const PLATFORM = process.env.PLATFORM ?? 'http://127.0.0.1:4601';
const PAGE = process.env.PAGE ?? 'http://127.0.0.1:4173/wahala-game/';
const SECRET = process.env.SECRET ?? '';
const OUT = process.env.OUT ?? 'docs/screenshots/career-stage-b';
mkdirSync(OUT, { recursive: true });

const j = async (method, path, body, token) => {
  const r = await fetch(PLATFORM + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
};
const guest = async (nickname) => {
  const r = await j('POST', '/v1/auth/guest', { nickname });
  if (r.status >= 300) throw new Error(`guest ${nickname}: ${r.status} ${JSON.stringify(r.body)}`);
  return { id: r.body.profile.id, name: nickname, tokens: r.body.tokens };
};
const internal = async (path, body) => {
  const raw = JSON.stringify(body);
  const ts = Date.now();
  const sig = createHmac('sha256', SECRET).update(`${ts}.POST.${path}.${raw}`).digest('hex');
  const r = await fetch(PLATFORM + path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-wahala-timestamp': String(ts),
      'x-wahala-signature': sig,
    },
    body: raw,
  });
  if (r.status >= 300) throw new Error(`${path}: ${r.status} ${await r.text()}`);
};

/** One public match between two real accounts (a quick-play ticket each, then the signed started / finished reports). */
async function publicMatch(a, b, aWins, opts = {}) {
  for (const p of [a, b]) {
    const t = await j('POST', '/v1/quick-play/ticket', undefined, p.tokens.accessToken);
    if (t.status >= 300) throw new Error(`quick ticket: ${t.status}`);
  }
  const matchId = `${opts.room ?? 'PUBLIC'}-${randomUUID().slice(0, 4).replace(/-/g, '')}:${randomUUID().slice(0, 8)}`;
  const now = Date.now();
  const participants = [a, b].map((p, i) => ({ seat: i, playerId: p.id, name: p.name, isBot: false }));
  const common = {
    matchId,
    game: 'deathmatch',
    arenaId: 'rumbleOshodi',
    seats: 32,
    source: opts.source ?? 'public',
    startedAt: new Date(now - 200_000).toISOString(),
    participants,
  };
  const m = (i) => ({
    botKills: 0,
    botDeaths: 0,
    botAssists: 0,
    controlledByBotAtEnd: false,
    autopilotSeconds: 0,
    absentSeconds: 0,
    activeSeconds: 120,
    drops: 0,
    seat: i,
  });
  await internal('/internal/v1/matches/started', common);
  await internal('/internal/v1/matches/finished', {
    ...common,
    endedAt: new Date(now).toISOString(),
    durationSec: 200,
    winnerSeat: aWins ? 0 : 1,
    results: [0, 1].map((i) => ({
      placement: (aWins ? i : 1 - i) + 1,
      kills: 3,
      deaths: 2,
      assists: 0,
      ...m(i),
    })),
  });
  return matchId;
}

/** One human with bots: practice. */
async function practiceMatch(a) {
  const t = await j('POST', '/v1/quick-play/ticket', undefined, a.tokens.accessToken);
  if (t.status >= 300) throw new Error('quick ticket');
  const matchId = `PRACTICE-${randomUUID().slice(0, 4)}:${randomUUID().slice(0, 8)}`;
  const now = Date.now();
  const participants = [
    { seat: 0, playerId: a.id, name: a.name, isBot: false },
    { seat: 1, name: 'BOT 1', isBot: true },
  ];
  const common = {
    matchId,
    game: 'deathmatch',
    arenaId: 'rumbleOshodi',
    seats: 32,
    source: 'public',
    startedAt: new Date(now - 200_000).toISOString(),
    participants,
  };
  await internal('/internal/v1/matches/started', common);
  await internal('/internal/v1/matches/finished', {
    ...common,
    endedAt: new Date(now).toISOString(),
    durationSec: 200,
    winnerSeat: 0,
    results: [
      {
        seat: 0,
        placement: 1,
        kills: 5,
        deaths: 1,
        assists: 0,
        botKills: 0,
        botDeaths: 0,
        botAssists: 0,
        controlledByBotAtEnd: false,
        autopilotSeconds: 0,
        absentSeconds: 0,
        activeSeconds: 150,
        drops: 0,
      },
      { seat: 1, placement: 2, kills: 1, deaths: 5, assists: 0 },
    ],
  });
  return matchId;
}

const me = await guest(`Tunde${randomUUID().slice(0, 3)}`);
const rival = await guest(`Kemi${randomUUID().slice(0, 3)}`);

const browser = await chromium.launch(
  process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM, args: ['--no-sandbox'] } : {},
);
const ctx = await browser.newContext({ viewport: { width: 1100, height: 1750 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const session = JSON.stringify({ v: 1, ...me.tokens });
await ctx.addInitScript((s) => localStorage.setItem('wahala.platform.v1', s), session);
page.on('pageerror', (e) => console.log('pageerror', e.message));

async function openCareer() {
  await page.goto(`${PAGE}?debug&q=low&seed=7&noattract&online`);
  await page.getByTestId('home-rumble-online').click({ timeout: 120_000 });
  await page.getByTestId('pf-tab-career').click();
  await page.getByTestId('cr-panel').waitFor();
  await page.waitForTimeout(400);
}
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });

// 1. a brand-new player: Level 1, nothing unlocked, the next unlock named
await openCareer();
await shot('01-career-new-player');

// 2. real matches until Level 3 (a win pays 100, a loss 50): 2 wins + a loss = 250 XP
await publicMatch(me, rival, true);
await publicMatch(me, rival, false);
await openCareer();
await shot('02-career-after-two-matches');
await publicMatch(me, rival, true);
const careerNow = (await j('GET', '/v1/me/career', undefined, me.tokens.accessToken)).body.career;
console.log(
  'after 3 matches: level',
  careerNow.level,
  'xp',
  careerNow.xp,
  'banners',
  careerNow.banners.map((b) => `${b.id}:${b.owned}`).join(' '),
);
await openCareer();
await shot('03-career-banner-unlocked');

// 3. equip it through the real UI
await page.getByTestId('cr-equip').first().click();
await page.getByTestId('cr-unequip').waitFor();
await page.waitForTimeout(300);
await shot('04-career-banner-equipped');

// 4. Level 5: the second, distinct banner
// (new opponents: the SAME opponent more than 3 times in a day pays a reduced rate, which the platform really applies)
for (let i = 0; i < 3; i++) await publicMatch(me, await guest(`Rival${i}${randomUUID().slice(0, 3)}`), true);
const c5 = (await j('GET', '/v1/me/career', undefined, me.tokens.accessToken)).body.career;
console.log('after 6 matches: level', c5.level, 'xp', c5.xp);
await openCareer();
await page.getByTestId('cr-equip').first().click();
await page.getByTestId('cr-unequip').waitFor();
await page.waitForTimeout(300);
await shot('05-career-second-banner');

// ---- the post-match panel (a fresh player; the room is the game's own scripted test session, the platform side is real) ----
// `?fakeonline` stands in for the match server's room (it cannot play a full 32-fighter match from a script) and emits the results
// message with a room reference; the career panel then asks the REAL platform about that reference.
const me2 = await guest(`Ada${randomUUID().slice(0, 3)}`);
const ctx2 = await browser.newContext({ viewport: { width: 1100, height: 1500 }, deviceScaleFactor: 1 });
await ctx2.addInitScript(
  (s) => localStorage.setItem('wahala.platform.v1', s),
  JSON.stringify({ v: 1, ...me2.tokens }),
);
const p2 = await ctx2.newPage();
p2.on('pageerror', (e) => console.log('pageerror', e.message));
async function toResults(ref) {
  await p2.goto(`${PAGE}?debug&q=low&seed=7&noattract&online&fakeonline`);
  await p2.getByTestId('home-rumble-online').click({ timeout: 120_000 });
  await p2.getByTestId('ro-create').click();
  await p2.getByTestId('ro-room-code').waitFor();
  await p2.getByTestId('ro-ready').click();
  await p2.getByTestId('ro-start').click();
  await p2.getByTestId('ro-results').waitFor({ timeout: 60_000 }); // the scripted room plays its match and ends it
  await p2.evaluate((r) => window.__WAHALA_FAKE_ONLINE__.results({ matchId: r }), ref);
}
// The scripted room has no real 3D match behind it, so the game's "match did not start" overlay sits on top of the results panel:
// remove just that overlay (a fake-room artefact; a real match has none) so the career panel can be shown and clicked.
const clearFakeOverlay = () =>
  p2.evaluate(() => document.querySelectorAll('[data-testid=match-loading]').forEach((e) => e.remove()));
const refOf = (id) => id.split(':')[0];
const shot2 = (name) => p2.screenshot({ path: `${OUT}/${name}.png` });

// two earlier matches (150 XP, Level 2), then the match that crosses Level 3
const opp = await guest(`Opp${randomUUID().slice(0, 3)}`);
await publicMatch(me2, opp, true);
await publicMatch(me2, opp, false);
const third = await publicMatch(me2, opp, true);
await toResults(refOf(third));
await p2.getByTestId('cr-unlocked').waitFor({ timeout: 60_000 });
await clearFakeOverlay();
await p2.getByTestId('cr-result').scrollIntoViewIfNeeded();
await shot2('06-results-level-up-and-unlock');
await p2.getByTestId('cr-equip-now').click();
await p2.getByText('Equipped', { exact: true }).waitFor();
await p2.waitForTimeout(300);
await shot2('07-results-banner-equipped');

// a practice match: one human with bots pays nothing and says so
const practice = await practiceMatch(me2);
await toResults(refOf(practice));
await p2.getByTestId('cr-no-xp').waitFor({ timeout: 60_000 });
await clearFakeOverlay();
await p2.getByTestId('cr-result').scrollIntoViewIfNeeded();
await shot2('08-results-practice-no-xp');

await browser.close();
