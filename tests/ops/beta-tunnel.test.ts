/**
 * The pure helpers of the founder-laptop tunnel launcher (scripts/beta-tunnel/lib.mjs): the address cloudflared prints, tester emails, the
 * generated nginx files (nothing but hex and a safe host name can reach them), versions, and the edge log summary.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allowedMailArgs,
  allowedMailSupport,
  buildCloudflaredArgs,
  credentialLines,
  extractTunnelUrl,
  helpMentionsAllowedMail,
  isInviteCode,
  isSafeHost,
  isToken,
  newInviteCode,
  newProbePath,
  newToken,
  panelLineUrl,
  parseEmails,
  parseVersion,
  redactEmails,
  renderGateConf,
  renderHostConf,
  renderTunnelEnv,
  summariseEdge,
  testerLink,
  versionAtLeast,
  // @ts-expect-error plain ESM without types
} from '../../scripts/beta-tunnel/lib.mjs';
// @ts-expect-error plain ESM without types
import { allowedFromArgs } from '../../scripts/beta-tunnel/simulate.mjs';

describe('cloudflared output', () => {
  it('finds the quick tunnel address in the box cloudflared prints, lower-cased', () => {
    const text =
      '2026-11-28 INF |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):\n2026 INF |  https://Rapid-Fox-Lagos-Demo.trycloudflare.com  |\n';
    expect(extractTunnelUrl(text)).toEqual({
      url: 'https://rapid-fox-lagos-demo.trycloudflare.com',
      host: 'rapid-fox-lagos-demo.trycloudflare.com',
    });
  });
  it('ignores everything else, including look-alike hosts and other schemes', () => {
    for (const t of [
      '',
      'nothing here',
      'http://a-b.trycloudflare.com',
      'https://trycloudflare.com',
      'https://a-b.trycloudflare.com.evil.example',
      'https://api.trycloudflare.com/tunnel',
    ]) {
      expect(extractTunnelUrl(t), t).toBeNull();
    }
  });
});

describe('testers and tokens', () => {
  it('parses emails from commas, spaces and lines, lower-cases, removes duplicates and reports the bad ones', () => {
    const r = parseEmails('Ada@Example.com, bayo@example.com\n  ada@example.com; nope ; c@d');
    expect(r.good).toEqual(['ada@example.com', 'bayo@example.com']);
    expect(r.bad).toEqual(['nope', 'c@d']);
  });
  it('tokens are 128 random bits of hex; invite codes follow the platform format', () => {
    const t = newToken();
    expect(isToken(t)).toBe(true);
    expect(newToken()).not.toBe(t);
    expect(isToken('xyz')).toBe(false);
    expect(isToken(`${t}\n`)).toBe(false);
    const c = newInviteCode();
    expect(c).toMatch(/^wb-[0-9a-f]{16}$/);
    expect(isInviteCode(c)).toBe(true);
    expect(isInviteCode('short')).toBe(false);
    expect(isInviteCode('has space in it ok')).toBe(false);
  });
  it('a tester link opens the gate on the tunnel address', () => {
    expect(testerLink('https://a-b.trycloudflare.com', 'f'.repeat(32))).toBe(
      `https://a-b.trycloudflare.com/__enter?k=${'f'.repeat(32)}`,
    );
  });
});

describe('the generated nginx files', () => {
  it('the gate lists exactly the given tokens in both maps and denies everyone else by default', () => {
    const a = newToken();
    const b = newToken();
    const conf = renderGateConf([a, b]);
    expect(conf).toContain('map $cookie_wahala_gate $gate_ok {\n  default 0;');
    expect(conf).toContain('map $arg_k $enter_ok {\n  default 0;');
    expect(conf.split(`"${a}" 1;`)).toHaveLength(3); // once in each map
    expect(conf.split(`"${b}" 1;`)).toHaveLength(3);
    // nobody listed: both maps are empty and refuse everyone
    expect(renderGateConf([])).not.toMatch(/ 1;/);
  });
  it('refuses to write anything but a hex token or a safe host name (no nginx syntax can be injected)', () => {
    for (const bad of ['"; deny all; "', 'abc', 'g'.repeat(32), `${'a'.repeat(31)}\n`])
      expect(() => renderGateConf([bad])).toThrow();
    expect(() => renderHostConf('a-b.trycloudflare.com')).not.toThrow();
    for (const bad of ['', 'a b.com', 'a.com"; return 200; "', 'a.com/', '-a.com', 'localhost'])
      expect(() => renderHostConf(bad), bad).toThrow();
    expect(renderHostConf('a-b.trycloudflare.com')).toContain('"a-b.trycloudflare.com" 1;');
    expect(isSafeHost('127.0.0.1')).toBe(true); // an address is a legal host name in this file (the launcher only ever passes the tunnel's)
  });
  it('the settings file carries the tunnel origin to both servers, the 2-match limit, invite-only, and refuses odd input', () => {
    const env = renderTunnelEnv({
      origin: 'https://a-b.trycloudflare.com',
      port: 18080,
      stateDir: '/s',
      distDir: '/d',
      uid: 501,
      gid: 20,
    });
    expect(env).toContain('GAME_ORIGINS=https://a-b.trycloudflare.com\n');
    expect(env).toContain('PUBLIC_WEB_URL=https://a-b.trycloudflare.com\n');
    expect(env).toContain('INVITE_ONLY=1');
    expect(env).toContain('RUMBLE_MAX_PLAYING_ROOMS=2');
    expect(env).toContain('PLATFORM_GUEST_ONLY=1');
    expect(() =>
      renderTunnelEnv({ origin: 'http://a.com', port: 18080, stateDir: '/s', distDir: '/d', uid: 1, gid: 1 }),
    ).toThrow();
    expect(() =>
      renderTunnelEnv({
        origin: 'https://a.com/x',
        port: 18080,
        stateDir: '/s',
        distDir: '/d',
        uid: 1,
        gid: 1,
      }),
    ).toThrow();
    expect(() =>
      renderTunnelEnv({ origin: 'https://a.com', port: 80, stateDir: '/s', distDir: '/d', uid: 1, gid: 1 }),
    ).toThrow();
  });
});

describe('versions and cloudflared options', () => {
  it('reads the versions Docker and cloudflared print', () => {
    expect(parseVersion('Docker Compose version v5.6.1')).toEqual([5, 6, 1]);
    expect(parseVersion('v2.29.1-desktop.1')).toEqual([2, 29, 1]);
    expect(parseVersion('cloudflared version 2025.11.1 (built 2025-11-07)')).toEqual([2025, 11, 1]);
    expect(parseVersion('no digits')).toBeNull();
    expect(versionAtLeast([2, 24, 0], [2, 24, 0])).toBe(true);
    expect(versionAtLeast([2, 23, 9], [2, 24, 0])).toBe(false);
    expect(versionAtLeast([5, 0, 0], [2, 24, 0])).toBe(true);
    expect(versionAtLeast(null, [2, 24, 0])).toBe(false);
  });
  it('detects the --allowed-mail option only when the help text really lists it', () => {
    expect(
      helpMentionsAllowedMail('OPTIONS:\n   --url value\n   --allowed-mail value  only these emails'),
    ).toBe(true);
    expect(helpMentionsAllowedMail('OPTIONS:\n   --url value\n   --protocol value')).toBe(false);
    expect(helpMentionsAllowedMail(undefined)).toBe(false);
  });
});

describe('edge log summary', () => {
  it('counts requests per route and the refusals, from the lines the tunnel edge writes', () => {
    const lines = [
      '2026-11-28T10:00:00+00:00 41.58.1.2 "GET page_or_ws" 200 0.001 up=- bytes=1200',
      '2026-11-28T10:00:01+00:00 41.58.1.2 "POST matchmake" 403 0.004 up=0.003 bytes=200',
      '2026-11-28T10:00:02+00:00 8.8.8.8 "GET page_or_ws" 403 0.000 up=- bytes=500',
      '2026-11-28T10:00:03+00:00 8.8.8.8 "GET page_or_ws" 421 0.000 up=- bytes=20',
      '2026-11-28T10:00:04+00:00 8.8.8.8 "POST matchmake" 429 0.000 up=- bytes=80',
      '2026-11-28T10:00:05+00:00 8.8.8.8 "GET metrics" 404 0.000 up=- bytes=10',
      '2026-11-28T10:00:06+00:00 41.58.1.2 "GET platform_api" 502 0.100 up=- bytes=10',
      'wahala-tunnel-edge-1  | 2026-11-28T10:00:07+00:00 41.58.1.2 "GET static" 200 0.001 up=- bytes=1',
      'not a log line',
    ];
    const s = summariseEdge(lines);
    expect(s.total).toBe(8);
    expect(s.byRoute).toMatchObject({ page_or_ws: 3, matchmake: 2, metrics: 1, platform_api: 1, static: 1 });
    expect(s.refused).toEqual({ gate403: 2, wrongHost421: 1, limited429: 1, notFound404: 1 });
    expect(s.serverErrors).toBe(1);
  });
});

describe("Cloudflare's email check (cloudflared --allowed-mail)", () => {
  const withOption =
    'OPTIONS:\n   --url value   Connect to a local webserver\n   --allowed-mail value   Allow only these email addresses\n';
  it("is detected from the installed cloudflared's own help text, never assumed", () => {
    expect(allowedMailSupport(withOption)).toEqual({ supported: true, style: 'repeat' });
    expect(allowedMailSupport('OPTIONS:\n   --url value  x')).toMatchObject({ supported: false });
    expect(allowedMailSupport('')).toMatchObject({ supported: false });
    expect(helpMentionsAllowedMail('--allowed-mailing-list')).toBe(false); // a longer, different option is not it
  });
  it('reads how several addresses are given from the same text; without a hint it repeats the option (a wrong guess locks people out, never in)', () => {
    expect(allowedMailSupport('--allowed-mail value   Comma separated list of emails').style).toBe('comma');
    expect(allowedMailSupport('--allowed-mail value   Allow an email').style).toBe('repeat');
  });
  it('builds the arguments for every allowed address and refuses anything that is not an address', () => {
    expect(allowedMailArgs(['a@example.com', 'b@example.org'], 'repeat')).toEqual([
      '--allowed-mail',
      'a@example.com',
      '--allowed-mail',
      'b@example.org',
    ]);
    expect(allowedMailArgs(['a@example.com', 'b@example.org'], 'comma')).toEqual([
      '--allowed-mail',
      'a@example.com,b@example.org',
    ]);
    expect(() => allowedMailArgs([])).toThrow();
    for (const bad of ['x; rm -rf /', '--url', 'a@b', 'a b@example.com', '$(id)@example.com'])
      expect(() => allowedMailArgs([bad])).toThrow();
  });
  it("puts the email check on the cloudflared command line, in front of the founder's own extras, and keeps the tunnel to the local entrance only", () => {
    const args = buildCloudflaredArgs({
      port: 18080,
      protocol: 'http2',
      mailArgs: allowedMailArgs(['a@example.com']),
      extra: ['--loglevel', 'debug'],
    });
    expect(args).toEqual([
      'tunnel',
      '--no-autoupdate',
      '--url',
      'http://127.0.0.1:18080',
      '--allowed-mail',
      'a@example.com',
      '--protocol',
      'http2',
      '--loglevel',
      'debug',
    ]);
  });
  it('the simulator reads exactly the arguments the launcher builds (so the access model tests the real builder)', () => {
    const emails = ['Ada@Example.com', 'bayo@example.com'];
    expect(allowedFromArgs(allowedMailArgs(emails, 'repeat')).sort()).toEqual([
      'ada@example.com',
      'bayo@example.com',
    ]);
    expect(allowedFromArgs(allowedMailArgs(emails, 'comma')).sort()).toEqual([
      'ada@example.com',
      'bayo@example.com',
    ]);
    expect(allowedFromArgs(['--url', 'x'])).toEqual([]);
  });
  it('never lets an email address into a saved log', () => {
    const text =
      'args --allowed-mail ada@example.com,bayo.t@mail.example.ng --x\nuser=chidi@a.io logged in; a@b is not one';
    const clean = redactEmails(text);
    expect(clean).not.toMatch(/ada@|bayo|chidi/);
    expect(clean).toContain('<email>');
    expect(clean).toContain('a@b is not one');
  });
  it('probe paths are random, safe and recognised by the edge as the probe route', () => {
    const a = newProbePath();
    expect(a).toMatch(/^\/__probe-[0-9a-f]{12}$/);
    expect(newProbePath()).not.toBe(a);
    expect(readFileSync('ops/edge/nginx.tunnel.conf', 'utf8')).toMatch(/~\^\/__probe\s+probe;/);
    const s = summariseEdge([
      '2026-11-28T10:00:00+00:00 8.8.8.8 "GET probe" 403 0.000 up=- bytes=1',
      '2026-11-28T10:00:01+00:00 41.1.1.1 "GET page_or_ws" 101 5.000 up=5 bytes=9',
    ]);
    expect(s.probes).toBe(1);
    expect(s.upgrades).toBe(1);
  });
  it("the entrance hides the visitor's verified email and every cookie from the services behind it", () => {
    const conf = readFileSync('ops/edge/nginx.tunnel.conf', 'utf8');
    const blocks = conf
      .split(/\n\s*location /)
      .slice(1)
      .filter((b) => /proxy_pass/.test(b));
    expect(blocks.length).toBeGreaterThanOrEqual(6);
    for (const b of blocks) {
      expect(b).toMatch(/proxy_set_header Cf-Access-Authenticated-User-Email "";/);
      expect(b).toMatch(/proxy_set_header Cf-Access-Jwt-Assertion "";/);
    }
    expect(conf).not.toMatch(/\$http_cf_access|\$cookie_cf_authorization/); // nothing logs or branches on them
  });
});

describe('the launcher command `check` (no Docker, no network)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wahala-fake-cf-'));
  const fake = (name: string, withMail: boolean): string => {
    const file = join(dir, name);
    writeFileSync(
      file,
      `#!/bin/sh\ncase "$*" in\n  *--version*) echo "cloudflared version 2099.1.0";;\n  *) printf '%s\\n' "   --url value  x" ${withMail ? `"   --allowed-mail value  allow" ` : ''};;\nesac\n`,
    );
    chmodSync(file, 0o755);
    return file;
  };
  const run = (bin: string): { code: number | null; text: string } => {
    const r = spawnSync('node', ['scripts/beta-tunnel.mjs', 'check'], {
      encoding: 'utf8',
      env: { ...process.env, BETA_TUNNEL_CLOUDFLARED: bin, BETA_TUNNEL_STATE: join(dir, 'state') },
    });
    return { code: r.status, text: `${r.stdout}${r.stderr}` };
  };
  it('fails safely with an instruction to update when cloudflared has no email option', () => {
    const r = run(fake('old', false));
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/does not have the email option/);
    expect(r.text).toMatch(/brew upgrade cloudflared/);
  });
  it('passes when the option is listed, and says it only read the help', () => {
    const r = run(fake('new', true));
    expect(r.code).toBe(0);
    expect(r.text).toMatch(/--allowed-mail is there/);
  });
  it('fails clearly when cloudflared is not installed at all', () => {
    const r = run(join(dir, 'does-not-exist'));
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/not installed/);
  });
});

describe('what the Terminal prints about credentials (docs/ops/MAC_FIRST_TEST.md)', () => {
  const origin = 'https://a-b-c.trycloudflare.com';
  const token = 'a1'.repeat(16);
  const testers = { 'ada@example.com': { id: 't1', token }, 'bayo@example.org': { id: 't2', token: 'b2'.repeat(16) } };
  const invites = ['wb-0123456789abcdef', 'wb-fedcba9876543210'];
  const panel = 'http://127.0.0.1:18091/?k=' + 'c3'.repeat(16);

  it('by default prints every private link, email and invite code (unchanged behaviour)', () => {
    const text = credentialLines({ origin, testers, invites, hide: false }).join('\n');
    expect(text).toContain('Send each tester THEIR OWN link');
    expect(text).toContain(`ada@example.com\n    ${testerLink(origin, token)}`);
    expect(text).toContain('  wb-0123456789abcdef');
    expect(text).toContain('  wb-fedcba9876543210');
    expect(text).toContain('npm run beta:tunnel:invite -- new');
    expect(panelLineUrl(panel, false)).toBe(panel);
  });

  it('with --hide-credentials prints no email, private link, invite code or Control Centre key', () => {
    const text = credentialLines({ origin, testers, invites, hide: true }).join('\n');
    expect(text).toContain('Testers on the list: 2');
    expect(text).toContain('Copy invitation');
    for (const secret of ['ada@example.com', 'bayo@example.org', token, 'b2'.repeat(16), '__enter', 'wb-0123456789abcdef', 'wb-fedcba9876543210', 'k='])
      expect(text).not.toContain(secret);
    const shown = panelLineUrl(panel, true);
    expect(shown).toBe('http://127.0.0.1:18091/');
    expect(shown).not.toContain('c3'.repeat(16));
  });
});
