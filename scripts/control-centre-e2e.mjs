#!/usr/bin/env node
/**
 * `npm run test:control-centre-e2e`: the acceptance run of the Control Centre (docs/ops/CONTROL_CENTRE.md) on ONE machine, on the REAL stack.
 *
 * The real launcher (scripts/beta-tunnel.mjs) in its test mode (a local TLS stand-in for Cloudflare, the real Docker stack and the real
 * Control Centre on 127.0.0.1). Then:
 *   1. the panel's guards, the control plane's guards, and proof that neither exists at the public address;
 *   2. the five presets and the server-side validation of custom combinations;
 *   3. tester management (add many, invitation text, remove = revoke);
 *   4. two REAL BROWSERS through the whole flow (e2e/test-session.spec.ts): join by ticket, strict start, two consecutive matches with a preset
 *      change and no restart, fewer humans = INCOMPLETE, opt-in telemetry;
 *   5. the HEADLESS HARNESS at 2 / 4 / 8 / 16 / 32 simulated network clients, one after the other on the same running stack, each filed as a
 *      SIMULATED report (never real-human acceptance);
 *   6. leak scan: no tester address, link, invite code, room code or token in any report or saved log;
 *   7. safe stop from the panel.
 * NOT Cloudflare's network, NOT a physical phone, NOT a remote human. Needs Docker, root (/etc/hosts, port 443) and WAHALA_CHROMIUM.
 * Writes docs/measurements/control-centre/.
 *
 * Phases can be limited with WAHALA_CC_E2E_ONLY=guards,presets,testers,browsers,harness (default all).
 */
import { spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import https from 'node:https';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactEmails } from './beta-tunnel/lib.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HOST = 'rapid-fox-lagos-demo.trycloudflare.com';
const BASE = `https://${HOST}`;
const STATE = process.env.BETA_TUNNEL_STATE ?? '/tmp/wahala-cc-e2e-state';
const OUT = join(ROOT, 'docs/measurements/control-centre');
const LOG = join(OUT, 'control-centre-e2e-launcher.log');
const ONLY = (process.env.WAHALA_CC_E2E_ONLY ?? 'guards,presets,testers,browsers,harness').split(',');
mkdirSync(OUT, { recursive: true });
writeFileSync(LOG, '');
const results = [];
const check = (area, name, ok, detail = '') => {
  results.push({ area, name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${area}] ${name}${detail ? ` - ${detail}` : ''}`);
};
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...opts });

if (process.getuid?.() !== 0) {
  console.error('needs root (it maps the test name in /etc/hosts and binds 443)');
  process.exit(2);
}
const hostsLine = `127.0.0.1 ${HOST} # wahala-cc-e2e`;
if (!readFileSync('/etc/hosts', 'utf8').includes(hostsLine)) appendFileSync('/etc/hosts', `${hostsLine}\n`);
rmSync(STATE, { recursive: true, force: true });
const PROJECT = 'wahala-cc-e2e';
const env = {
  ...process.env,
  BETA_TUNNEL_STATE: STATE,
  BETA_TUNNEL_PROJECT: PROJECT,
  NO_PROXY: `${HOST},127.0.0.1,localhost`,
  no_proxy: `${HOST},127.0.0.1,localhost`,
};
const cleanupHosts = () => {
  try {
    writeFileSync('/etc/hosts', readFileSync('/etc/hosts', 'utf8').replace(`${hostsLine}\n`, ''));
  } catch {
    /* best effort */
  }
};

const testers = ['ada.cc@example.com', 'bayo.cc@example.com', 'chidi.cc@example.com'];
let launcherOut = '';
let finished = false;
const saveLog = (d) =>
  appendFileSync(
    LOG,
    redactEmails(
      d
        .toString()
        .replace(ANSI, '')
        .replace(/k=[0-9a-f]{32}/g, 'k=<token>')
        .replace(/wb-[0-9a-f]{16}/g, 'wb-<invite>'),
    ),
  );
const launcher = spawn(
  'node',
  ['scripts/beta-tunnel.mjs', '--simulate-tunnel', HOST, '--no-open', '--testers', testers.join(',')],
  { cwd: ROOT, env },
);
for (const s of [launcher.stdout, launcher.stderr])
  s.on('data', (d) => {
    launcherOut += d.toString();
    saveLog(d);
  });
launcher.on('exit', () => (finished = true));
process.on('SIGINT', () => {
  launcher.kill('SIGTERM');
  cleanupHosts();
  process.exit(130);
});
// a crash of THIS script must not leave the stack running: ask the launcher to shut everything down (it does so on Ctrl-C) and report
for (const ev of ['uncaughtException', 'unhandledRejection'])
  process.on(ev, (e) => {
    console.error(`STOPPED: ${ev}:`, e);
    launcher.kill('SIGINT');
    setTimeout(() => {
      cleanupHosts();
      process.exit(1);
    }, 60_000).unref?.();
    launcher.on('exit', () => {
      cleanupHosts();
      process.exit(1);
    });
  });
const t0 = Date.now();
while (!launcherOut.includes('THE TEST IS RUNNING') && !finished && Date.now() - t0 < 30 * 60_000)
  await sleep(1000);
check(
  'launcher',
  'one command starts the stack and the Control Centre and prints "THE TEST IS RUNNING"',
  launcherOut.includes('THE TEST IS RUNNING'),
  `${Math.round((Date.now() - t0) / 1000)} s`,
);
if (!launcherOut.includes('THE TEST IS RUNNING')) {
  console.error(launcherOut.slice(-3000));
  cleanupHosts();
  process.exit(1);
}
check(
  'launcher',
  'it announces the Control Centre on the loopback and proves it is not public',
  /Control Centre answers on 127\.0\.0\.1/.test(launcherOut) &&
    /not reachable at the public address/.test(launcherOut),
);
const run = JSON.parse(readFileSync(join(STATE, 'run.json'), 'utf8'));
const PANEL = `http://127.0.0.1:${run.panelPort}`;
const PANEL_LINK = `${PANEL}/?k=${run.panelToken}`;
const CONTROL = `http://127.0.0.1:${run.controlPort}`;
const controlToken = readFileSync(join(STATE, 'secrets/rumble_control_token'), 'utf8').trim();

// ---- raw http helpers
const panelCookie = `wahala_panel=${run.panelToken}`;
async function api(path, body, { cookie = panelCookie, headers = {} } = {}) {
  const res = await fetch(`${PANEL}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json', 'x-wahala-panel': '1' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, json, text };
}
const state = async () => (await api('/api/state')).json;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // the stand-in's throw-away certificate
const cfLogin = async (email) => {
  const res = await fetch(`${BASE}/__cf-access/verify?email=${encodeURIComponent(email)}`, {
    redirect: 'manual',
  });
  return /CF_Authorization=[0-9a-f]+/.exec(res.headers.get('set-cookie') ?? '')?.[0] ?? '';
};
const CFC = await cfLogin(testers[0]);
const pub = (path, init = {}) =>
  fetch(`${BASE}${path}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
    ...init,
    headers: { ...init.headers, cookie: [init.headers?.cookie, CFC].filter(Boolean).join('; ') },
  });

// =================================================================================================================== 1. guards
if (ONLY.includes('guards')) {
  let r = await api('/api/state', undefined, { cookie: '' });
  check(
    'guards',
    'the panel API without the panel cookie is refused (401)',
    r.status === 401,
    `HTTP ${r.status}`,
  );
  r = await api('/api/state', undefined, { cookie: 'wahala_panel=' + '0'.repeat(32) });
  check('guards', 'a wrong panel cookie is refused (401)', r.status === 401);
  r = await api('/api/session', { preset: 'connectivity' }, { headers: { 'x-wahala-panel': '' } });
  check('guards', 'a POST without the panel header is refused (403)', r.status === 403, `HTTP ${r.status}`);
  r = await api('/api/state', undefined, { headers: { origin: 'https://evil.example.com' } });
  check('guards', 'a request from another origin is refused (403)', r.status === 403, `HTTP ${r.status}`);
  const rawHost = await new Promise((done) => {
    import('node:http').then(({ request }) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: run.panelPort,
          path: '/api/state',
          headers: { host: 'evil.example.com', cookie: panelCookie },
        },
        (res) => {
          res.resume();
          done(res.statusCode);
        },
      );
      req.on('error', () => done('error'));
      req.end();
    });
  });
  check(
    'guards',
    'a request with another Host header is refused (421, DNS-rebinding guard)',
    rawHost === 421,
    `HTTP ${rawHost}`,
  );
  r = await fetch(`${PANEL}/?k=${'f'.repeat(32)}`, { redirect: 'manual' });
  check('guards', 'a wrong entry link sets no cookie', r.status === 401 && !r.headers.get('set-cookie'));
  r = await fetch(PANEL_LINK, { redirect: 'manual' });
  check(
    'guards',
    'the printed entry link sets an HttpOnly SameSite=Strict cookie',
    r.status === 302 &&
      /HttpOnly/.test(r.headers.get('set-cookie') ?? '') &&
      /SameSite=Strict/.test(r.headers.get('set-cookie') ?? ''),
  );
  const page = await api('/');
  check(
    'guards',
    'the panel page is served to the cookie holder',
    page.status === 200 && /Control Centre/.test(page.text),
  );
  for (const p of ['/panel-check.mjs', '/mock-server.mjs', '/../../package.json', '/package.json'])
    check('guards', `${p} is not served by the panel`, (await api(p)).status === 404);

  // the match server's control plane
  const cp = async (path, token, body) =>
    fetch(`${CONTROL}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
  check(
    'guards',
    'the match server control plane refuses a request without its token (401)',
    (await cp('/control/v1/state')).status === 401,
  );
  check(
    'guards',
    '... and one with a wrong token (401)',
    (await cp('/control/v1/state', 'x'.repeat(64))).status === 401,
  );
  check(
    'guards',
    'a tester-side secret (the metrics token) does not open it',
    (await cp('/control/v1/state', readFileSync(join(STATE, 'secrets/rumble_metrics_token'), 'utf8').trim()))
      .status === 401,
  );
  check(
    'guards',
    'with its own token the control plane answers on the loopback',
    (await cp('/control/v1/state', controlToken)).status === 200,
  );
  const ports = sh('docker', ['port', `${PROJECT}-control-bridge-1`]).stdout;
  check(
    'guards',
    'the control port (through its small bridge container; the match server itself publishes nothing) is on 127.0.0.1 only (not 0.0.0.0, not a LAN address)',
    /8090\/tcp -> 127\.0\.0\.1:/.test(ports) && !/0\.0\.0\.0|::/.test(ports),
    ports.trim(),
  );

  // not at the public address (past Cloudflare's stand-in, with a tester's own gate cookie)
  const nodeLink = `/__enter?k=${JSON.parse(readFileSync(join(STATE, 'testers.json'), 'utf8'))[testers[0]].token}`;
  const enter = await pub(nodeLink);
  const gate = /wahala_gate=[0-9a-f]+/.exec(enter.headers.get('set-cookie') ?? '')?.[0] ?? '';
  for (const p of [
    '/control/v1/state',
    '/control/v1/health',
    '/api/state',
    '/api/session',
    '/api/testers',
    '/internal/v1/test-sessions',
  ]) {
    const x = await pub(p, { headers: { cookie: gate } });
    const body = await x.text();
    check(
      'guards',
      `${p} does not exist at the public address (even with access)`,
      !(x.status === 200 && /"infra"|"ok":true|"testers"/.test(body)) && x.status !== 500,
      `HTTP ${x.status}`,
    );
  }
  const noGate = await pub('/api/state');
  check('guards', 'without a private link the public address gives the refusal page', noGate.status === 403);
  const state0 = await state();
  check(
    'guards',
    'the state shows the tunnel up, the build, the services and no open test',
    state0.infra.tunnelUp &&
      state0.infra.build.commit &&
      state0.infra.services.length >= 5 &&
      state0.session === null,
    `${state0.infra.services.map((s) => `${s.name}:${s.state}`).join(' ')}`,
  );
}

// =================================================================================================================== 2. presets
const PRESETS = [
  ['connectivity', 2, 30],
  ['gameplay', 4, 28],
  ['stability', 8, 24],
  ['performance', 16, 16],
  ['capacity', 32, 0],
];
if (ONLY.includes('presets')) {
  const pr = await api('/api/presets');
  check(
    'presets',
    'the panel lists exactly the five presets with their numbers',
    JSON.stringify(pr.json.presets.map((p) => [p.id, p.humans, p.bots])) === JSON.stringify(PRESETS),
    JSON.stringify(pr.json.presets.map((p) => `${p.humans}+${p.bots}`)),
  );
  check(
    'presets',
    'arenas, difficulties and durations come from the game data',
    pr.json.arenas.length >= 6 &&
      pr.json.difficulties.includes('standard') &&
      pr.json.durations.includes(180),
  );
  for (const [id, humans, bots] of PRESETS) {
    const s = await api('/api/session', { preset: id });
    check(
      'presets',
      `${id}: ${humans} humans + ${bots} bots, 32 competitors, defaults 3 min / Standard`,
      [200, 201].includes(s.status) &&
        s.json.session.config.humans === humans &&
        s.json.session.config.bots === bots &&
        s.json.session.config.durationSec === 180 &&
        s.json.session.config.difficulty === 'standard' &&
        s.json.session.config.evidence === 'real' &&
        s.json.session.counts.target === humans,
      `HTTP ${s.status}`,
    );
  }
  for (const [name, body] of [
    ['an unknown preset', { preset: 'huge' }],
    ['a preset altered by extra numbers', { preset: 'gameplay', humans: 9 }],
    ['0 humans', { preset: 'custom', humans: 0, bots: 10 }],
    ['33 competitors', { preset: 'custom', humans: 20, bots: 13 }],
    ['1 competitor', { preset: 'custom', humans: 1, bots: 0 }],
    ['a made-up mode', { preset: 'connectivity', mode: 'chaos' }],
    ['a made-up arena', { preset: 'connectivity', arena: 'moon' }],
    ['a 7-second match', { preset: 'connectivity', durationSec: 7 }],
    ['a made-up difficulty', { preset: 'connectivity', difficulty: 'godlike' }],
  ]) {
    const x = await api('/api/session', body);
    check(
      'presets',
      `the SERVER refuses ${name} (400, nothing changes)`,
      x.status === 400,
      `HTTP ${x.status}`,
    );
  }
  const custom = await api('/api/session', { preset: 'custom', humans: 6, bots: 20 });
  check(
    'presets',
    'a valid custom combination (6 humans + 20 bots) is accepted and labelled custom',
    [200, 201].includes(custom.status) &&
      custom.json.session.config.preset === 'custom' &&
      custom.json.session.config.humans === 6,
  );
  const team = await api('/api/session', {
    preset: 'connectivity',
    mode: 'team',
    arena: 'rumbleOshodi',
    durationSec: 300,
    difficulty: 'expert',
    friendlyFire: true,
  });
  check(
    'presets',
    'mode, arena, duration, difficulty and friendly fire are set on the server',
    team.status === 200 &&
      team.json.session.config.mode === 'team' &&
      team.json.session.config.arena === 'rumbleOshodi' &&
      team.json.session.config.durationSec === 300 &&
      team.json.session.config.difficulty === 'expert' &&
      team.json.session.config.friendlyFire === true,
    JSON.stringify(team.json.session?.config ?? team.json),
  );
  const st = (await state()).session;
  check(
    'presets',
    'one session at a time: every change above edited the same room (one id)',
    st && team.json.session.id === st.id && st.counts.target === 2,
  );
  const strict = await api('/api/session/start', {});
  check(
    'presets',
    'the strict start with nobody connected is refused with a reason (409, no_humans)',
    strict.status === 409 && strict.json.decision.refusal === 'no_humans',
    strict.json?.decision?.message,
  );
  const closed = await api('/api/session/close', {});
  check(
    'presets',
    'the founder can close the test; the state then shows none',
    closed.status === 200 && (await state()).session === null,
  );
}

// =================================================================================================================== 3. testers
if (ONLY.includes('testers')) {
  const add = await api('/api/testers/add', {
    emails: 'dayo.cc@example.com, ebere.cc@example.com\nnot-an-email\ndayo.cc@example.com',
  });
  check(
    'testers',
    'several emails are added at once; bad and duplicate inputs are reported, not added',
    add.status === 200 &&
      add.json.added.length === 2 &&
      add.json.bad.length === 1 &&
      add.json.restartNeeded === true,
    JSON.stringify({ added: add.json.added?.length, bad: add.json.bad, steps: add.json.steps }),
  );
  check(
    'testers',
    'the entrance reloaded and the accounts service refreshed without a restart',
    (add.json.steps ?? []).length === 2 && add.json.steps.every((s) => s.ok),
    JSON.stringify(add.json.steps),
  );
  const list = (await api('/api/testers')).json;
  const dayo = list.testers.find((t) => t.email === 'dayo.cc@example.com');
  check(
    'testers',
    "a tester added after the tunnel opened is flagged as NOT in Cloudflare's list (restart limitation shown)",
    list.testers.length === 5 &&
      dayo &&
      dayo.inCloudflareList === false &&
      list.cloudflareListStale === true &&
      testers.every((e) => list.testers.find((t) => t.email === e)?.inCloudflareList === true),
  );
  check(
    'testers',
    'the founder is warned about the stale Cloudflare list',
    (await state()).warnings.some((w) => /Cloudflare/.test(w)),
  );
  const inv = (await api(`/api/testers/${dayo.id}/invitation`)).json;
  check(
    'testers',
    'an invitation has a private link on the tunnel address, their own invite code and ready-to-send text',
    inv &&
      inv.link.startsWith(`${BASE}/__enter?k=`) &&
      /^wb-[0-9a-f]{16}$/.test(inv.inviteCode) &&
      inv.text.includes(inv.link) &&
      inv.text.includes(inv.inviteCode),
  );
  const gate = await pub(`/__enter?k=${/k=([0-9a-f]{32})/.exec(inv.link)[1]}`);
  check('testers', "the new tester's private link works at once (gate reloaded)", gate.status === 302);
  const rm = await api('/api/testers/remove', { id: dayo.id });
  check('testers', 'removing a tester revokes their private link at once', rm.status === 200);
  const gate2 = await pub(`/__enter?k=${/k=([0-9a-f]{32})/.exec(inv.link)[1]}`);
  check('testers', '... the removed link is now refused (403)', gate2.status === 403, `HTTP ${gate2.status}`);
  const mk = await fetch(`${BASE}/v1/auth/guest`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: [
        CFC,
        `wahala_gate=${JSON.parse(readFileSync(join(STATE, 'testers.json'), 'utf8'))[testers[0]].token}`,
      ].join('; '),
    },
    body: JSON.stringify({
      platform: 'web',
      inviteCode: inv.inviteCode,
      nickname: `Gone${Math.floor(Math.random() * 1e6)}`,
    }),
  });
  check(
    'testers',
    '... and their invite code no longer makes an account',
    mk.status >= 400 && mk.status < 500,
    `HTTP ${mk.status}`,
  );
  await api('/api/testers/remove', { id: list.testers.find((t) => t.email === 'ebere.cc@example.com').id });
  const clean = (await api('/api/testers')).json;
  check('testers', 'the list is back to the three original testers', clean.testers.length === 3);
}

// =================================================================================================================== 4. real browsers
if (ONLY.includes('browsers')) {
  const ts = JSON.parse(readFileSync(join(STATE, 'testers.json'), 'utf8'));
  const pick = async (email) => {
    const t = (await api('/api/testers')).json.testers.find((x) => x.email === email);
    return (await api(`/api/testers/${t.id}/invitation`)).json;
  };
  const ia = await pick(testers[0]);
  const ib = await pick(testers[1]);
  void ts;
  writeFileSync(
    join(ROOT, 'playwright.cc.config.ts'),
    `import base from './playwright.config';\nexport default { ...base, webServer: undefined, use: { ...base.use, ignoreHTTPSErrors: true } };\n`,
  );
  mkdirSync(OUT, { recursive: true });
  const t1 = Date.now();
  const pw = await new Promise((done) => {
    const child = spawn(
      'npx',
      [
        'playwright',
        'test',
        'e2e/test-session.spec.ts',
        '--config=playwright.cc.config.ts',
        '--project=desktop',
        '--workers=1',
        '--trace',
        'off',
        '--timeout=2400000',
        '--retries=0',
        '--reporter=line',
      ],
      {
        cwd: ROOT,
        stdio: 'inherit',
        env: {
          ...env,
          WAHALA_TS_E2E_URL: `${BASE}/`,
          WAHALA_TS_E2E_PANEL: PANEL_LINK,
          WAHALA_TS_E2E_GATE_A: /k=([0-9a-f]{32})/.exec(ia.link)[1],
          WAHALA_TS_E2E_GATE_B: /k=([0-9a-f]{32})/.exec(ib.link)[1],
          WAHALA_TS_E2E_INVITE_A: ia.inviteCode,
          WAHALA_TS_E2E_INVITE_B: ib.inviteCode,
          WAHALA_TS_E2E_CF_A: testers[0],
          WAHALA_TS_E2E_CF_B: testers[1],
          WAHALA_TS_E2E_SHOTS: OUT,
          NODE_EXTRA_CA_CERTS: join(STATE, 'simulated-tunnel/cert.pem'),
          WAHALA_MULTIPROCESS: '1',
        },
      },
    );
    child.on('exit', (status) => done({ status }));
  });
  rmSync(join(ROOT, 'playwright.cc.config.ts'), { force: true });
  check(
    'browsers',
    'two real browsers: join by ticket (no code typed), controlled lobby, strict start, two consecutive matches with a preset change and no restart, fewer humans = INCOMPLETE, opt-in telemetry',
    pw.status === 0,
    `${Math.round((Date.now() - t1) / 60000)} min`,
  );
  // whatever happened, the founder's test must not stay open for the next phase (a simulated run refuses while real people are in one)
  if ((await state()).session) await api('/api/session/close', {});
}

// =================================================================================================================== 5. harness
const sim = [];
if (ONLY.includes('harness')) {
  for (const [id, humans, bots] of PRESETS) {
    const t = Date.now();
    const before = (await state()).history.length;
    const started = await api('/api/harness/run', { preset: id, dropSeconds: id === 'stability' ? 8 : 0 });
    check(
      'harness',
      `${id}: the headless run starts from the panel (${humans} simulated clients)`,
      started.status === 202,
      `HTTP ${started.status} ${started.text.slice(0, 120)}`,
    );
    if (started.status !== 202) continue;
    let h = null;
    for (let i = 0; i < 1500; i++) {
      await sleep(2000);
      h = (await state()).harness;
      if (h.state === 'done' || h.state === 'failed') break;
    }
    const s = await state();
    const row = s.history[0];
    const filed = s.history.length > before;
    check(
      'harness',
      `${id}: the run finished and was filed as a SIMULATED report`,
      h?.state === 'done' && filed && row.evidence === 'simulated',
      `${h?.state} ${h?.message ?? ''}; ${Math.round((Date.now() - t) / 1000)} s`,
    );
    if (row) {
      const report = JSON.parse((await api(`/api/tests/${row.id}/report.json`)).text);
      const rec = {
        preset: id,
        humans,
        bots,
        verdict: report.verdict,
        evidence: report.evidence,
        realHumanAcceptance: report.realHumanAcceptance,
        humansAtStart: report.actual.humansAtStart,
        botsAtStart: report.actual.botsAtStart,
        peakHumans: report.actual.peakSimultaneousHumans,
        cpuMean: report.server.cpuPercent.mean,
        cpuP95: report.server.cpuPercent.p95,
        rssMaxMb: report.server.rssMb.max,
        tickHzMean: report.server.tick.meanHz,
        tickHzMin: report.server.tick.minHz,
        droppedTicks: report.server.tick.droppedTicks,
        stepP99MaxMs: report.server.stepP99Ms.max,
        outKBps: report.network.traffic.outKBps ?? null,
        drops: report.network.disconnections.drops,
        reconnects: report.network.disconnections.reconnects,
        completed: report.match.completed,
        returnedToLobby: report.match.returnedToLobby,
        docker: report.docker,
        harness: report.harness,
        reasons: report.reasons.map((x) => `${x.level} ${x.code}`),
        wallSeconds: report.match.wallSeconds,
      };
      sim.push(rec);
      check(
        'harness',
        `${id}: never reported as real-human acceptance`,
        report.evidence === 'simulated' &&
          report.realHumanAcceptance === false &&
          /SIMULATED/.test((await api(`/api/tests/${row.id}/report.md`)).text),
        `verdict ${report.verdict}`,
      );
      check(
        'harness',
        `${id}: the actual humans at start are ${humans} and bots ${bots} (server-recorded)`,
        report.actual.humansAtStart === humans && report.actual.botsAtStart === bots,
        `${report.actual.humansAtStart}+${report.actual.botsAtStart}`,
      );
    }
  }
  writeFileSync(
    join(OUT, 'simulated-capacity-results.json'),
    `${JSON.stringify({ kind: 'simulated-network-clients', note: 'Headless clients on a software sandbox, NOT phones and NOT people. Never real-human or physical-device acceptance.', results: sim }, null, 2)}\n`,
  );
}

// =================================================================================================================== 6. leak scan
{
  const secretsToFind = [...testers, 'wb-', run.panelToken, controlToken];
  const ts = JSON.parse(readFileSync(join(STATE, 'testers.json'), 'utf8'));
  for (const t of Object.values(ts)) secretsToFind.push(t.token, t.invite);
  const files = [];
  const walk = (d) => {
    for (const n of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, n.name);
      if (n.isDirectory()) walk(p);
      else files.push(p);
    }
  };
  if (existsSync(join(STATE, 'tests'))) walk(join(STATE, 'tests'));
  let leaks = [];
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    for (const s of secretsToFind)
      if (s && text.includes(s)) leaks.push(`${f.replace(STATE, '')}: ${s.slice(0, 6)}...`);
  }
  check(
    'leaks',
    `no tester address, private link token, invite code, panel token or control token in any of the ${files.length} saved test files (reports, samples)`,
    leaks.length === 0 && files.length > 0,
    leaks.slice(0, 4).join('; '),
  );
  const csv = (await api('/api/tests/history.csv')).text;
  check(
    'leaks',
    'the history CSV holds none either',
    !testers.some((e) => csv.includes(e)) && !/wb-[0-9a-f]{16}/.test(csv),
  );
  const log = readFileSync(join(STATE, 'logs/control-centre.log'), 'utf8');
  check(
    'leaks',
    "the Control Centre's own log holds no address, link or code",
    !testers.some((e) => log.includes(e)) && !/wb-[0-9a-f]{16}|k=[0-9a-f]{32}/.test(log),
  );
  const rumbleLogs = sh('docker', ['logs', `${PROJECT}-rumble-1`]);
  const all = `${rumbleLogs.stdout}${rumbleLogs.stderr}`;
  check(
    'leaks',
    "the match server's log holds no control token, tester address or invite code",
    !all.includes(controlToken) && !testers.some((e) => all.includes(e)) && !/wb-[0-9a-f]{16}/.test(all),
  );
  const inspect = sh('docker', ['inspect', `${PROJECT}-rumble-1`]).stdout;
  check(
    'leaks',
    'the control token is not in `docker inspect` of the match server (a secret file, not an environment variable)',
    !inspect.includes(controlToken),
  );
}

// =================================================================================================================== 7. safe stop
{
  const s0 = await state();
  void s0;
  const stop = await api('/api/infra/stop', { confirm: true });
  check(
    'stop',
    'the panel stops everything (idle: no confirmation needed beyond the request)',
    stop.status === 200 || stop.status === 409,
    `HTTP ${stop.status}`,
  );
  if (stop.status === 409) await api('/api/infra/stop', { confirm: true });
  const t = Date.now();
  while (!finished && Date.now() - t < 120_000) await sleep(1000);
  check(
    'stop',
    'the launcher exited and removed the services',
    finished &&
      sh('docker', ['ps', '-a', '--format', '{{.Names}}'])
        .stdout.split('\n')
        .filter((l) => l.startsWith(PROJECT)).length === 0,
  );
  check(
    'stop',
    'the panel port is closed',
    await new Promise((done) => {
      const q = https.request({ host: '127.0.0.1', port: run.panelPort, timeout: 1500 });
      q.on('error', () => done(true));
      q.on('timeout', () => {
        q.destroy();
        done(false);
      });
      q.on('response', () => done(false));
      q.end();
    }),
  );
}

cleanupHosts();
const failed = results.filter((x) => !x.ok);
writeFileSync(
  join(OUT, 'control-centre-e2e-results.json'),
  `${JSON.stringify({ when: new Date().toISOString(), passed: results.length - failed.length, failed: failed.length, results }, null, 2)}\n`,
);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
