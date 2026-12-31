/**
 * The hosted-beta tooling (docs/ops/HOSTED_BETA.md): the pure helpers (monitoring sample, secret-leak matcher, launcher arguments, join link),
 * and invariants of the generated edge file and compose overlay that must never regress: what is public, what is not, what is published.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs helpers without type declarations
import { sampleOf } from '../../ops/monitoring/samples.mjs';
// @ts-expect-error plain .mjs helpers without type declarations
import { findLeaks, secretNeedles } from '../../ops/hosted/leak-check.mjs';
// @ts-expect-error plain .mjs helpers without type declarations
import { HIDDEN_PATHS, PANEL_PATHS } from '../../ops/hosted/public-check.mjs';
// @ts-expect-error plain .mjs helpers without type declarations
import { envValue, hostedInvitation, parseArgs } from '../../scripts/hosted/control-centre.mjs';

const root = resolve(__dirname, '../..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

describe('monitoring sample', () => {
  const rumble = {
    process: {
      uptimeSec: 90,
      cpuPercentSinceLastRead: 41.5,
      memoryUsage: { rss: 173_400_000 },
      eventLoopDelayMs: { p99: 3.2 },
    },
    rooms: [
      {
        phase: 'playing',
        humans: 2,
        connectedHumans: 1,
        ticks: { dropped: 2, stepMs: { p99: 9.5 }, timerLatenessMs: { p99: 4 } },
        net: { drops: 1, reconnections: 1, botTakeovers: 1, kicks: 0, invalidMessages: 3 },
        matches: { started: 1, finished: 0 },
      },
      {
        phase: 'lobby',
        humans: 1,
        connectedHumans: 1,
        ticks: { dropped: 0, stepMs: { p99: 1 }, timerLatenessMs: { p99: 12 } },
        net: { drops: 0 },
      },
    ],
    limits: { refused: { rate: 4 } },
  };
  it('flattens one match-server snapshot and one platform snapshot into a single line of numbers', () => {
    const s = sampleOf('2026-12-19T00:00:00.000Z', rumble, {
      process: { rssMb: 60 },
      requests: { total: 10, errors5xx: 0, rateLimited: 2 },
      latencyMs: { p95: 7 },
      db: { waiting: 0 },
    });
    expect(s).toMatchObject({
      rooms: 2,
      playingRooms: 1,
      humans: 3,
      connectedHumans: 2,
      rssMb: 173,
      cpuPct: 41.5,
      loopP99Ms: 3.2,
      stepP99MsMax: 9.5,
      latenessP99MsMax: 12,
      droppedTicks: 2,
      drops: 1,
      reconnections: 1,
      botTakeovers: 1,
      invalidMessages: 3,
      matchesStarted: 1,
      refused: { rate: 4 },
      platform: { requests: 10, rateLimited: 2, p95Ms: 7, dbWaiting: 0 },
    });
    expect(JSON.stringify(s)).not.toMatch(/\n/);
  });
  it('still produces a sample when the platform or the match server could not be read', () => {
    expect(sampleOf('t', null, null)).toMatchObject({
      rooms: 0,
      humans: 0,
      rssMb: null,
      cpuPct: null,
      platform: null,
    });
    expect(sampleOf('t', rumble, null).platform).toBeNull();
  });
  it('carries nothing that identifies a player (no names, codes, addresses or tokens)', () => {
    const keys = JSON.stringify(Object.keys(sampleOf('t', rumble, null)));
    expect(keys).not.toMatch(/name|code|ip|token|nick/i);
  });
});

describe('secret leak matcher', () => {
  const secrets = secretNeedles({
    admin_token: 'A'.repeat(8) + 'b'.repeat(40),
    invite_codes: 'wb-0123456789abcdef\nwb-fedcba9876543210\n',
    handoff_private_key:
      '-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIKeyBodyOnlyHereAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n-----END PRIVATE KEY-----\n',
    short: 'tiny',
  });
  it('ignores values too short to be secrets', () => {
    expect(secrets.map((s: { name: string }) => s.name)).not.toContain('short');
  });
  it('finds a planted secret in plain, base64 and PEM-body form, and names it (never prints the value)', () => {
    expect(findLeaks(secrets, Buffer.from('log line token=' + 'A'.repeat(8) + 'b'.repeat(40)))).toEqual([
      'admin_token',
    ]);
    expect(
      findLeaks(secrets, Buffer.from(Buffer.from('A'.repeat(8) + 'b'.repeat(40)).toString('base64'))),
    ).toEqual(['admin_token']);
    expect(findLeaks(secrets, Buffer.from('x wb-fedcba9876543210 y'))).toEqual(['invite_codes']);
    expect(
      findLeaks(secrets, Buffer.from('MC4CAQAwBQYDK2VwBCIEIKeyBodyOnlyHereAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),
    ).toEqual(['handoff_private_key']);
  });
  it('reports nothing for an innocent buffer', () => {
    expect(findLeaks(secrets, Buffer.from('{"ok":true,"edge":true} GET /health 200'))).toEqual([]);
  });
});

describe('Control Centre launcher', () => {
  it('accepts only known --name value pairs and tolerates --show-link', () => {
    expect(parseArgs(['--state', '/s', '--port', '18077', '--show-link'])).toEqual({
      state: '/s',
      port: '18077',
    });
    expect(() => parseArgs(['--listen', '0.0.0.0'])).toThrow(/unknown/);
    expect(() => parseArgs(['--port'])).toThrow(/incomplete/);
  });
  it('reads the last KEY=value of an env file', () => {
    expect(envValue('A=1\nPUBLIC_WEB_URL=https://a\nPUBLIC_WEB_URL=https://b\n', 'PUBLIC_WEB_URL')).toBe(
      'https://b',
    );
    expect(envValue('A=1', 'B')).toBe('');
  });
  it('builds a join link whose code sits in the URL fragment', () => {
    const t = { x: { n: 3, invite: 'wb-0123456789abcdef' } };
    const inv = hostedInvitation(t, 't3', 'https://beta.example.com');
    expect(inv.link).toBe('https://beta.example.com/#join=wb-0123456789abcdef');
    expect(new URL(inv.link).search).toBe('');
    expect(hostedInvitation(t, 't9', 'https://beta.example.com')).toBeNull();
  });
  it('binds to the loopback only', () => {
    expect(read('scripts/hosted/control-centre.mjs')).toMatch(/127\.0\.0\.1/);
    expect(read('scripts/hosted/control-centre.mjs')).not.toMatch(/0\.0\.0\.0/);
  });
});

describe('the public check covers every admin-looking path', () => {
  const hidden = (HIDDEN_PATHS as [string, string][]).map(([, p]) => p);
  it.each(['/metrics', '/ready', '/debug', '/admin/', '/internal/', '/control/'])(
    'requires %s to be 404',
    (p) => {
      expect(hidden.some((h) => h.startsWith(p))).toBe(true);
    },
  );
  it('checks that the Control Centre API is not served', () => {
    expect(PANEL_PATHS).toEqual(expect.arrayContaining(['/api/state', '/api/tests']));
  });
});

describe('hosted edge file', () => {
  const conf = read('ops/edge/nginx.hosted.conf');
  it('answers 404 for every admin, control and metrics path', () => {
    for (const re of [
      /location = \/metrics \{ return 404; \}/,
      /location \/debug\s+\{ return 404; \}/,
      /location \/internal\/ \{ return 404; \}/,
      /location \/admin\/\s+\{ return 404; \}/,
      /location = \/ready\s+\{ return 404; \}/,
      /location \/control\/ \{ return 404; \}/,
    ])
      expect(conf).toMatch(re);
  });
  it('serves the page read-only from /srv/game and sends only websocket upgrades to the match server', () => {
    expect(conf).toMatch(/root \/srv\/game/);
    expect(conf).toMatch(/\$http_upgrade = websocket/);
    expect(conf).toMatch(/location @ws/);
  });
  it('sets the security headers and has no proxy to the control port', () => {
    expect(conf).toMatch(/Strict-Transport-Security/);
    expect(conf).toMatch(/X-Content-Type-Options/);
    expect(conf).not.toMatch(/2568/);
  });
});

describe('hosted compose overlay', () => {
  const y = read('ops/hosted/compose.hosted.yml');
  it('publishes only the control bridge, on the host loopback', () => {
    const blocks = [...y.matchAll(/^ {4}ports:\n((?: {6}- .*\n)+)/gm)].flatMap((m) =>
      m[1].trim().split('\n'),
    );
    const ports = blocks.map((l) => l.trim());
    expect(ports.length).toBe(1);
    expect(ports[0]).toMatch(/127\.0\.0\.1:\$\{CONTROL_RUMBLE_PORT:-18090\}:8090/);
  });
  it('keeps the control token out of environment variables (it is read from a secret file)', () => {
    expect(y).not.toMatch(/RUMBLE_CONTROL_TOKEN:\s/);
    expect(y).toMatch(/cat \/run\/secrets\/rumble_control_token/);
  });
  it('pins the hosted ticket scope and caps in the platform environment', () => {
    expect(y).toMatch(/PLATFORM_TICKET_SCOPE: \$\{PLATFORM_TICKET_SCOPE:-all\}/);
    expect(y).toMatch(/PLATFORM_GUEST_HOURLY_CAP/);
  });
  it('the operator tool defaults the hosted profile to the safe scope', () => {
    const sh = read('ops/hosted/wahala-hosted.sh');
    expect(sh).toMatch(/PLATFORM_TICKET_SCOPE=test-session/);
    expect(sh).toMatch(/INVITE_ONLY=1/);
  });
});

describe('Quick Match and the HTTPS admin entry in the hosted settings', () => {
  it('the overlay passes every Quick Match setting, defaulting to OFF, and init writes them ON for a hosted beta', () => {
    const compose = read('ops/hosted/compose.hosted.yml');
    for (const k of [
      'RUMBLE_QUICK_MATCH',
      'RUMBLE_QUICK_MAX_HUMANS',
      'RUMBLE_QUICK_MAX_PLAYING',
      'RUMBLE_QUICK_FILL_SEC',
      'RUMBLE_QUICK_DURATION_SEC',
    ])
      expect(compose).toContain(`${k}: \${${k}:-`);
    expect(compose).toContain('RUMBLE_QUICK_MATCH: ${RUMBLE_QUICK_MATCH:-0}');
    const op = read('ops/hosted/wahala-hosted.sh');
    expect(op).toContain('RUMBLE_QUICK_MATCH=1');
    expect(op).toMatch(/quick\) cmd_quick/);
    const example = read('ops/env/hosted.env.example');
    expect(example).toMatch(/^RUMBLE_QUICK_MATCH=1$/m);
    expect(example).toMatch(/^RUMBLE_QUICK_MAX_PLAYING=1$/m);
  });
  it('Quick Match leaves a match slot free for organised tests by default', () => {
    const example = read('ops/env/hosted.env.example');
    const playing = Number(/^RUMBLE_MAX_PLAYING_ROOMS=(\d+)$/m.exec(example)?.[1]);
    const casual = Number(/^RUMBLE_QUICK_MAX_PLAYING=(\d+)$/m.exec(example)?.[1]);
    expect(casual).toBeLessThan(playing);
  });
  it('the web-admin hashes and authenticator keys are secrets for the leak check; the admin port and sign-in are never public paths', () => {
    const file = JSON.stringify({
      version: 1,
      users: {
        founder: {
          role: 'owner',
          pwHash: 'scrypt$32768$8$1$SALTSALTSALTSALT$HASHHASHHASHHASHHASH',
          totpSecret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
        },
      },
    });
    const secrets = secretNeedles({ 'admins.json': file });
    expect(findLeaks(secrets, Buffer.from('log line JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP end'))).toEqual([
      'admins.json',
    ]);
    expect(
      findLeaks(secrets, Buffer.from('x scrypt$32768$8$1$SALTSALTSALTSALT$HASHHASHHASHHASHHASH')),
    ).toEqual(['admins.json']);
    expect(findLeaks(secrets, Buffer.from('an ordinary log line'))).toEqual([]);
    expect(PANEL_PATHS).toContain('/login');
    expect(read('ops/edge/nginx.hosted.conf')).not.toMatch(/8444|\/login|admin-gate/);
    expect(read('ops/hosted/compose.hosted.yml')).not.toMatch(/8444|18444|admin-gate/);
  });
});

describe('an edge that serves the page itself', () => {
  // seen on the hosted stack: without the type map every script is text/plain, and with nosniff the game never leaves its loading splash
  it.each(['ops/edge/nginx.hosted.conf', 'ops/edge/nginx.tunnel.conf'])('%s knows the file types', (p) => {
    const http = read(p).split(/^\s*server \{/m)[0]!;
    expect(read(p)).toContain('/srv/game');
    expect(http).toMatch(/^\s*include \/etc\/nginx\/mime\.types;/m);
    expect(http).toMatch(/^\s*gzip on;/m);
  });
});
