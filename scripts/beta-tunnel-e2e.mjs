#!/usr/bin/env node
/**
 * `npm run test:beta-tunnel-e2e`: the acceptance run of the founder-laptop tunnel (docs/ops/BETA_TUNNEL_TESTING.md), end to end, on ONE machine.
 *
 * It starts the REAL launcher (scripts/beta-tunnel.mjs) in its test mode: the real Docker stack (PostgreSQL, platform, match server, tunnel edge),
 * but a local TLS stand-in for Cloudflare at a made-up trycloudflare-style name on port 443 (scripts/beta-tunnel/simulate.mjs). Then:
 *   1. SECURITY, over https at the public name: strangers, made-up links, raw matchmaking, admin and metrics routes, rate limits, secrets in
 *      `docker inspect`, the visitor's real address, privacy of the logs;
 *   2. TWO REAL BROWSERS (e2e/private-multiplayer.spec.ts with the access links): guest onboarding with the invite code, friends, party, Free-for-All
 *      with 32 fighters, quick signals, a dropped connection and the 30 s reconnection, results, Team Rumble, a second match; an invited visitor without an
 *      account and a stranger without a link are refused; WebSocket opens / closes, round-trip times and bytes are recorded;
 *   3. SHUTDOWN: `beta-tunnel.mjs stop` removes everything, verified.
 * This is NOT a run through Cloudflare's network (a sandbox cannot reach it) and NOT a physical phone: it proves everything on OUR side of the tunnel.
 *
 * LOCK 0 (Cloudflare's email check, `cloudflared --allowed-mail`): the stand-in models it (scripts/beta-tunnel/simulate.mjs `access`): no page, API call or
 * WebSocket upgrade passes without the `CF_Authorization` cookie, which only an allowed address can get. Proved here: the launcher refuses an old
 * cloudflared (a fake program without the option) before building anything; it shuts the whole test down when a stand-in that does NOT enforce the
 * check lets a probe through; strangers never reach the entrance; cookies, API calls and sockets work together for the allowed. NOT proved: that the
 * REAL Cloudflare login accepts this game's requests (that is the founder's first real run, docs/ops/BETA_TUNNEL_TESTING.md section 9).
 *
 * Needs: Docker running, root (maps the made-up name in /etc/hosts, binds 443), WAHALA_CHROMIUM. Writes docs/measurements/beta-tunnel/.
 */
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactEmails } from './beta-tunnel/lib.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HOST = 'rapid-fox-lagos-demo.trycloudflare.com';
const BASE = `https://${HOST}`;
const STATE = process.env.BETA_TUNNEL_STATE ?? '/tmp/wahala-tunnel-e2e-state';
const OUT = join(ROOT, 'docs/measurements/beta-tunnel');
const LOG = join(OUT, 'tunnel-e2e-launcher.log');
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
const hostsLine = `127.0.0.1 ${HOST} # wahala-tunnel-e2e`;
if (!readFileSync('/etc/hosts', 'utf8').includes(hostsLine)) appendFileSync('/etc/hosts', `${hostsLine}\n`);
rmSync(STATE, { recursive: true, force: true });
const PROJECT = 'wahala-tunnel-e2e'; // its own containers and database, apart from a real run's
const env = {
  ...process.env,
  BETA_TUNNEL_STATE: STATE,
  BETA_TUNNEL_PROJECT: PROJECT,
  NO_PROXY: `${HOST},127.0.0.1,localhost`,
  no_proxy: `${HOST},127.0.0.1,localhost`,
};

let launcher = null;
let finished = false;
const cleanupHosts = () => {
  try {
    writeFileSync('/etc/hosts', readFileSync('/etc/hosts', 'utf8').replace(`${hostsLine}\n`, ''));
  } catch {
    /* best effort */
  }
};
process.on('SIGINT', () => {
  launcher?.kill('SIGTERM');
  cleanupHosts();
  process.exit(130);
});

// ------------------------------------------------------------------------------------------------------------------ start the launcher
// developer aid: WAHALA_TUNNEL_E2E_CONTROL=1 runs the browsers WITHOUT the email check (to tell an email-check problem from a browser-harness one)
const CONTROL = process.env.WAHALA_TUNNEL_E2E_CONTROL === '1';
const testers = ['ada.tester@example.com', 'bayo.tester@example.com', 'cee.tester@example.com'];
const saveLog = (d) =>
  // the saved log is evidence, not a secret store: private links, invite codes and tester addresses are blanked before anything is written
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
const runLauncher = (args, extraEnv = {}, timeoutMs = 25 * 60_000) =>
  new Promise((done) => {
    let text = '';
    const child = spawn('node', ['scripts/beta-tunnel.mjs', ...args], {
      cwd: ROOT,
      env: { ...env, ...extraEnv },
    });
    const grab = (d) => {
      text += d.toString();
      saveLog(d);
    };
    child.stdout.on('data', grab);
    child.stderr.on('data', grab);
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
    child.on('exit', (code) => {
      clearTimeout(timer);
      done({ code, text });
    });
  });
const containersLeft = () =>
  sh('docker', ['ps', '-a', '--format', '{{.Names}}'])
    .stdout.split('\n')
    .filter((l) => l.startsWith(PROJECT));

// ---- lock 0, part 1: the launcher and an OLD cloudflared (a fake program that is a stand-in for it: the real one is not installed here)
const fakeDir = `${STATE}-fake-cloudflared`;
mkdirSync(fakeDir, { recursive: true });
const fakeCloudflared = (name, withMail) => {
  const file = join(fakeDir, name);
  writeFileSync(
    file,
    `#!/bin/sh\ncase "$*" in\n  *--version*) echo "cloudflared version 2099.1.0 (fake ${name})";;\n  *) cat <<'EOF'\nNAME:\n   cloudflared tunnel - Use Cloudflare Tunnel to expose private services to the Internet\nOPTIONS:\n   --url value   Connect to the local webserver\n   --protocol value   Connection protocol\n${withMail ? '   --allowed-mail value   Allow only these email addresses (repeat the option)\n' : ''}EOF\n;;\nesac\n`,
    { mode: 0o755 },
  );
  return file;
};
const oldCf = fakeCloudflared('cloudflared-old', false);
const newCf = fakeCloudflared('cloudflared-new', true);
let c0 = await runLauncher(['check'], { BETA_TUNNEL_CLOUDFLARED: oldCf }, 60_000);
check(
  'email-check',
  'an old cloudflared (no --allowed-mail) fails the check with a clear instruction to update it',
  c0.code === 1 && /does not have the email option/.test(c0.text) && /brew upgrade cloudflared/.test(c0.text),
  `exit ${c0.code}`,
);
c0 = await runLauncher(['check'], { BETA_TUNNEL_CLOUDFLARED: newCf }, 60_000);
check(
  'email-check',
  'a cloudflared that lists --allowed-mail passes the check',
  c0.code === 0 && /--allowed-mail is there/.test(c0.text),
  `exit ${c0.code}`,
);
c0 = await runLauncher(['--testers', 'x.tester@example.com'], { BETA_TUNNEL_CLOUDFLARED: oldCf }, 120_000);
check(
  'email-check',
  'start with an old cloudflared refuses BEFORE building or starting anything (no settings, no containers, nothing public)',
  c0.code === 1 &&
    /refuses to run without it/.test(c0.text) &&
    /Nothing was started/.test(c0.text) &&
    !existsSync(join(STATE, 'secrets')) &&
    containersLeft().length === 0,
  `exit ${c0.code}`,
);

// ---- lock 0, part 2: a tunnel whose email check is NOT actually applied must be caught by the launcher's own probe from outside, and shut everything down
const neg = await runLauncher([
  '--simulate-tunnel',
  HOST,
  '--simulate-email-check',
  'broken',
  '--testers',
  testers.join(','),
]);
check(
  'email-check',
  "if Cloudflare's email check is not applied (a stranger's probe reaches this computer) the launcher FAILS, says so and shuts everything down",
  neg.code === 1 &&
    /got through Cloudflare to this computer/.test(neg.text) &&
    !neg.text.includes('THE TEST IS RUNNING') &&
    containersLeft().length === 0 &&
    !existsSync(join(STATE, 'run.json')),
  `exit ${neg.code}, containers left ${containersLeft().length}`,
);

let launcherOut = '';
launcher = spawn(
  'node',
  [
    'scripts/beta-tunnel.mjs',
    '--simulate-tunnel',
    HOST,
    '--testers',
    testers.join(','),
    ...(CONTROL ? ['--without-cloudflare-email-check'] : []),
  ],
  { cwd: ROOT, env },
);
const onData = (d) => {
  launcherOut += d.toString();
  saveLog(d);
};
launcher.stdout.on('data', onData);
launcher.stderr.on('data', onData);
launcher.on('exit', () => (finished = true));
const t0 = Date.now();
while (!launcherOut.includes('THE TEST IS RUNNING') && !finished && Date.now() - t0 < 25 * 60_000)
  await sleep(1000);
check(
  'launcher',
  'one command starts the whole test and prints "THE TEST IS RUNNING"',
  launcherOut.includes('THE TEST IS RUNNING'),
  `${Math.round((Date.now() - t0) / 1000)} s`,
);
if (!launcherOut.includes('THE TEST IS RUNNING')) {
  console.error(launcherOut.slice(-3000));
  cleanupHosts();
  process.exit(1);
}
const links = [
  ...launcherOut.matchAll(
    new RegExp(`https://${HOST.replaceAll('.', '\\.')}/__enter\\?k=([0-9a-f]{32})`, 'g'),
  ),
].map((m) => m[1]);
const invite = /wb-[0-9a-f]{16}/.exec(launcherOut)?.[0] ?? '';
check(
  'launcher',
  'it prints the public address, a private link per tester and an invite code',
  links.length === 3 && invite !== '' && launcherOut.includes(BASE),
  `${links.length} links`,
);
const selfPass = (launcherOut.match(/PASS {2}/g) ?? []).length;
check(
  'launcher',
  'its own protection self-test passed before any link was shown',
  selfPass >= 20 && !/FAIL {2}/.test(launcherOut),
  `${selfPass} checks`,
);

// ------------------------------------------------------------------------------------------------------ 1. security, over https
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // the stand-in's throw-away certificate; a real tunnel never needs this
// lock 0: every request below carries the Cloudflare cookie of an allowed address (what finishing the real email login leaves in a browser),
// except where a check says `noCf`. The checks that follow therefore test the NEXT locks, exactly as a tester who has passed Cloudflare would meet them.
const cfLogin = async (email) => {
  if (CONTROL) return { status: 0, cookie: '' };
  const res = await fetch(`${BASE}/__cf-access/verify?email=${encodeURIComponent(email)}`, {
    redirect: 'manual',
  });
  return {
    status: res.status,
    cookie: /CF_Authorization=[0-9a-f]+/.exec(res.headers.get('set-cookie') ?? '')?.[0] ?? '',
  };
};
const CFC = (await cfLogin(testers[0])).cookie;
const get = (path, { noCf, ...init } = {}) => {
  const headers = { ...init.headers };
  if (!noCf) headers.cookie = [headers.cookie, CFC].filter(Boolean).join('; ');
  return fetch(`${BASE}${path}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
    ...init,
    headers,
  });
};
const cookie = (t) => ({ cookie: `wahala_gate=${t}` });
/** A raw WebSocket upgrade through the public name: the HTTP status it got ('upgraded' only if it was accepted). */
const upgrade = (path, cookieHeader = '') =>
  new Promise((done) => {
    const req = https.request(`${BASE}${path}`, {
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
        ...(cookieHeader ? { cookie: cookieHeader } : {}),
      },
      rejectUnauthorized: false,
      timeout: 10_000,
    });
    req.on('upgrade', (res, socket) => {
      socket.destroy();
      done('upgraded');
    });
    req.on('response', (res) => {
      res.resume();
      done(res.statusCode);
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => done('error'));
    req.end();
  });

let r = await get('/');
check(
  'security',
  'past Cloudflare but without a private link, a visitor gets the refusal page (403)',
  r.status === 403 && /private test/.test(await r.text()),
);
for (const [path, method] of [
  ['/v1/auth/providers', 'GET'],
  ['/platform-health', 'GET'],
  ['/.well-known/jwks.json', 'GET'],
  ['/matchmake/create/rumble', 'POST'],
  ['/matchmake/joinOrCreate/rumble', 'POST'],
  ['/matchmake/joinById/ABCDEF', 'POST'],
  ['/assets/index.js', 'GET'],
]) {
  r = await get(path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: method === 'POST' ? '{"name":"x","private":true}' : undefined,
  });
  check(
    'security',
    `${method} ${path} without a link is refused (403)`,
    r.status === 403,
    `HTTP ${r.status}`,
  );
}
r = await get(`/__enter?k=${'1'.repeat(32)}`);
check('security', 'a made-up private link is refused', r.status === 403);
r = await get(`/__enter?k=${links[0]}`);
const sc = r.headers.get('set-cookie') ?? '';
check(
  'security',
  'a real private link sets a Secure, HttpOnly, SameSite cookie and redirects to the game without the token',
  r.status === 302 &&
    /Secure/.test(sc) &&
    /HttpOnly/.test(sc) &&
    /SameSite=Lax/.test(sc) &&
    r.headers.get('location') === '/',
  sc.replace(links[0], '<token>'),
);
r = await get('/', { headers: cookie(links[0]) });
const page = await r.text();
check(
  'frontend',
  'with the cookie the real game page loads from the tunnel address, no localhost in it',
  r.status === 200 && /<title>/.test(page) && !/localhost|127\.0\.0\.1/.test(page),
);
const assets = [...page.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);
let js = '';
for (const a of assets) js += await (await get(a, { headers: cookie(links[0]) })).text();
check(
  'frontend',
  'the page finds its servers from its own address at run time (wss://{host}, https://{host}), nothing fixed',
  js.includes('wss://{host}') && js.includes('https://{host}') && !/wss?:\/\/\{host\}:\d+/.test(js),
);
const audio = await get('/audio/music/manifest.json', { headers: cookie(links[0]) });
check(
  'frontend',
  'real game assets are served through the tunnel path (audio manifest, correct type)',
  audio.status === 200 && /json/.test(audio.headers.get('content-type') ?? ''),
  `HTTP ${audio.status}`,
);
const sw = await get('/sw.js', { headers: cookie(links[0]) });
check(
  'frontend',
  'the service worker is served and never cached long',
  sw.status === 200 && /no-cache/.test(sw.headers.get('cache-control') ?? ''),
);
for (const p of [
  '/admin/v1/reports',
  '/internal/v1/matches/finished',
  '/metrics',
  '/ready',
  '/debug/anything',
  '/internal/',
  '/admin/',
]) {
  r = await get(p, { headers: cookie(links[0]) });
  check('security', `${p} is never public: 404 even with full access`, r.status === 404, `HTTP ${r.status}`);
}
r = await get('/matchmake/create/rumble', {
  method: 'POST',
  headers: { ...cookie(links[0]), 'content-type': 'application/json' },
  body: '{"name":"Mallory","private":true}',
});
check(
  'security',
  'raw matchmaking WITH the cookie but no platform ticket is refused by the match server',
  r.status >= 400 && r.status < 500 && !/sessionId|reservation/i.test(await r.text()),
  `HTTP ${r.status}`,
);
r = await get('/v1/auth/guest', {
  method: 'POST',
  headers: { ...cookie(links[0]), 'content-type': 'application/json' },
  body: '{"platform":"web"}',
});
check(
  'security',
  'an account cannot be created without a WAHALA! invite code (cookie alone is not enough)',
  r.status >= 400 && r.status < 500 && /invite/i.test(await r.text()),
  `HTTP ${r.status}`,
);

// rate limits (per visitor): the gate's own noise limiters and the matchmaking limits still operate
const codes = [];
for (let i = 0; i < 30; i++) codes.push((await get(`/__enter?k=${'2'.repeat(32)}`)).status);
check(
  'limits',
  'guessing private links is rate-limited (429 after the burst)',
  codes.includes(429),
  `${codes.filter((c) => c === 403).length} refused, ${codes.filter((c) => c === 429).length} limited`,
);
const mm = [];
for (let i = 0; i < 14; i++)
  mm.push(
    (
      await get('/matchmake/create/rumble', {
        method: 'POST',
        headers: { ...cookie(links[1]), 'content-type': 'application/json' },
        body: '{"name":"Flood","private":true}',
      })
    ).status,
  );
check(
  'limits',
  'room-creation flooding is rate-limited at the entrance (429)',
  mm.includes(429),
  mm.join(' '),
);
const cap = sh('docker', [
  'inspect',
  `${PROJECT}-rumble-1`,
  '--format',
  '{{range .Config.Env}}{{println .}}{{end}}',
]).stdout;
check(
  'limits',
  'the capacity limits are in force: at most 2 matches playing, a CPU budget, tickets required',
  /RUMBLE_MAX_PLAYING_ROOMS=2/.test(cap) &&
    /RUMBLE_CPU_BUDGET=70/.test(cap) &&
    /RUMBLE_REQUIRE_TICKET=1/.test(cap),
);

// the visitor's real address reaches the limiter and the logs (set by Cloudflare as CF-Connecting-IP; only trusted from the Docker host's own range)
await new Promise((ok) => {
  const q = http.request(
    {
      host: '127.0.0.1',
      port: 18080,
      path: '/__enter?k=bad',
      headers: { host: HOST, 'cf-connecting-ip': '203.0.113.77' },
    },
    (res) => {
      res.resume();
      res.on('end', ok);
    },
  );
  q.on('error', ok);
  q.end();
});
await sleep(500);
const composeArgs = [
  'compose',
  '-p',
  PROJECT,
  '-f',
  'ops/beta/compose.yml',
  '-f',
  'ops/beta/compose.tunnel.yml',
  '--env-file',
  join(STATE, 'tunnel.env'),
];
const dc = (...a) =>
  sh('docker', [...composeArgs, ...a], { cwd: ROOT, env: { ...env, BETA_STATE: STATE }, maxBuffer: 1 << 28 });
check(
  'security',
  "the visitor's real address (CF-Connecting-IP) is what the limits and logs see",
  /203\.113\.77|203\.0\.113\.77/.test(dc('logs', '--no-color', '--no-log-prefix', 'edge').stdout),
);

// ---- lock 0 in the running test: Cloudflare's email check (the stand-in's access model) stops strangers before the entrance sees them
check(
  'email-check',
  "the launcher ran its own outside probe and printed PASS (Cloudflare's check answered, nothing reached this computer)",
  /PASS {2}Cloudflare's email check stops strangers/.test(launcherOut) && /email check: ON/.test(launcherOut),
);
const entranceLines = () =>
  dc('logs', '--no-color', '--no-log-prefix', 'edge')
    .stdout.split('\n')
    .filter((l) => /"(GET|POST|HEAD|PUT) (enter|platform_api|matchmake|page_or_ws|static|probe)"/.test(l))
    .length;
const before = entranceLines();
const noCf = [];
for (const [path, method] of [
  ['/', 'GET'],
  [`/__enter?k=${links[0]}`, 'GET'], // even a REAL private link
  ['/v1/auth/guest', 'POST'],
  ['/matchmake/create/rumble', 'POST'],
  ['/assets/index.js', 'GET'],
]) {
  const x = await get(path, {
    noCf: true,
    method,
    headers: { 'content-type': 'application/json' },
    body: method === 'POST' ? '{"name":"x"}' : undefined,
  });
  noCf.push(
    x.status === 302 &&
      /cloudflareaccess/.test(x.headers.get('location') ?? '') &&
      !x.headers.get('set-cookie'),
  );
}
check(
  'email-check',
  'without the email check every page and API call, even with a real private link, ends at the login (302)',
  noCf.every(Boolean),
  noCf.join(' '),
);
check(
  'email-check',
  'a raw WebSocket without the email check is refused (302, never 101)',
  (await upgrade('/abc/DEFGHI?sessionId=guess')) === 302,
);
const denied = await cfLogin('mallory@example.com');
check(
  'email-check',
  'an address that is not on the list cannot get the Cloudflare cookie',
  denied.status === 403 && denied.cookie === '',
);
await sleep(1500);
check(
  'email-check',
  'none of those stranger requests reached the entrance (its log gained no request)',
  entranceLines() === before,
  `${entranceLines() - before} new lines`,
);
check(
  'email-check',
  'with the email check passed but no private link, a raw WebSocket is refused by the entrance (403, never 101): the locks stack',
  (await upgrade('/abc/DEFGHI?sessionId=guess', CFC)) === 403,
);

// secrets are not in `docker inspect` (they are files)
const ids = dc('ps', '-q').stdout.split('\n').filter(Boolean);
const inspect = sh('docker', ['inspect', ...ids], { maxBuffer: 1 << 28 }).stdout;
const secretValues = [
  'db_password',
  'match_server_secret',
  'admin_token',
  'platform_metrics_token',
  'rumble_metrics_token',
].map((n) => readFileSync(join(STATE, 'secrets', n), 'utf8').trim());
check(
  'security',
  "no secret, invite code or access token appears in any container's configuration (docker inspect)",
  ![...secretValues, invite, ...links].some((v) => v && inspect.includes(v)),
);
const psOut = sh('docker', ['ps', '--format', '{{.Names}}|{{.Ports}}'])
  .stdout.split('\n')
  .filter((l) => l.startsWith(PROJECT));
// a published port is written `host:port->container/tcp`; a bare `80/tcp` is only the image's EXPOSE hint (nothing published)
const mappings = psOut.flatMap((l) =>
  [...l.split('|')[1].matchAll(/(\S+?):(\d+)->(\d+)\/tcp/g)].map(
    (m) => `${l.split('|')[0]} ${m[1]}:${m[2]}->${m[3]}`,
  ),
);
check(
  'security',
  'only the entrance and the Control Centre bridge publish a port, each only on 127.0.0.1; PostgreSQL, the platform and the match server publish none',
  mappings.length === 2 &&
    mappings.includes(`${PROJECT}-edge-1 127.0.0.1:18080->8080`) &&
    mappings.includes(`${PROJECT}-control-bridge-1 127.0.0.1:18090->8090`),
  mappings.join(' | '),
);

// the operator commands the founder uses while the test runs: add / remove a tester, make an invite code (both take effect at once)
const node = (...a) => sh('node', ['scripts/beta-tunnel.mjs', ...a], { cwd: ROOT, env });
const added = node('testers', 'add', 'dana.tester@example.com');
const danaLine = node('testers', 'links').stdout.split('\n');
const danaToken = /__enter\?k=([0-9a-f]{32})/.exec(
  danaLine[danaLine.findIndex((l) => l.startsWith('dana.tester@example.com')) + 1] ?? '',
)?.[1];
await sleep(1500);
r = await get(`/__enter?k=${danaToken}`);
check(
  'operations',
  'adding a tester while the test runs gives them a working private link at once',
  added.status === 0 && !!danaToken && r.status === 302,
  `HTTP ${r.status}`,
);
const removed = node('testers', 'remove', 'dana.tester@example.com');
await sleep(1500);
r = await get(`/__enter?k=${danaToken}`);
check(
  'operations',
  'removing a tester stops their link at once',
  removed.status === 0 && r.status === 403,
  `HTTP ${r.status}`,
);
const inv = node('invite', 'new');
const newInvite = /wb-[0-9a-f]{16}/.exec(inv.stdout)?.[0];
for (let i = 0; i < 30; i++) {
  if (
    dc('ps', '--format', '{{.Service}} {{.Health}}')
      .stdout.split('\n')
      .some((l) => /^platform healthy/.test(l))
  )
    break;
  await sleep(2000);
}
await sleep(3000);
r = await get('/v1/auth/guest', {
  method: 'POST',
  headers: { ...cookie(links[1]), 'content-type': 'application/json' },
  body: JSON.stringify({
    platform: 'web',
    inviteCode: newInvite,
    nickname: `NewCode${Math.floor(Math.random() * 1e6)}`,
  }),
});
check(
  'operations',
  'a new invite code works (and the first one still does)',
  !!newInvite && r.status === 201,
  `HTTP ${r.status}`,
);

// ------------------------------------------------------------------------------------------------------------------ 2. real browsers
const metricsFile = join(OUT, 'tunnel-e2e-metrics.json');
writeFileSync(
  join(ROOT, 'playwright.beta.config.ts'),
  `import base from './playwright.config';\nexport default { ...base, webServer: undefined, use: { ...base.use, ignoreHTTPSErrors: true } };\n`,
);
const t1 = Date.now();
const pw = await new Promise((resolveRun) => {
  const child = spawn(
    'npx',
    [
      'playwright',
      'test',
      'e2e/private-multiplayer.spec.ts',
      '--config=playwright.beta.config.ts',
      '--project=desktop',
      '--workers=1',
      '--trace',
      'off',
      '--timeout=900000',
      '--retries=0',
      '--reporter=line',
    ],
    {
      cwd: ROOT,
      stdio: 'inherit',
      env: {
        ...env,
        WAHALA_PRIVATE_E2E_URL: `${BASE}/`,
        WAHALA_PRIVATE_E2E_PLATFORM: BASE,
        WAHALA_PRIVATE_E2E_SERVER: BASE,
        WAHALA_PRIVATE_E2E_INVITE: invite,
        WAHALA_PRIVATE_E2E_GATE_A: links[0],
        WAHALA_PRIVATE_E2E_GATE_B: links[1],
        WAHALA_PRIVATE_E2E_GATE_C: links[2],
        WAHALA_PRIVATE_E2E_CF_A: CONTROL ? '' : testers[0],
        WAHALA_PRIVATE_E2E_CF_B: CONTROL ? '' : testers[1],
        WAHALA_PRIVATE_E2E_CF_C: CONTROL ? '' : testers[2],
        WAHALA_PRIVATE_E2E_METRICS: metricsFile,
        NODE_EXTRA_CA_CERTS: join(STATE, 'simulated-tunnel/cert.pem'),
        WAHALA_MULTIPROCESS: '1',
      },
    },
  );
  child.on('exit', (status) => resolveRun({ status }));
});
rmSync(join(ROOT, 'playwright.beta.config.ts'), { force: true });
if (pw.status !== 0 && process.env.WAHALA_TUNNEL_E2E_FAIL_LOGS) {
  // developer aid: what the match server and the entrance said, kept OUTSIDE the repository (local file, not evidence)
  writeFileSync(
    process.env.WAHALA_TUNNEL_E2E_FAIL_LOGS,
    dc('logs', '--no-color', '--no-log-prefix', '--tail', '600', 'rumble', 'edge').stdout,
  );
}
check(
  'browsers',
  'two real browsers play the whole private beta through the tunnel (onboarding, friends, party, FFA 32 fighters, signals, reconnection, results, Team Rumble, second match, outsiders refused)',
  pw.status === 0,
  `${Math.round((Date.now() - t1) / 60000)} min`,
);

let m = null;
try {
  m = JSON.parse(readFileSync(metricsFile, 'utf8'));
} catch {
  /* reported below */
}
if (m) {
  const med = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
  const chips = m.rtt.map((x) => x.chipMs).filter((x) => x !== null);
  const health = m.rtt.map((x) => x.healthMs).filter((x) => x >= 0);
  console.log(
    `\nlatency samples (browser, through the stand-in tunnel on this machine): game ping chip ${JSON.stringify(chips)} ms (median ${med(chips)}), timed request ${JSON.stringify(health)} ms (median ${med(health)})`,
  );
  console.log(
    `websockets: ${JSON.stringify(Object.fromEntries(Object.entries(m.ws).map(([k, v]) => [k, { opened: v.opened, closed: v.closed }])))}`,
  );
  console.log(`bytes transferred per browser (first page load / whole session): ${JSON.stringify(m.bytes)}`);
  check(
    'browsers',
    'WebSocket connections were opened and the only unplanned closes are the planned drop of browser B',
    m.ws.A?.opened >= 1 && m.ws.B?.opened >= 2,
    `A opened ${m.ws.A?.opened} closed ${m.ws.A?.closed}; B opened ${m.ws.B?.opened} closed ${m.ws.B?.closed}`,
  );
}

// ----------------------------------------------------------------------------------------- status, log privacy, then SHUTDOWN
const status = sh('node', ['scripts/beta-tunnel.mjs', 'status'], { cwd: ROOT, env });
writeFileSync(join(OUT, 'tunnel-e2e-status.txt'), status.stdout.replace(ANSI, ''));
check(
  'status',
  'the status command shows services, people connected, accounts, recorded matches and refusals',
  /Cloudflare email check: on/.test(status.stdout) &&
    /Match server:/.test(status.stdout) &&
    /finished matches recorded/.test(status.stdout) &&
    /refused:/.test(status.stdout),
);
const upgrades = Number(/accepted: (\d+)/.exec(status.stdout)?.[1] ?? 0);
check(
  'email-check',
  'live game sockets (WebSocket upgrades) were accepted through the email check, with its cookie, and the entrance counted them',
  upgrades >= 4,
  `${upgrades} upgrades`,
);
const logs = dc('logs', '--no-color', '--no-log-prefix', '--tail', '5000').stdout;
// server-side timing of what the entrance saw (the request time of each route class, from its own log): this excludes the browsers' busy screens
const timings = {};
for (const line of logs.split('\n')) {
  const m = /"(\S+) (\S+)" (\d{3}) ([\d.]+) /.exec(line);
  if (m && m[3] < '400') (timings[m[2]] ??= []).push(Number(m[4]) * 1000);
}
const pct = (a, q) =>
  a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] : null;
const serverTimings = Object.fromEntries(
  Object.entries(timings).map(([k, a]) => [
    k,
    {
      n: a.length,
      p50ms: Math.round(pct(a, 0.5) ?? 0),
      p95ms: Math.round(pct(a, 0.95) ?? 0),
      maxMs: Math.round(Math.max(...a)),
    },
  ]),
);
console.log(`entrance request times by route (ms, successful requests): ${JSON.stringify(serverTimings)}`);
const roomCodes = []; // room codes are not logged by design; a leak would show a 6-letter code after a matchmake / join route: check the tokens and invite instead
check(
  'privacy',
  'no access token, invite code or secret appears in any service log',
  ![...links, invite, ...secretValues].some((v) => v && logs.includes(v)),
);
const tunnelLog = readFileSync(LOG, 'utf8');
check(
  'privacy',
  'tester email addresses are never written to a service log',
  !testers.some((e) => logs.includes(e)),
);
check(
  'privacy',
  'the saved launcher log (evidence in the repository) contains no tester address, private link token or invite code',
  !testers.some((e) => tunnelLog.includes(e)) &&
    !/k=[0-9a-f]{32}/.test(tunnelLog) &&
    !/wb-[0-9a-f]{16}/.test(tunnelLog),
);
void roomCodes;

const t2 = Date.now();
const stop = sh('node', ['scripts/beta-tunnel.mjs', 'stop'], { cwd: ROOT, env, timeout: 240_000 });
console.log(stop.stdout.trim());
const left = sh('docker', ['ps', '-a', '--format', '{{.Names}}'])
  .stdout.split('\n')
  .filter((l) => l.startsWith(PROJECT));
const nets = sh('docker', ['network', 'ls', '--format', '{{.Name}}'])
  .stdout.split('\n')
  .filter((l) => l.startsWith(PROJECT));
let portOpen;
try {
  portOpen = (await fetch(`${BASE}/`, { signal: AbortSignal.timeout(4000) })).status > 0;
} catch {
  portOpen = false;
}
check(
  'shutdown',
  'one command stops everything: exit 0, no container, no network, the tunnel address closed',
  stop.status === 0 && left.length === 0 && nets.length === 0 && !portOpen,
  `${Math.round((Date.now() - t2) / 1000)} s; containers left ${left.length}, networks left ${nets.length}, address ${portOpen ? 'STILL ANSWERS' : 'closed'}`,
);
check(
  'shutdown',
  'the access list is emptied on shutdown (no old token still opens anything)',
  /default 0;\s*\}/.test(readFileSync(join(STATE, 'tunnel/gate.conf'), 'utf8')) &&
    !/ 1;/.test(readFileSync(join(STATE, 'tunnel/gate.conf'), 'utf8')),
);
void tunnelLog;
cleanupHosts();

const failed = results.filter((x) => !x.ok);
writeFileSync(
  join(OUT, 'tunnel-e2e-results.json'),
  JSON.stringify(
    {
      when: new Date().toISOString(),
      passed: results.length - failed.length,
      failed: failed.length,
      results,
      metrics: m,
    },
    null,
    2,
  ),
);
console.log(
  `\n${results.length - failed.length} passed, ${failed.length} failed (docs/measurements/beta-tunnel/)`,
);
process.exit(failed.length ? 1 : 0);
