/**
 * The Control Centre server (scripts/beta-tunnel/control-centre.mjs), against a FAKE match-server control plane: who may talk to it, what a
 * tester change does, the safe stop, and above all that a report never contains a tester's address, a link, an invite code, a room code
 * or a nickname.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM without types
import * as CC from '../../scripts/beta-tunnel/control-centre.mjs';
// @ts-expect-error plain ESM without types
import * as TS from '../../scripts/beta-tunnel/testers.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
const { guardRequest, cookieValue, parseDockerStats, startControlCentre, harnessSummary } = CC as Record<
  string,
  any
>;
/* eslint-enable @typescript-eslint/no-explicit-any */

const TOKEN = 'a'.repeat(32);
const CONTROL_TOKEN = 'c'.repeat(32);
const ROOM_CODE = 'XQZ234';
const SECRET_NAME = 'Zainab';

describe('request guard', () => {
  const ok = { host: '127.0.0.1:18091', cookie: `wahala_panel=${TOKEN}` };
  const g = (h: Record<string, string>, method = 'GET', needCookie = true) =>
    guardRequest({ method, headers: h, token: TOKEN, port: 18091, needCookie });
  it('lets only the right host, origin and cookie through', () => {
    expect(g(ok)).toBeNull();
    expect(g({ ...ok, host: 'localhost:18091' })).toBeNull();
    expect(g({ ...ok, host: 'evil.example.com' })?.status).toBe(421);
    expect(g({ ...ok, host: '127.0.0.1:9999' })?.status).toBe(421);
    expect(g({ ...ok, origin: 'https://evil.example.com' })?.status).toBe(403);
    expect(g({ ...ok, origin: 'http://127.0.0.1:18091' })).toBeNull();
    expect(g({ host: ok.host })?.status).toBe(401);
    expect(g({ host: ok.host, cookie: 'wahala_panel=' + 'b'.repeat(32) })?.status).toBe(401);
    expect(g({ host: ok.host, cookie: 'wahala_panel=short' })?.status).toBe(401);
  });
  it('a POST needs the panel header and JSON', () => {
    expect(g(ok, 'POST')?.status).toBe(403);
    expect(g({ ...ok, 'x-wahala-panel': '1' }, 'POST')?.status).toBe(415);
    expect(g({ ...ok, 'x-wahala-panel': '1', 'content-type': 'application/json' }, 'POST')).toBeNull();
    expect(g({ ...ok, 'x-wahala-panel': '1', 'content-type': 'text/plain' }, 'POST')?.status).toBe(415);
  });
  it('reads one cookie out of several', () => {
    expect(cookieValue('a=1; wahala_panel=xyz; b=2', 'wahala_panel')).toBe('xyz');
    expect(cookieValue('', 'wahala_panel')).toBe('');
  });
});

describe('docker stats parsing', () => {
  it('maps containers to services and units to megabytes', () => {
    const line = (Name: string, CPUPerc: string, MemUsage: string) =>
      JSON.stringify({ Name, CPUPerc, MemUsage });
    const rows = parseDockerStats(
      [
        line('wahala-tunnel-rumble-1', '12.34%', '210MiB / 1GiB'),
        line('wahala-tunnel-db-1', '0.5%', '60.5MiB / 7.6GiB'),
        line('unrelated', '1%', '1MiB / 2MiB'),
      ].join('\n'),
    );
    expect(rows.rumble).toEqual({ cpuPercent: 12.3, memMb: 210, memLimitMb: 1024 });
    expect(rows.db.memMb).toBe(60.5);
    expect(Object.keys(rows).sort()).toEqual(['db', 'rumble']);
  });
});

const oldTest = (i: number) => `202501${String(i + 1).padStart(2, '0')}-100000-gameplay-m1`;

// ------------------------------------------------------------------------------------------------ a fake control plane
interface Fake {
  session: Record<string, unknown> | null;
  ticks: number;
  bytes: number;
  calls: string[];
}
const fake: Fake = { session: null, ticks: 0, bytes: 0, calls: [] };
let cp: Server;
let cpPort = 0;
let panel: { server: { address(): unknown }; stop(): Promise<void> };
let panelPort = 0;
let dir = '';
const stopCalls: number[] = [];

const config = {
  preset: 'connectivity',
  label: 'Connectivity Test',
  humans: 2,
  bots: 30,
  mode: 'deathmatch',
  arena: 'random',
  durationSec: 180,
  difficulty: 'standard',
  friendlyFire: false,
  evidence: 'real',
};
const record = (o: Record<string, unknown> = {}) => ({
  n: 1,
  startedAt: new Date(Date.now() - 2000).toISOString(),
  endedAt: null,
  targetHumans: 2,
  humansAtStart: 2,
  botsAtStart: 30,
  belowTarget: false,
  startOverride: { allowFewer: false, allowUnready: false },
  mode: 'deathmatch',
  arena: 'rumbleOshodi',
  arenaWasRandom: true,
  durationSec: 180,
  difficulty: 'standard',
  evidence: 'real',
  peakConnectedHumans: 2,
  connectedAtEnd: null,
  drops: 0,
  reconnects: 0,
  botTakeovers: 0,
  completed: false,
  endTick: null,
  resultRows: null,
  returnedToLobby: false,
  failure: null,
  ...o,
});
const members = [
  {
    id: 'm1',
    name: SECRET_NAME,
    ready: true,
    connected: true,
    botControlled: false,
    verified: true,
    seat: 0,
    drops: 0,
    reconnects: 0,
    telemetry: null,
  },
  {
    id: 'm2',
    name: 'Bayo',
    ready: true,
    connected: true,
    botControlled: false,
    verified: true,
    seat: 1,
    drops: 0,
    reconnects: 0,
    telemetry: null,
  },
];
function viewOf(phase: string, running: unknown, matches: unknown[]) {
  return {
    id: 'ts-1',
    createdAt: new Date().toISOString(),
    config,
    phase,
    roomCode: ROOM_CODE,
    countdownMs: null,
    waitingForSlot: false,
    members,
    counts: {
      target: 2,
      connected: 2,
      ready: 2,
      inRoom: 2,
      extra: 0,
      botsExpected: 30,
      botsIfStartedNow: 30,
      disconnected: 0,
    },
    start: { strict: { ok: true }, fewer: { ok: true } },
    running,
    matches,
    telemetryRejected: 0,
    announced: true,
    room: {
      ticks: {
        run: fake.ticks,
        dropped: 0,
        stepMs: { count: 60, mean: 1, p99: 2.5, max: 3 },
        timerLatenessMs: { count: 60, mean: 1, p99: 3, max: 4 },
      },
      net: {
        bytesSentTotal: fake.bytes,
        messagesIn: fake.ticks,
        invalidMessages: 0,
        drops: 0,
        reconnections: 0,
        kicks: 0,
      },
      inputs: { accepted: fake.ticks, stale: 0 },
    },
  };
}

async function api(path: string, body?: unknown, extra: Record<string, string> = {}, cookie = true) {
  const res = await fetch(`http://127.0.0.1:${panelPort}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      host: `127.0.0.1:${panelPort}`,
      ...(cookie ? { cookie: `wahala_panel=${TOKEN}` } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json', 'x-wahala-panel': '1' }),
      ...extra,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, json, text, headers: res.headers };
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cc-test-'));
  writeFileSync(join(dir, 'testers.json'), '{}\n');
  writeFileSync(join(dir, 'invites'), 'wb-0000000001\n');
  // retention runs at start: 22 old test folders (two more than are always kept) beside things the panel did not create
  for (const name of [...Array.from({ length: 22 }, (_, i) => oldTest(i)), 'founder-notes'])
    mkdirSync(join(dir, 'tests', name), { recursive: true });
  cp = createServer((req, res) => {
    const url = req.url ?? '';
    fake.calls.push(`${req.method} ${url}`);
    if (req.headers.authorization !== `Bearer ${CONTROL_TOKEN}`) {
      res.writeHead(401).end('{}');
      return;
    }
    fake.ticks += 60;
    fake.bytes += 120_000;
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    };
    if (fake.session) {
      // the room's counters keep running while a match plays: 60 ticks and 120 kB per answered second
      const room = (
        fake.session as {
          room: {
            ticks: { run: number };
            net: { bytesSentTotal: number; messagesIn: number };
            inputs: { accepted: number };
          };
        }
      ).room;
      room.ticks.run = fake.ticks;
      room.net.bytesSentTotal = fake.bytes;
      room.net.messagesIn = fake.ticks;
      room.inputs.accepted = fake.ticks;
    }
    if (url === '/control/v1/state')
      return send(200, {
        now: new Date().toISOString(),
        process: {
          uptimeSec: 100 + fake.calls.length,
          cpuPercentOfOneCore: 30,
          rssBytes: 300 * 1048576,
          eventLoopDelayMs: { p99: 2, max: 5 },
        },
        session: fake.session,
      });
    if (url === '/control/v1/presets')
      return send(200, {
        presets: [],
        arenas: [{ id: 'rumbleOshodi', label: 'Oshodi' }],
        difficulties: ['standard'],
        durations: [180, 300],
      });
    if (req.method === 'POST' && url === '/control/v1/session/close') {
      fake.session = null;
      return send(200, { closed: true });
    }
    return send(200, { ok: true });
  });
  await new Promise<void>((r) => cp.listen(0, '127.0.0.1', r));
  cpPort = (cp.address() as { port: number }).port;
  panelPort = 20000 + Math.floor(Math.random() * 20000);
  panel = await startControlCentre({
    port: panelPort,
    token: TOKEN,
    stateDir: dir,
    repoRoot: process.cwd(),
    project: 'cc-test',
    controlUrl: `http://127.0.0.1:${cpPort}`,
    controlToken: CONTROL_TOKEN,
    files: {
      testers: join(dir, 'testers.json'),
      invites: join(dir, 'invites'),
      thresholds: join(dir, 'thresholds.json'),
    },
    infra: () => ({
      running: false,
      tunnelUrl: null,
      tunnelUp: false,
      startedAt: new Date().toISOString(),
      emailCheck: 'cloudflare',
      cloudflareN: [],
    }),
    build: () => ({ commit: 'abc1234', dirty: false, branch: 'test', frontendBuiltAt: null }),
    composeBase: ['compose', '-p', 'cc-test-none'],
    composeEnv: {},
    writeGate: () => undefined,
    requestStop: () => stopCalls.push(Date.now()),
    log: () => undefined,
  });
});
afterAll(async () => {
  await panel?.stop();
  await new Promise<void>((r) => cp.close(() => r()));
});

// fetch() will not let a caller choose the Host header, so this one uses node's own client
const rawStatus = (path: string, headers: Record<string, string>): Promise<number> =>
  new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port: panelPort, path, headers: { cookie: `wahala_panel=${TOKEN}`, ...headers } },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('error', reject);
    req.end();
  });

describe('who may use the panel', () => {
  it('refuses every request that lacks the cookie, host, origin or header', async () => {
    expect((await api('/api/state', undefined, {}, false)).status).toBe(401);
    expect(await rawStatus('/api/state', { host: 'evil.example.com' })).toBe(421);
    expect((await api('/api/state', undefined, { origin: 'https://evil.example.com' })).status).toBe(403);
    expect((await api('/api/session', { preset: 'connectivity' }, { 'x-wahala-panel': '' })).status).toBe(
      403,
    );
    expect((await api('/api/session/start', {}, { cookie: 'wahala_panel=wrong' })).status).toBe(401);
    expect((await api('/api/state')).status).toBe(200);
  });
  it('the entry link sets the cookie only for the right token', async () => {
    const bad = await fetch(`http://127.0.0.1:${panelPort}/?k=${'b'.repeat(32)}`, { redirect: 'manual' });
    expect(bad.status).toBe(401);
    expect(bad.headers.get('set-cookie')).toBeNull();
    const good = await fetch(`http://127.0.0.1:${panelPort}/?k=${TOKEN}`, { redirect: 'manual' });
    expect(good.status).toBe(302);
    expect(good.headers.get('set-cookie')).toMatch(/wahala_panel=a{32}; Path=\/; HttpOnly; SameSite=Strict/);
  });
  it('listens on the loopback only', () => {
    const addr = panel.server.address() as { address: string };
    expect(addr.address).toBe('127.0.0.1');
  });
  it('serves nothing outside its own folder', async () => {
    for (const p of ['/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/package.json', '/api/../package.json'])
      expect((await api(p)).status).not.toBe(200);
  });
});

describe('testers', () => {
  it('a tester added by the launcher (--testers) has a number and an invite code at once', () => {
    // regression: `npm run beta:tunnel -- --testers a@x` added people AFTER the numbering step, so the gate file got the label "tundefined"
    // and the real-stack run stopped with "a tester label must look like t7"
    const r = (
      TS as {
        addEmails: (...a: unknown[]) => {
          testers: Record<string, { n: number; invite: string }>;
          invites: string[];
        };
      }
    ).addEmails({}, ['wb-first-code-1'], 'ada@example.com bayo@example.com');
    const ns = Object.values(r.testers).map((t) => t.n);
    expect(ns).toEqual([1, 2]);
    const codes = Object.values(r.testers).map((t) => t.invite);
    expect(new Set(codes).size).toBe(2);
    for (const c of codes) expect(r.invites).toContain(c);
  });
  it('adds many at once, gives each a number and an invite code of their own, and never lets a bad address in', async () => {
    const r = await api('/api/testers/add', {
      emails: 'ada@example.com, bayo@example.org\nnot-an-email\nada@example.com',
    });
    expect(r.status).toBe(200);
    expect(r.json?.added).toEqual(['ada@example.com', 'bayo@example.org']);
    expect(r.json?.bad).toEqual(['not-an-email']);
    const l = await api('/api/testers');
    const rows = (
      l.json as { testers: { id: string; email: string; status: string; hasInviteCode: boolean }[] }
    ).testers;
    expect(rows.map((x) => x.id)).toEqual(['t1', 't2']);
    expect(rows.every((x) => x.hasInviteCode && x.status === 'invited')).toBe(true);
    const codes = readFileSync(join(dir, 'invites'), 'utf8').split('\n').filter(Boolean);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.length).toBe(3); // the starter code and one each
    // the accounts service runs as another user: the code list must stay readable by it (a 0600 file crash-looped it in the real-stack run)
    expect(statSync(join(dir, 'invites')).mode & 0o044).toBe(0o044);
    const testers = JSON.parse(readFileSync(join(dir, 'testers.json'), 'utf8'));
    expect(new Set(Object.values(testers).map((t) => (t as { token: string }).token)).size).toBe(2);
  });
  it('an invitation needs the running tunnel; removal revokes the code', async () => {
    expect((await api('/api/testers/t1/invitation')).status).toBe(404);
    const before = readFileSync(join(dir, 'invites'), 'utf8').split('\n').filter(Boolean).length;
    const r = await api('/api/testers/remove', { id: 't2' });
    expect(r.status).toBe(200);
    expect(readFileSync(join(dir, 'invites'), 'utf8').split('\n').filter(Boolean).length).toBe(before - 1);
    expect((await api('/api/testers/remove', { id: 't9' })).status).toBe(404);
  });
});

describe('reports', () => {
  it('files a report when a match ends and the room returns to the lobby, with nothing private in it', async () => {
    fake.session = viewOf('playing', record(), [record()]);
    await new Promise((r) => setTimeout(r, 3500));
    const ended = record({
      endedAt: new Date().toISOString(),
      completed: true,
      endTick: 10800,
      resultRows: 32,
      connectedAtEnd: 2,
      returnedToLobby: true,
    });
    fake.session = viewOf('lobby', null, [ended]);
    let tests: { id: string; verdict: string; evidence: string }[] = [];
    for (let i = 0; i < 40 && tests.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 250));
      tests = ((await api('/api/tests')).json as { tests: typeof tests }).tests;
    }
    expect(tests.length).toBe(1);
    const t = tests[0]!;
    expect(t.evidence).toBe('real');
    const reasons = (JSON.parse((await api(`/api/tests/${t.id}/report.json`)).text) as { reasons: unknown })
      .reasons;
    expect(['PASS', 'WARNING'], JSON.stringify(reasons)).toContain(t.verdict);
    const md = await api(`/api/tests/${t.id}/report.md`);
    const json = await api(`/api/tests/${t.id}/report.json`);
    const csv = await api(`/api/tests/${t.id}/report.csv`);
    const hist = await api('/api/tests/history.csv');
    expect([md.status, json.status, csv.status, hist.status]).toEqual([200, 200, 200, 200]);
    // nothing private, in the API downloads or on disk
    const files = readdirSync(join(dir, 'tests', t.id)).map((f) =>
      readFileSync(join(dir, 'tests', t.id, f), 'utf8'),
    );
    const everything = [md.text, json.text, csv.text, hist.text, ...files].join('\n');
    for (const secret of [
      'ada@example.com',
      'bayo@example.org',
      ROOM_CODE,
      SECRET_NAME,
      'wb-',
      '@',
      CONTROL_TOKEN,
      TOKEN,
    ])
      expect(everything.includes(secret), `report leaks ${secret}`).toBe(false);
    expect(existsSync(join(dir, 'tests', 'history.csv'))).toBe(true);
    // not a real-human pass when fewer humans than the target were there is covered by control-report.test.ts; here: the target was 2 and 2 were
    expect(JSON.parse(json.text).actual.humansAtStart).toBe(2);
  });
  it('adds feedback that arrives after the report was filed, with no secret in any saved file', async () => {
    const id = ((await api('/api/tests')).json as { tests: { id: string; verdict: string }[] }).tests[0]!;
    const before = JSON.parse((await api(`/api/tests/${id.id}/report.json`)).text);
    expect(before.feedback.count).toBe(0);
    const late = record({
      endedAt: before.match.endedAt,
      completed: true,
      returnedToLobby: true,
      feedback: [
        {
          member: 'm1',
          rating: 2,
          smooth: 'some_lag',
          controlsOk: true,
          comment: `laggy ${ROOM_CODE} wb-0000000001 ${TOKEN} ada@example.com`,
        },
      ],
    });
    fake.session = viewOf('lobby', null, [late]);
    let after = before;
    for (let i = 0; i < 40 && after.feedback.count === 0; i++) {
      await new Promise((r) => setTimeout(r, 250));
      after = JSON.parse((await api(`/api/tests/${id.id}/report.json`)).text);
    }
    expect(after.feedback.count).toBe(1);
    expect(after.verdict).toBe(before.verdict);
    const saved = [
      ...readdirSync(join(dir, 'tests', id.id)).map((f) => join(dir, 'tests', id.id, f)),
      join(dir, 'tests', 'history.csv'),
    ]
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    expect(saved).toContain('laggy [removed]');
    for (const secret of [ROOM_CODE, 'wb-0000000001', TOKEN, CONTROL_TOKEN, 'ada@example.com'])
      expect(saved.includes(secret), `saved files leak ${secret}`).toBe(false);
    const state = (await api('/api/state')).json as { capacity: Record<string, string> };
    expect(state.capacity.capacity).toBe('NOT TESTED');
    expect(state.capacity.connectivity).not.toBe('NOT TESTED');
  });
  it('an unknown or malformed test id is a 404, never a file read', async () => {
    expect((await api('/api/tests/../../etc/passwd/report.md')).status).toBe(404);
    expect((await api('/api/tests/20261203-101500-x-m9/report.md')).status).toBe(404);
  });
});

describe('retention', () => {
  it('removes only its own reports past 90 days beyond the newest 20, when it starts', () => {
    const left = readdirSync(join(dir, 'tests'));
    expect(left).toContain('founder-notes');
    expect(left).not.toContain(oldTest(0));
    expect(left).toContain(oldTest(21));
  });
});

describe('safe stop', () => {
  it('asks for confirmation while people are connected or a match runs, then stops', async () => {
    fake.session = viewOf('playing', record(), [record()]);
    await new Promise((r) => setTimeout(r, 1500));
    const first = await api('/api/infra/stop', {});
    expect(first.status).toBe(409);
    expect(first.json?.needsConfirm).toBe(true);
    expect(stopCalls.length).toBe(0);
    const second = await api('/api/infra/stop', { confirm: true });
    expect(second.status).toBe(200);
    await new Promise((r) => setTimeout(r, 600));
    expect(stopCalls.length).toBe(1);
  });
});

describe('harness summary', () => {
  it('keeps the counts, drops the per-client rows, and is never a real human', () => {
    const h = harnessSummary({
      ev: 'summary',
      ok: true,
      clients: { requested: 4, joined: 4, ready: 4, seated: 4 },
      resultsIdentical: true,
      joinFailures: [{ reason: 'x', count: 2, example: 'e' }],
      perClient: [{ name: 'Sim01' }],
      rtt: { p50: 3 },
      drops: { attempted: 1 },
    });
    expect(h).toMatchObject({
      kind: 'simulated-network-clients',
      realHumans: 0,
      clients: 4,
      joinFailures: 2,
      ok: true,
    });
    expect(JSON.stringify(h)).not.toContain('Sim01');
  });
});
