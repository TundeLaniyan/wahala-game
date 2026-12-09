/**
 * The headless load harness (`ops/beta/testsession-harness.mjs`, docs/ops/CONTROL_CENTRE.md "Headless harness contract") run as a real child
 * process against a real in-process match server with the founder's control plane: join, Ready, the founder's strict start, random-walk
 * inputs, ping / RTT, opt-in telemetry, a cut connection that the SDK brings back inside the server's window, identical results for every
 * client, and the exit code.
 *
 * What this test does NOT cover, said plainly: it runs the harness in its `--no-platform` mode (no signup, no ticket: each client joins the
 * room code it is given as a guest), because this server has no platform behind it. The signup + `POST /v1/test-session/ticket` + ticketed
 * join path is covered by the second describe block (the REAL player platform, in process, with its invite gate and the REAL ticket
 * verification of the match server) when the platform's dependencies are installed, and otherwise only by running the harness against the
 * real Docker stack (docs/ops/CONTROL_CENTRE.md).
 */
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestServer, until } from './helpers';
import type { TestServer } from './helpers';

const HARNESS = fileURLToPath(new URL('../../ops/beta/testsession-harness.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('../../', import.meta.url));
const TOKEN = 'harness-control-token-0123456789abcdef';

interface HarnessRun {
  code: number | null;
  stdout: string;
  stderr: string;
  events: Array<Record<string, unknown> & { ev: string }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  summary: Record<string, any>;
}

/**
 * Runs the harness as `node ops/beta/testsession-harness.mjs ...` with the repository as the working directory. The harness imports
 * `@colyseus/sdk` through `ops/scripts/lib.mjs`, which resolves it from `server/node_modules` by itself (no NODE_PATH needed).
 * `onLine` sees every output line while the harness runs (the tests drive the founder's side from it).
 */
function runHarness(
  args: string[],
  onLine?: (line: string) => void,
): { done: Promise<HarnessRun>; kill(): void } {
  const child = spawn(process.execPath, [HARNESS, ...args], { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  let pending = '';
  child.stdout.on('data', (d: Buffer) => {
    stdout += d.toString();
    pending += d.toString();
    let nl: number;
    while ((nl = pending.indexOf('\n')) >= 0) {
      onLine?.(pending.slice(0, nl));
      pending = pending.slice(nl + 1);
    }
  });
  child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
  const done = new Promise<HarnessRun>((resolve) => {
    child.on('close', (code) => {
      const events = stdout
        .split('\n')
        .filter((l) => l.startsWith('HARNESS '))
        .map((l) => JSON.parse(l.slice('HARNESS '.length)) as HarnessRun['events'][number]);
      const summary = events.filter((e) => e.ev === 'summary').at(-1) ?? {};
      resolve({ code, stdout, stderr, events, summary: summary as HarnessRun['summary'] });
    });
  });
  return { done, kill: () => child.kill('SIGKILL') };
}

// ------------------------------------------------------------------------------------------------------ guest-only server

describe('harness against the founder-controlled test session (no platform: guests)', () => {
  let server: TestServer;
  let base: string;

  async function api(
    path: string,
    body?: unknown,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): Promise<{ status: number; json: Record<string, any> }> {
    const res = await fetch(`${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  }

  beforeAll(async () => {
    // grace 0.5 s, then a bot plays the seat; the human may come back for 20 s (the harness's cut lasts 1 s)
    server = await startTestServer(
      { graceSeconds: 0.5, reconnectSeconds: 20 },
      { controlToken: TOKEN, controlPort: 0, controlHost: '127.0.0.1' },
    );
    base = `http://127.0.0.1:${server.control!.port}`;
  });
  afterAll(async () => {
    await server.close();
  });

  it('4 simulated clients, one cut and brought back: joined, ready, played, identical results, telemetry and RTT in the evidence', async () => {
    const opened = await api('/control/v1/session', {
      humans: 4,
      bots: 28,
      durationSec: 8,
      mode: 'deathmatch',
      evidence: 'simulated',
    });
    expect(opened.status).toBe(201);
    const roomCode = opened.json.session.roomCode as string;

    // the founder's side: start as soon as all four are in and ready (the strict rule: exactly the target, everyone ready)
    let startedByFounder = false;
    let maxWithTelemetry = 0;
    let lastState: Record<string, any> | null = null; // eslint-disable-line @typescript-eslint/no-explicit-any
    const founder = setInterval(() => {
      void (async () => {
        const s = (await api('/control/v1/state')).json?.session;
        if (!s) return;
        lastState = s;
        maxWithTelemetry = Math.max(
          maxWithTelemetry,
          s.members.filter((m: { telemetry: unknown }) => m.telemetry !== null).length,
        );
        if (
          !startedByFounder &&
          s.members.length === 4 &&
          s.members.every((m: { ready: boolean }) => m.ready)
        ) {
          startedByFounder = true;
          expect((await api('/control/v1/session/start', {})).status).toBe(200);
        }
      })();
    }, 150);

    const run = runHarness([
      '--no-platform',
      '--rumble',
      server.http,
      '--room',
      roomCode,
      '--clients',
      '4',
      '--prefix',
      'Sim',
      '--drop-count',
      '1',
      '--drop-at-sec',
      '2',
      '--drop-for-sec',
      '1',
      '--max-wait-sec',
      '20',
      '--stagger-ms',
      '20',
      '--linger-sec',
      '2',
      '--start-wait-sec',
      '60',
      '--results-wait-sec',
      '120',
    ]);
    const r = await run.done;
    clearInterval(founder);
    if (r.code !== 0) console.log(r.stdout.slice(-6000), r.stderr);
    if (process.env.HARNESS_TEST_OUT) writeFileSync(process.env.HARNESS_TEST_OUT, r.stdout); // to read the real output by eye

    // the harness: exit code, output discipline, summary
    expect(r.code).toBe(0);
    expect(r.stderr).toBe('');
    expect(r.stdout.split('\n').filter((l) => l && !l.startsWith('HARNESS '))).toEqual([]);
    expect(r.stdout).not.toContain(roomCode); // the room code is a secret: never printed
    expect(r.events[0]!.ev).toBe('started');
    expect(r.events.at(-1)!.ev).toBe('summary');
    for (const ev of ['joined', 'ready', 'matchStarted', 'dropped', 'reconnected', 'results'])
      expect(
        r.events.some((e) => e.ev === ev),
        ev,
      ).toBe(true);
    expect(r.events.filter((e) => e.ev === 'joined')).toHaveLength(4);
    expect(r.events.filter((e) => e.ev === 'ready')).toHaveLength(4);
    expect(r.events.filter((e) => e.ev === 'results')).toHaveLength(4);
    const s = r.summary;
    expect(s).toMatchObject({
      ok: true,
      kind: 'simulated-network-clients',
      realHumans: 0,
      clients: { requested: 4, joined: 4, ready: 4, seated: 4 },
      ticketsRefused: 0,
      matchesSeen: 1,
      resultsReceived: 4,
      resultsIdentical: true,
      resultRows: 32,
      drops: { attempted: 1, scheduled: 1, reconnected: 1, failed: 0, unplanned: 0 },
      errors: [],
    });
    expect(s.drops.maxMs).toBeGreaterThan(900); // the relay refused connections for 1 s
    expect(s.drops.maxMs).toBeLessThan(15_000);
    expect(s.rtt.samples).toBeGreaterThan(0);
    expect(s.rtt.p50).toBeGreaterThan(0);
    expect(s.frames.total).toBeGreaterThan(0);
    expect(s.frames.keyframes).toBeGreaterThan(0);
    expect(s.frames.bytes).toBeGreaterThan(0);
    expect(s.inputsSent).toBeGreaterThan(20);
    expect(s.telemetrySent).toBeGreaterThanOrEqual(4);
    expect(s.perClient).toHaveLength(4);
    expect(s.perClient.filter((c: { dropped?: boolean }) => c.dropped)).toHaveLength(1);
    expect(s.wallSeconds).toBeGreaterThan(0);
    expect(s.resultHash).toMatch(/^[0-9a-f]{12}$/);

    // the server's side, through the founder's control API
    expect(startedByFounder).toBe(true);
    // the session's state while the simulated clients were still in the room (the harness leaves after the results, and the room ends with its
    // last player): the founder's panel reads exactly this
    const session = lastState as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(session.matches[0].completed).toBe(true);
    expect(session.matches).toHaveLength(1);
    expect(session.matches[0]).toMatchObject({
      humansAtStart: 4,
      botsAtStart: 28,
      belowTarget: false,
      completed: true,
      resultRows: 32,
      evidence: 'simulated', // whatever the founder declared when opening the session; the harness cannot change it
      drops: 1,
      reconnects: 1,
    });
    expect(session.config.evidence).toBe('simulated');
    expect(maxWithTelemetry).toBe(4); // every simulated client's opt-in report reached the session's evidence
    const withTelemetry = (
      lastState as unknown as { members: Array<{ telemetry: Record<string, unknown> | null }> }
    ).members.filter((m) => m.telemetry !== null);
    expect(withTelemetry.length).toBeGreaterThan(0);
    for (const m of withTelemetry)
      expect(m.telemetry).toMatchObject({ device: 'other', browser: 'other', fps: 0, errors: 0 });
    expect(withTelemetry.some((m) => (m.telemetry as { rttP50Ms: number | null }).rttP50Ms! > 0)).toBe(true);

    await api('/control/v1/session/close', {});
    await until('room gone', () => server.metrics.roomCount === 0, 30_000);
  }, 180_000);

  it('exits 1 with a clear summary error when the room never appears', async () => {
    const started = Date.now();
    const run = runHarness([
      '--no-platform',
      '--rumble',
      server.http,
      '--room',
      'ZZZZZZ', // a well-formed code of a room that does not exist
      '--clients',
      '2',
      '--max-wait-sec',
      '3',
      '--stagger-ms',
      '10',
      '--linger-sec',
      '0',
    ]);
    const r = await run.done;
    expect(r.code).toBe(1);
    expect(Date.now() - started).toBeLessThan(30_000);
    expect(r.events.at(-1)!.ev).toBe('summary');
    expect(r.summary).toMatchObject({
      ok: false,
      kind: 'simulated-network-clients',
      realHumans: 0,
      clients: { requested: 2, joined: 0, ready: 0 },
      resultsReceived: 0,
      resultsIdentical: false,
    });
    expect(r.summary.errors.join('\n')).toMatch(/test room did not appear within 3 s/);
    expect(r.summary.joinFailures.map((f: { reason: string }) => f.reason)).toContain('room_unavailable');
    expect(r.stdout).not.toContain('ZZZZZZ');
  }, 60_000);

  it('refuses nonsense arguments before touching the network', async () => {
    const r = await runHarness(['--no-platform', '--room', 'ZZZZZZ', '--clients', '99']).done;
    expect(r.code).toBe(2);
    expect(r.stdout).toBe('');
    expect(r.stderr).toMatch(/--clients/);
    const noInvite = await runHarness(['--clients', '2']).done;
    expect(noInvite.code).toBe(2);
    expect(noInvite.stderr).toMatch(/--invite/);
  }, 30_000);
});

// ------------------------------------------------------------------------------------------------------ the real platform

const PLATFORM_READY =
  existsSync(fileURLToPath(new URL('../../player-platform/node_modules/jose', import.meta.url))) &&
  existsSync(fileURLToPath(new URL('../../player-platform/node_modules/@electric-sql', import.meta.url)));

describe.skipIf(!PLATFORM_READY)(
  'harness against the REAL player platform (invite gate, signup, test-session ticket)',
  () => {
    let platformHarness: { base: string; close(): Promise<void> } | null = null;
    let server: TestServer;
    let base: string;

    async function control(
      path: string,
      body?: unknown,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ): Promise<{ status: number; json: Record<string, any> }> {
      const res = await fetch(`${base}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: res.status, json: await res.json().catch(() => null) };
    }

    const INVITE = 'harness-invite-code-0123456789';
    const SECRET = 'harness-match-server-secret-0123456789abcdef';

    beforeAll(async () => {
      const { startHarness } = await import('../../player-platform/test/helpers');
      // the platform runs with its real invite gate; the test clock is a fake one, so the match server's link follows it
      platformHarness = await startHarness({
        PLATFORM_INVITE_REQUIRED: '1',
        PLATFORM_INVITE_CODES: INVITE,
        PLATFORM_MATCH_SERVER_SECRET: SECRET,
      });
      const { PlatformLink } = await import('../src/core/platform');
      const h = platformHarness as unknown as { clock: { now: Date } };
      const link = new PlatformLink(
        {
          jwksUrl: `${platformHarness.base}/.well-known/jwks.json`,
          audience: 'wahala-rumble',
          internalUrl: platformHarness.base,
          secret: SECRET,
          requireTicket: true, // as the hosted beta: nobody gets a seat without a platform ticket
        },
        { now: () => h.clock.now.getTime(), fetch: (url, init) => fetch(url, init) },
      );
      server = await startTestServer(
        { graceSeconds: 0.5, reconnectSeconds: 20 },
        { controlToken: TOKEN, controlPort: 0, controlHost: '127.0.0.1', platform: link },
      );
      base = `http://127.0.0.1:${server.control!.port}`;
    }, 60_000);
    afterAll(async () => {
      await server?.close();
      await platformHarness?.close();
    });

    it('3 clients sign up with the invite, wait for the room (404 until opened), get tickets, join as verified players and share the results', async () => {
      let startedByFounder = false;
      let verified = 0;
      const founder = setInterval(() => {
        void (async () => {
          const s = (await control('/control/v1/state')).json?.session;
          if (!s) return;
          verified = Math.max(verified, s.members.filter((m: { verified: boolean }) => m.verified).length);
          if (
            !startedByFounder &&
            s.members.length === 3 &&
            s.members.every((m: { ready: boolean }) => m.ready)
          ) {
            startedByFounder = true;
            await control('/control/v1/session/start', {});
          }
        })();
      }, 150);

      const run = runHarness([
        '--platform',
        platformHarness!.base,
        '--rumble',
        server.http,
        '--invite',
        INVITE,
        '--clients',
        '3',
        '--max-wait-sec',
        '60',
        '--stagger-ms',
        '20',
        '--linger-sec',
        '2',
        '--start-wait-sec',
        '60',
        '--results-wait-sec',
        '120',
      ]);
      // the founder opens the room a few seconds AFTER the harness began asking: the first answers are 404
      await new Promise((r) => setTimeout(r, 3500));
      const opened = await control('/control/v1/session', {
        humans: 3,
        bots: 29,
        durationSec: 8,
        evidence: 'simulated',
      });
      expect(opened.status).toBe(201);
      const roomCode = opened.json.session.roomCode as string;
      const r = await run.done;
      clearInterval(founder);
      if (r.code !== 0) console.log(r.stdout.slice(-4000), r.stderr);

      expect(r.code).toBe(0);
      expect(r.summary).toMatchObject({
        ok: true,
        mode: 'platform',
        clients: { requested: 3, joined: 3, ready: 3 },
        ticketsRefused: 0,
        resultsReceived: 3,
        resultsIdentical: true,
        resultRows: 32,
      });
      expect(r.summary.ticketNotOpenYet).toBeGreaterThan(0); // it really waited for the founder
      expect(verified).toBe(3); // every seat was admitted with a verified platform ticket
      // nothing secret in the output
      expect(r.stdout).not.toContain(INVITE);
      expect(r.stdout).not.toContain(roomCode);
      expect(r.stdout).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/); // no token or ticket (JWT) text
      await control('/control/v1/session/close', {});
    }, 180_000);
  },
);
