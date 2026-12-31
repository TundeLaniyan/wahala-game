/**
 * The HTTPS entry to the hosted Control Centre (docs/ops/HOSTED_ADMIN_ACCESS.md): the authentication pieces (TOTP vectors from RFC 6238,
 * generated passwords, lockouts, sessions, roles) and the gate itself in front of a stand-in panel on loopback.
 */
import http from 'node:http';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs helpers without type declarations
import * as auth from '../../scripts/hosted/admin-auth.mjs';
// @ts-expect-error plain .mjs helpers without type declarations
import { authorise, createGate } from '../../scripts/hosted/admin-gate.mjs';

const RFC_KEY = auth.base32Encode(Buffer.from('12345678901234567890'));

describe('TOTP (RFC 6238 test vectors, SHA-1)', () => {
  it('matches the published codes', () => {
    expect(RFC_KEY).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    for (const [t, code] of [
      [59, '287082'],
      [1111111109, '081804'],
      [1111111111, '050471'],
      [1234567890, '005924'],
      [2000000000, '279037'],
    ] as const)
      expect(auth.totpAt(RFC_KEY, Math.floor(t / 30))).toBe(code);
  });
  it('base32 round-trips and refuses junk', () => {
    const b = Buffer.from([0, 1, 2, 250, 255, 7, 8, 9, 10, 11]);
    expect(auth.base32Decode(auth.base32Encode(b))).toEqual(b);
    expect(() => auth.base32Decode('not*base32')).toThrow();
  });
  it('accepts one step of clock drift either way, nothing further, and never a code twice', () => {
    const now = 1111111109 * 1000;
    const step = auth.stepOf(now);
    expect(auth.checkTotp(RFC_KEY, auth.totpAt(RFC_KEY, step), now)).toBe(step);
    expect(auth.checkTotp(RFC_KEY, auth.totpAt(RFC_KEY, step - 1), now)).toBe(step - 1);
    expect(auth.checkTotp(RFC_KEY, auth.totpAt(RFC_KEY, step + 1), now)).toBe(step + 1);
    expect(auth.checkTotp(RFC_KEY, auth.totpAt(RFC_KEY, step - 2), now)).toBeNull();
    expect(auth.checkTotp(RFC_KEY, auth.totpAt(RFC_KEY, step + 2), now)).toBeNull();
    // replay: once step N was accepted, N and everything older is refused
    expect(auth.checkTotp(RFC_KEY, auth.totpAt(RFC_KEY, step), now, step)).toBeNull();
    expect(auth.checkTotp(RFC_KEY, auth.totpAt(RFC_KEY, step - 1), now, step)).toBeNull();
    expect(auth.checkTotp(RFC_KEY, auth.totpAt(RFC_KEY, step + 1), now, step)).toBe(step + 1);
    for (const junk of ['', 'abcdef', '12345', '1234567', undefined, null])
      expect(auth.checkTotp(RFC_KEY, junk, now)).toBeNull();
    expect(
      auth.checkTotp(
        RFC_KEY,
        ` ${auth.totpAt(RFC_KEY, step).slice(0, 3)} ${auth.totpAt(RFC_KEY, step).slice(3)} `,
        now,
      ),
    ).toBe(step);
  });
});

describe('passwords', () => {
  it('are generated (20 symbols, 100 bits), never repeat, and are stored only as a salted scrypt hash', () => {
    const a = auth.generatePassword();
    expect(a).toMatch(/^([A-HJ-NP-Z2-9]{4}-){4}[A-HJ-NP-Z2-9]{4}$/);
    expect(auth.generatePassword()).not.toBe(a);
    const h = auth.hashPassword(a);
    expect(h).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(h).not.toContain(a.replace(/-/g, ''));
    expect(auth.hashPassword(a)).not.toBe(h); // fresh salt
    expect(auth.verifyPassword(a, h)).toBe(true);
    expect(auth.verifyPassword(a.toLowerCase().replace(/-/g, ' '), h)).toBe(true); // what a phone keyboard does
    expect(auth.verifyPassword('AAAA-AAAA-AAAA-AAAA-AAAA', h)).toBe(false);
    for (const bad of ['', 'scrypt$1$2', undefined, 'plain', 'scrypt$1$8$1$AA$AA'])
      expect(auth.verifyPassword(a, bad)).toBe(false);
  });
});

describe('the user file', () => {
  const dirs: string[] = [];
  const tmp = () => (dirs.push(mkdtempSync(join(tmpdir(), 'admin-'))), dirs[dirs.length - 1]!);
  afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

  it('creates, lists, re-keys and removes; the file is private and holds no password', () => {
    const file = join(tmp(), 'secrets/admins.json');
    const s = new auth.AdminStore(file);
    const c = s.add('founder', 'owner');
    expect(c.password).toMatch(/^[A-Z2-9-]{24}$/);
    expect(c.otpauth).toMatch(/^otpauth:\/\/totp\/.*secret=[A-Z2-7]+&issuer=/);
    expect((statSync(file).mode & 0o777).toString(8)).toBe('600');
    expect(readFileSync(file, 'utf8')).not.toContain(c.password.replace(/-/g, ''));
    expect(s.get('founder')).toMatchObject({ role: 'owner' });
    expect(() => s.add('founder')).toThrow(/already exists/);
    const again = s.add('founder', 'owner', { reset: true });
    expect(again.password).not.toBe(c.password);
    expect(auth.verifyPassword(c.password, s.get('founder').pwHash)).toBe(false);
    s.add('helper', 'viewer');
    expect(
      s
        .list()
        .map((u: { name: string; role: string }) => `${u.name}:${u.role}`)
        .sort(),
    ).toEqual(['founder:owner', 'helper:viewer']);
    s.remove('helper');
    expect(s.get('helper')).toBeNull();
    expect(() => s.remove('helper')).toThrow();
  });
  it('refuses bad names and roles, and a damaged file lets nobody in', () => {
    const file = join(tmp(), 'admins.json');
    const s = new auth.AdminStore(file);
    for (const n of ['', 'ab', 'Admin', '1abc', 'a b c', 'x'.repeat(25), '__proto__'])
      expect(() => s.add(n)).toThrow();
    expect(() => s.add('okname', 'root')).toThrow(/role/);
    s.add('okname');
    writeFileSync(file, '{not json');
    expect(s.get('okname')).toBeNull();
    expect(s.get('__proto__')).toBeNull();
    expect(s.get('constructor')).toBeNull();
  });
});

describe('limits and sessions', () => {
  it('a limiter blocks after max failures inside the window and lets go after the block', () => {
    const l = new auth.AttemptLimiter({ max: 3, windowMs: 1000, blockMs: 5000 });
    l.fail('a', 0);
    l.fail('a', 500);
    expect(l.blockedFor('a', 600)).toBe(0);
    l.fail('a', 700);
    expect(l.blockedFor('a', 800)).toBe(4900);
    expect(l.blockedFor('b', 800)).toBe(0);
    expect(l.blockedFor('a', 5701)).toBe(0);
    l.fail('c', 0);
    l.fail('c', 2000); // the first one aged out of the window
    l.fail('c', 4000);
    expect(l.blockedFor('c', 4001)).toBe(0);
  });
  it('sessions expire when idle and when old, die with the user, and stay within a per-user cap', () => {
    const s = new auth.SessionStore({ idleMs: 1000, absoluteMs: 5000, perUser: 2 });
    const t = s.create('ada', 'owner', 0);
    expect(t.length).toBeGreaterThanOrEqual(43);
    expect(s.lookup(t, 900)?.user).toBe('ada');
    expect(s.lookup(t, 1800)?.user).toBe('ada'); // sliding
    expect(s.lookup(t, 3000)).toBeNull(); // idle
    const u = s.create('ada', 'owner', 10_000);
    for (let i = 1; i <= 4; i++) s.lookup(u, 10_000 + i * 900);
    expect(s.lookup(u, 10_000 + 5001)).toBeNull(); // absolute
    const a = s.create('bo', 'owner', 0);
    const b = s.create('bo', 'owner', 1);
    const c = s.create('bo', 'owner', 2);
    expect(s.lookup(a, 3)).toBeNull();
    expect(s.lookup(b, 3)).not.toBeNull();
    expect(s.lookup(c, 3)).not.toBeNull();
    s.destroyUser('bo');
    expect(s.lookup(c, 4)).toBeNull();
    expect(s.lookup('', 0)).toBeNull();
  });
});

describe('roles', () => {
  it('the owner may do what the panel offers except stop it; a viewer may only read the monitoring pages', () => {
    expect(authorise('owner', 'POST', '/api/session')).toBeNull();
    expect(authorise('owner', 'GET', '/api/testers')).toBeNull();
    expect(authorise('owner', 'POST', '/api/infra/stop')).toMatch(/SSH/);
    expect(authorise('viewer', 'GET', '/api/state')).toBeNull();
    expect(authorise('viewer', 'GET', '/')).toBeNull();
    for (const [m, p] of [
      ['POST', '/api/session'],
      ['POST', '/api/state'],
      ['GET', '/api/testers'],
      ['GET', '/api/testers/t1/invitation'],
      ['GET', '/api/x'],
    ])
      expect(authorise('viewer', m, p)).toMatch(/read-only/);
    expect(authorise('viewer', 'POST', '/api/infra/stop')).toMatch(/SSH/);
    expect(authorise('ghost', 'GET', '/')).toMatch(/role/);
  });
});

describe('the gate in front of a stand-in panel', () => {
  const PANEL_TOKEN = 'p'.repeat(32);
  let cleanup: Array<() => Promise<void> | void> = [];
  afterEach(async () => {
    for (const c of cleanup.reverse()) await c();
    cleanup = [];
  });

  async function rig() {
    const dir = mkdtempSync(join(tmpdir(), 'gate-'));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const seen: Array<{ method: string; url: string; headers: http.IncomingHttpHeaders }> = [];
    const panel = http.createServer((req, res) => {
      seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers });
      req.resume();
      res.setHeader('set-cookie', 'leak=1');
      if (req.url === '/') {
        res.setHeader('content-type', 'text/html');
        return res.end(
          '<html><head><meta name="referrer" content="no-referrer" /></head><body><p>panel</p></body></html>',
        );
      }
      res.setHeader('content-type', 'application/json');
      res.end('{"ok":true}');
    });
    await new Promise<void>((r) => panel.listen(0, '127.0.0.1', () => r()));
    cleanup.push(() => new Promise<void>((r) => panel.close(() => r())));
    const panelPort = (panel.address() as { port: number }).port;
    const clock = { t: Date.parse('2026-12-19T10:00:00Z') };
    const hosts: string[] = [];
    const gate2 = createGate({
      panelPort,
      panelToken: PANEL_TOKEN,
      adminsFile: join(dir, 'admins.json'),
      stepsFile: join(dir, 'steps.json'),
      auditFile: join(dir, 'audit.ndjson'),
      hosts,
      clock: () => clock.t,
      insecureForTests: true,
    });
    const l2 = await gate2.listenForTests();
    cleanup.push(() => l2.close());
    const host = `127.0.0.1:${l2.port}`;
    hosts.push(host);
    const creds = gate2.store.add('founder', 'owner');
    const viewer = gate2.store.add('watcher', 'viewer');
    const base = `http://${host}`;
    const call = (path: string, init: RequestInit & { cookie?: string; origin?: boolean | string } = {}) => {
      const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
      if (init.cookie) headers.cookie = init.cookie;
      if (init.origin) headers.origin = init.origin === true ? base : init.origin;
      return fetch(base + path, { redirect: 'manual', ...init, headers });
    };
    const code = (secret: string, d = 0) => auth.totpAt(secret, auth.stepOf(clock.t) + d);
    const signIn = async (who: { name: string; password: string; totpSecret: string }, d = 0) => {
      const r = await call('/login', {
        method: 'POST',
        origin: true,
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          username: who.name,
          password: who.password,
          code: code(who.totpSecret, d),
        }).toString(),
      });
      const cookie = (r.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
      return { r, cookie };
    };
    return { gate: gate2, clock, seen, creds, viewer, call, signIn, code, dir, base, host };
  }

  it('answers a wrong Host with 421 and an anonymous caller with a sign-in page or 401, and touches the panel for neither', async () => {
    const t = await rig();
    const wrong = await new Promise<number>((resolve) =>
      http.get(
        {
          host: '127.0.0.1',
          port: Number(t.host.split(':')[1]),
          path: '/',
          headers: { host: 'evil.example' },
        },
        (res) => (res.resume(), resolve(res.statusCode ?? 0)),
      ),
    );
    expect(wrong).toBe(421);
    const page = await t.call('/', { headers: { accept: 'text/html' } });
    expect(page.status).toBe(303);
    expect(page.headers.get('location')).toBe('/login');
    expect((await t.call('/api/state')).status).toBe(401);
    expect(
      (
        await t.call('/api/session', {
          method: 'POST',
          origin: true,
          headers: { 'x-wahala-panel': '1', 'content-type': 'application/json' },
          body: '{}',
        })
      ).status,
    ).toBe(401);
    expect(t.seen).toHaveLength(0);
    const login = await t.call('/login');
    const html = await login.text();
    expect(login.status).toBe(200);
    expect(login.headers.get('content-security-policy')).toMatch(
      /default-src 'none'; style-src 'nonce-[\w-]+'/,
    );
    expect(html).not.toMatch(/<script/i);
    expect(html).toMatch(/autocomplete="one-time-code"/);
    expect(html).toMatch(/name="viewport"/);
  });

  it('signs in with password + current code, proxies with the panel token added, and never lets the browser see it', async () => {
    const t = await rig();
    const { r, cookie } = await t.signIn(t.creds);
    expect(r.status).toBe(303);
    expect(r.headers.get('set-cookie')).toMatch(/HttpOnly/);
    expect(r.headers.get('set-cookie')).toMatch(/SameSite=Strict/);
    const api = await t.call('/api/state', { cookie });
    expect(api.status).toBe(200);
    expect(api.headers.get('set-cookie')).toBeNull(); // the panel's own Set-Cookie is dropped
    expect(JSON.stringify([...api.headers])).not.toContain(PANEL_TOKEN);
    expect(await api.text()).not.toContain(PANEL_TOKEN);
    const seen = t.seen.at(-1)!;
    expect(seen.headers.cookie).toBe(`wahala_panel=${PANEL_TOKEN}`);
    expect(seen.headers.host).toMatch(/^127\.0\.0\.1:\d+$/);
    // the sign-out control is added to the panel page, with the user's name
    const home = await (await t.call('/', { cookie, headers: { accept: 'text/html' } })).text();
    expect(home).toMatch(/action="\/logout"/);
    expect(home).toMatch(/founder \(owner\)/);
    // browsers send `Origin: null` on POSTs under a no-referrer policy, which the Origin check (rightly) refuses: found with a real browser
    expect(home).toContain('<meta name="referrer" content="same-origin" />');
    expect(home).not.toContain('no-referrer');
    expect((await t.call('/login')).headers.get('referrer-policy')).toBe('same-origin');
  });

  it('gives one generic answer for a wrong password, a wrong code and an unknown user, and logs them without the secrets', async () => {
    const t = await rig();
    const post = (u: string, p: string, c: string) =>
      t.call('/login', {
        method: 'POST',
        origin: true,
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username: u, password: p, code: c }).toString(),
      });
    const bodies = [
      await (await post('founder', 'AAAA-AAAA-AAAA-AAAA-AAAA', t.code(t.creds.totpSecret))).text(),
      await (await post('founder', t.creds.password, '000000')).text(),
      await (await post('nobody', t.creds.password, t.code(t.creds.totpSecret))).text(),
    ];
    const strip = (s: string) => s.replace(/nonce="[^"]+"/g, '').replace(/nonce-[\w-]+/g, '');
    expect(new Set(bodies.map(strip)).size).toBe(1);
    expect(bodies[0]).toMatch(/Sign-in failed/);
    const audit = readFileSync(join(t.dir, 'audit.ndjson'), 'utf8');
    expect(audit).toMatch(/login_failed/);
    expect(audit).toMatch(/unknown_user/);
    for (const secret of [
      t.creds.password,
      t.creds.password.replace(/-/g, ''),
      t.creds.totpSecret,
      'AAAA-AAAA',
      PANEL_TOKEN,
    ])
      expect(audit).not.toContain(secret);
    expect(audit).not.toContain('nobody'); // a mistyped name (which may be a password) is never written
  });

  it('a one-time code works once: signing in again with the same code fails, the next code works', async () => {
    const t = await rig();
    expect((await t.signIn(t.creds)).r.status).toBe(303);
    const replay = await t.signIn(t.creds);
    expect(replay.r.status).toBe(401);
    t.clock.t += 30_000;
    expect((await t.signIn(t.creds)).r.status).toBe(303);
  });

  it('locks an address out after repeated failures, even for the right credentials', async () => {
    const t = await rig();
    for (let i = 0; i < 6; i++)
      await t.call('/login', {
        method: 'POST',
        origin: true,
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'username=founder&password=nope&code=000000',
      });
    const blocked = await t.signIn(t.creds);
    expect(blocked.r.status).toBe(429);
    expect(blocked.cookie).toBe('');
    t.clock.t += 16 * 60_000;
    expect((await t.signIn(t.creds)).r.status).toBe(303);
  });

  it('refuses a change that does not come from this site, and a login from another site', async () => {
    const t = await rig();
    const { cookie } = await t.signIn(t.creds);
    const body = {
      method: 'POST',
      cookie,
      headers: { 'content-type': 'application/json', 'x-wahala-panel': '1' },
      body: '{}',
    };
    expect((await t.call('/api/session', body)).status).toBe(403); // no Origin
    expect((await t.call('/api/session', { ...body, origin: 'https://evil.example' })).status).toBe(403);
    expect(
      (
        await t.call('/api/session', {
          ...body,
          origin: true,
          headers: { 'content-type': 'application/json' },
        })
      ).status,
    ).toBe(403); // no panel header
    const before = t.seen.length;
    const ok = await t.call('/api/session', { ...body, origin: true });
    expect(ok.status).toBe(200);
    expect(t.seen.length).toBe(before + 1);
    expect(t.seen.at(-1)!.headers.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/); // the panel's own guard sees its loopback origin
    const foreign = await t.call('/login', {
      method: 'POST',
      origin: 'https://evil.example',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'username=a&password=b&code=1',
    });
    expect(foreign.status).toBe(403);
  });

  it('a viewer can watch but not change, read testers, or stop anything; nobody can stop the panel from here', async () => {
    const t = await rig();
    const v = (await t.signIn(t.viewer)).cookie;
    expect((await t.call('/api/state', { cookie: v })).status).toBe(200);
    const n = t.seen.length;
    expect((await t.call('/api/testers', { cookie: v })).status).toBe(403);
    expect(
      (
        await t.call('/api/session', {
          cookie: v,
          method: 'POST',
          origin: true,
          headers: { 'content-type': 'application/json', 'x-wahala-panel': '1' },
          body: '{}',
        })
      ).status,
    ).toBe(403);
    expect(t.seen.length).toBe(n);
    const o = (await t.signIn(t.creds)).cookie;
    expect(
      (
        await t.call('/api/infra/stop', {
          cookie: o,
          method: 'POST',
          origin: true,
          headers: { 'content-type': 'application/json', 'x-wahala-panel': '1' },
          body: '{}',
        })
      ).status,
    ).toBe(403);
    expect(readFileSync(join(t.dir, 'audit.ndjson'), 'utf8')).toMatch(/"event":"denied"/);
  });

  it('sessions end by sign-out, by idleness, and when the user is removed; every change is in the audit log', async () => {
    const t = await rig();
    const a = (await t.signIn(t.creds)).cookie;
    await t.call('/api/session', {
      cookie: a,
      method: 'POST',
      origin: true,
      headers: { 'content-type': 'application/json', 'x-wahala-panel': '1' },
      body: '{}',
    });
    expect(readFileSync(join(t.dir, 'audit.ndjson'), 'utf8')).toMatch(
      /"event":"action".*"path":"\/api\/session"/,
    );
    const out = await t.call('/logout', { method: 'POST', cookie: a, origin: true });
    expect(out.status).toBe(303);
    expect((await t.call('/api/state', { cookie: a })).status).toBe(401);
    t.clock.t += 30_000;
    const b = (await t.signIn(t.creds)).cookie;
    expect((await t.call('/api/state', { cookie: b })).status).toBe(200);
    t.clock.t += 31 * 60_000;
    expect((await t.call('/api/state', { cookie: b })).status).toBe(401);
    t.clock.t += 30_000;
    const c = (await t.signIn(t.creds)).cookie;
    expect((await t.call('/api/state', { cookie: c })).status).toBe(200);
    t.gate.store.remove('founder');
    expect((await t.call('/api/state', { cookie: c })).status).toBe(401);
  });
});
