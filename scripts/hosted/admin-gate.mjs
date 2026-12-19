/**
 * The HTTPS entry to the hosted Control Centre (docs/ops/HOSTED_ADMIN_ACCESS.md): a phone can open the panel from anywhere, with no SSH tunnel and
 * no laptop, after a REAL sign-in. The Control Centre itself is unchanged and stays on 127.0.0.1; this gate is the only thing that listens publicly
 * for it, on its own TLS port, and forwards a request to the panel only after:
 *
 *   1. the Host header is this server's (a stray name or an IP answers 421);
 *   2. the user signed in with a generated password AND a one-time code from an authenticator app (TOTP, each code usable once);
 *   3. the session is alive (30 minutes idle, 12 hours absolute, HttpOnly + Secure + SameSite=Strict `__Host-` cookie, 256-bit random);
 *   4. for every change: the Origin is this same site (a page on another site cannot act as the admin);
 *   5. the role allows it: `viewer` may only read the monitoring pages; `owner` may do what the panel offers, except stopping the panel itself
 *      (that stays an SSH job, so a mistake from a phone can never strand you).
 *
 * Wrong answers are one generic message, cost the same time whether the user exists or not, and count towards limits per address, per user and
 * for everybody together. Every sign-in, refusal and change is appended to an audit log (never a password, code, cookie or token).
 * The panel's own token is added by this gate on the way through; the browser never sees it.
 */
import http from 'node:http';
import https from 'node:https';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname } from 'node:path';
import {
  AdminStore,
  AttemptLimiter,
  DUMMY_HASH,
  DUMMY_TOTP_SECRET,
  SessionStore,
  checkTotp,
  verifyPassword,
} from './admin-auth.mjs';

export const IDLE_MS = 30 * 60_000;
export const ABSOLUTE_MS = 12 * 60 * 60_000;
const MAX_BODY = 256 * 1024;
const PANEL_COOKIE = 'wahala_panel';

/** What a read-only `viewer` may fetch: the monitoring pages. No testers (their invite codes), no invitations, no change of any kind. */
export const VIEWER_GET = new Set([
  '/',
  '/index.html',
  '/panel.js',
  '/panel.css',
  '/api/state',
  '/api/tests',
  '/api/tests/history.csv',
  '/api/presets',
  '/api/thresholds',
]);
/** Never over HTTPS, for anybody: stopping the panel would leave a phone with no way back in. */
export const NEVER_OVER_HTTPS = new Set(['/api/infra/stop']);

/** The permission rule, pure: may `role` do `method path` through the gate? Returns null (yes) or the refusal text. */
export function authorise(role, method, path) {
  if (NEVER_OVER_HTTPS.has(path)) return 'this action is only available over SSH';
  if (role === 'owner') return null;
  if (role === 'viewer') {
    if ((method === 'GET' || method === 'HEAD') && VIEWER_GET.has(path)) return null;
    return 'this account is read-only';
  }
  return 'no such role';
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function loginPage(nonce, { message = '' }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="color-scheme" content="light dark"><title>Sign in</title>
<style nonce="${nonce}">
:root{color-scheme:light dark;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f4f1ea;color:#1c1b19}
@media (prefers-color-scheme:dark){body{background:#17161a;color:#f1efe9}input{background:#242229;color:inherit;border-color:#4a4752}}
main{width:min(92vw,380px);padding:24px 20px}
h1{font-size:1.35rem;margin:0 0 4px}p{margin:0 0 16px;opacity:.75;font-size:.92rem}
label{display:block;font-size:.85rem;margin:14px 0 4px}
input{width:100%;box-sizing:border-box;font-size:1.05rem;padding:12px;border:1px solid #bdb8ad;border-radius:10px}
button{width:100%;margin-top:20px;padding:14px;font-size:1.05rem;font-weight:600;border:0;border-radius:10px;background:#c8451d;color:#fff}
.err{margin:14px 0 0;padding:10px 12px;border-radius:10px;background:#c8451d22;font-size:.92rem}
</style></head><body><main>
<h1>WAHALA! beta control</h1><p>Authorised administrators only. Every sign-in is recorded.</p>
<form method="post" action="/login" autocomplete="on">
<label for="u">User name</label><input id="u" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required maxlength="24">
<label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" autocapitalize="characters" required maxlength="40">
<label for="c">Code from your authenticator app</label><input id="c" name="code" inputmode="numeric" pattern="[0-9 ]*" autocomplete="one-time-code" required maxlength="8">
<button type="submit">Sign in</button>${message ? `<div class="err" role="alert">${esc(message)}</div>` : ''}
</form></main></body></html>`;
}

function parseForm(raw, type) {
  try {
    if (/^application\/json/i.test(type)) {
      const o = JSON.parse(raw);
      return o && typeof o === 'object' ? o : {};
    }
    return Object.fromEntries(new URLSearchParams(raw));
  } catch {
    return {};
  }
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on('data', (c) => {
      n += c.length;
      if (n > limit) {
        reject(Object.assign(new Error('too large'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function cookieOf(header, name) {
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

/**
 * @param {object} o
 * @param {number} o.panelPort         the Control Centre's loopback port
 * @param {string} o.panelToken        its token (added on the way through)
 * @param {string} o.adminsFile        users (0600)
 * @param {string} o.stepsFile         last accepted TOTP step per user (written here, never by the CLI)
 * @param {string} o.auditFile         append-only NDJSON
 * @param {string[]} o.hosts           Host header values that are this server (lower case, with the port)
 * @param {() => number} [o.clock]
 * @param {boolean} [o.insecureForTests]  plain HTTP, no Secure cookie: unit tests on loopback only
 */
export function createGate(o) {
  const clock = o.clock ?? Date.now;
  const secure = !o.insecureForTests;
  const store = new AdminStore(o.adminsFile);
  const sessions = new SessionStore({ idleMs: o.idleMs ?? IDLE_MS, absoluteMs: o.absoluteMs ?? ABSOLUTE_MS });
  const perIp = new AttemptLimiter({ max: 6, windowMs: 15 * 60_000, blockMs: 15 * 60_000 });
  const perUser = new AttemptLimiter({ max: 8, windowMs: 15 * 60_000, blockMs: 15 * 60_000 });
  const everyone = new AttemptLimiter({ max: 150, windowMs: 10 * 60_000, blockMs: 5 * 60_000 });
  const cookieName = secure ? '__Host-wahala_admin' : 'wahala_admin_test';
  const origin = (host) => `${secure ? 'https' : 'http'}://${host}`;

  let steps = {};
  try {
    if (existsSync(o.stepsFile)) steps = JSON.parse(readFileSync(o.stepsFile, 'utf8'));
  } catch {
    steps = {};
  }
  const saveSteps = () => {
    mkdirSync(dirname(o.stepsFile), { recursive: true, mode: 0o700 });
    writeFileSync(o.stepsFile, JSON.stringify(steps), { mode: 0o600 });
    chmodSync(o.stepsFile, 0o600);
  };

  function audit(event, req, extra = {}) {
    try {
      mkdirSync(dirname(o.auditFile), { recursive: true, mode: 0o700 });
      const line = {
        at: new Date(clock()).toISOString(),
        event,
        ip: req.socket?.remoteAddress ?? null,
        ua: String(req.headers?.['user-agent'] ?? '').slice(0, 80),
        ...extra,
      };
      appendFileSync(o.auditFile, `${JSON.stringify(line)}\n`, { mode: 0o600 });
    } catch {
      /* the audit file being unwritable must not open or close the gate */
    }
  }

  const baseHeaders = () => ({
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
    'x-frame-options': 'DENY',
    ...(secure ? { 'strict-transport-security': 'max-age=31536000' } : {}),
  });

  function sendPage(res, status, html, nonce, extra = {}) {
    res.writeHead(status, {
      ...baseHeaders(),
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
      ...extra,
    });
    res.end(html);
  }
  const sendText = (res, status, text, extra = {}) => {
    res.writeHead(status, { ...baseHeaders(), 'content-type': 'text/plain; charset=utf-8', ...extra });
    res.end(`${text}\n`);
  };
  const sendJson = (res, status, body) => {
    res.writeHead(status, { ...baseHeaders(), 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  };

  /** A change must come from this site itself. Without an Origin header only a same-origin fetch (Sec-Fetch-Site) is accepted. */
  function sameSite(req) {
    const host = String(req.headers.host ?? '').toLowerCase();
    const orig = req.headers.origin;
    if (orig !== undefined) return orig === origin(host);
    return req.headers['sec-fetch-site'] === 'same-origin';
  }

  const sessionOf = (req) => {
    const s = sessions.lookup(cookieOf(req.headers.cookie, cookieName), clock());
    if (!s) return null;
    const u = store.get(s.user); // removed or demoted users lose access on their next request
    return u && u.role === s.role ? s : null;
  };

  async function login(req, res) {
    const now = clock();
    const nonce = randomBytes(12).toString('base64url');
    const page = (status, message) => sendPage(res, status, loginPage(nonce, { message }), nonce);
    if (!sameSite(req)) return page(403, 'Sign in from this page.');
    let raw;
    try {
      raw = (await readBody(req, 4096)).toString('utf8');
    } catch {
      return page(413, 'That was too much to send.');
    }
    const f = parseForm(raw, String(req.headers['content-type'] ?? ''));
    const ip = req.socket.remoteAddress ?? '?';
    const wait = Math.max(perIp.blockedFor(ip, now), everyone.blockedFor('*', now));
    if (wait > 0) {
      audit('login_blocked', req, { reason: 'rate' });
      return page(429, `Too many attempts. Wait ${Math.ceil(wait / 60000)} minutes and try again.`);
    }
    const name = String(f.username ?? '')
      .trim()
      .toLowerCase()
      .slice(0, 24);
    const user = store.get(name);
    // The same work is done for a user that does not exist (a dummy hash and secret), so time does not reveal which names are real.
    const passwordOk = verifyPassword(String(f.password ?? '').slice(0, 40), user?.pwHash ?? DUMMY_HASH);
    const step = checkTotp(user?.totpSecret ?? DUMMY_TOTP_SECRET, f.code, now, steps[name] ?? -1);
    const locked = user ? perUser.blockedFor(name, now) > 0 : false;
    if (!(user && passwordOk && step !== null && !locked)) {
      perIp.fail(ip, now);
      everyone.fail('*', now);
      if (user) perUser.fail(name, now);
      audit('login_failed', req, {
        user: user ? name : null,
        reason: locked ? 'user_locked' : !user ? 'unknown_user' : !passwordOk ? 'password' : 'code',
      });
      return page(401, 'Sign-in failed. Check the user name, password and the current code.');
    }
    steps[name] = step; // this code, and any older one, can never be used again
    saveSteps();
    perIp.clear(ip);
    perUser.clear(name);
    const token = sessions.create(name, user.role, now);
    audit('login_ok', req, { user: name, role: user.role });
    res.writeHead(303, {
      ...baseHeaders(),
      location: '/',
      'set-cookie': `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(ABSOLUTE_MS / 1000)}${secure ? '; Secure' : ''}`,
    });
    res.end();
  }

  function proxy(req, res, session, path) {
    const method = req.method ?? 'GET';
    const deny = authorise(session.role, method, path);
    if (deny) {
      audit('denied', req, { user: session.user, role: session.role, method, path });
      return path.startsWith('/api/') ? sendJson(res, 403, { error: deny }) : sendText(res, 403, deny);
    }
    if (method !== 'GET' && method !== 'HEAD') {
      if (!sameSite(req) || req.headers['x-wahala-panel'] !== '1') {
        audit('denied', req, { user: session.user, method, path, reason: 'origin' });
        return sendJson(res, 403, { error: 'this request did not come from the control page' });
      }
    }
    if (method !== 'GET' && method !== 'HEAD') {
      const len = req.headers['content-length'];
      if (len === undefined) return sendJson(res, 411, { error: 'length required' });
      if (!(Number(len) >= 0 && Number(len) <= MAX_BODY)) return sendJson(res, 413, { error: 'too large' });
    }
    const headers = {
      host: `127.0.0.1:${o.panelPort}`,
      cookie: `${PANEL_COOKIE}=${o.panelToken}`,
      'accept-encoding': 'identity',
    };
    for (const h of ['accept', 'content-type', 'content-length', 'x-wahala-panel', 'user-agent'])
      if (req.headers[h] !== undefined) headers[h] = req.headers[h];
    if (method !== 'GET' && method !== 'HEAD') headers.origin = `http://127.0.0.1:${o.panelPort}`;
    const up = http.request(
      { host: '127.0.0.1', port: o.panelPort, method, path: req.url, headers, timeout: 30_000 },
      (pr) => {
        const type = String(pr.headers['content-type'] ?? '');
        const out = { ...baseHeaders() };
        for (const [k, v] of Object.entries(pr.headers))
          if (!['set-cookie', 'connection', 'transfer-encoding', 'content-length'].includes(k)) out[k] = v;
        if (method !== 'GET' && method !== 'HEAD')
          audit('action', req, {
            user: session.user,
            role: session.role,
            method,
            path,
            status: pr.statusCode,
          });
        if (/^text\/html/i.test(type) && path === '/') {
          const parts = [];
          pr.on('data', (c) => parts.push(c));
          pr.on('end', () => {
            const bar = `<form method="post" action="/logout" style="position:fixed;right:8px;bottom:8px;z-index:99999;margin:0;font:12px system-ui,sans-serif;background:#1c1b19e6;color:#fff;padding:6px 6px 6px 12px;border-radius:999px">${esc(session.user)} (${esc(session.role)}) <button style="font:inherit;margin-left:6px;padding:4px 10px;border:0;border-radius:999px;background:#c8451d;color:#fff">Sign out</button></form>`;
            // The panel asks browsers to send no referrer, which makes them send `Origin: null` on its POSTs; the gate needs the real
            // same-site Origin to tell a change from this page from one forged by another site, so the policy is relaxed to same-origin.
            const html = Buffer.concat(parts)
              .toString('utf8')
              .replace(
                '<meta name="referrer" content="no-referrer" />',
                '<meta name="referrer" content="same-origin" />',
              )
              .replace('</body>', `${bar}</body>`);
            res.writeHead(pr.statusCode ?? 200, out);
            res.end(html);
          });
          return;
        }
        res.writeHead(pr.statusCode ?? 502, out);
        pr.pipe(res);
      },
    );
    up.on('timeout', () => up.destroy(new Error('timeout')));
    up.on('error', () => {
      if (!res.headersSent) sendJson(res, 502, { error: 'the Control Centre is not answering' });
      else res.destroy();
    });
    req.pipe(up);
  }

  async function handle(req, res) {
    const host = String(req.headers.host ?? '').toLowerCase();
    if (!o.hosts.includes(host)) return sendText(res, 421, 'wrong host');
    const url = new URL(req.url ?? '/', 'http://gate.local');
    const path = url.pathname;
    const method = req.method ?? 'GET';
    if (path === '/healthz' && method === 'GET') return sendText(res, 200, 'ok');
    if (path === '/login' && method === 'GET') {
      if (sessionOf(req)) {
        res.writeHead(303, { ...baseHeaders(), location: '/' });
        return res.end();
      }
      const nonce = randomBytes(12).toString('base64url');
      return sendPage(res, 200, loginPage(nonce, {}), nonce);
    }
    if (path === '/login' && method === 'POST') return login(req, res);
    const session = sessionOf(req);
    if (path === '/logout' && method === 'POST') {
      if (!sameSite(req)) return sendText(res, 403, 'wrong origin');
      sessions.destroy(cookieOf(req.headers.cookie, cookieName));
      if (session) audit('logout', req, { user: session.user });
      res.writeHead(303, {
        ...baseHeaders(),
        location: '/login',
        'set-cookie': `${cookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`,
      });
      return res.end();
    }
    if (!session) {
      const wantsPage = method === 'GET' && String(req.headers.accept ?? '').includes('text/html');
      if (wantsPage) {
        res.writeHead(303, { ...baseHeaders(), location: '/login' });
        return res.end();
      }
      return sendJson(res, 401, { error: 'sign in again' });
    }
    return proxy(req, res, session, path);
  }

  const server = o.insecureForTests
    ? http.createServer(
        (req, res) => void handle(req, res).catch(() => res.headersSent || sendText(res, 500, 'error')),
      )
    : null;
  return {
    handle,
    sessions,
    store,
    /** Starts the HTTPS listener from key + certificate files; re-reads them when they change (certificate renewal) without a restart. */
    async listenTls({ port, host = '0.0.0.0', keyFile, certFile }) {
      const load = () => ({ key: readFileSync(keyFile), cert: readFileSync(certFile) });
      let mtime = Math.max(statSync(keyFile).mtimeMs, statSync(certFile).mtimeMs);
      const srv = https.createServer(
        { ...load(), minVersion: 'TLSv1.2' },
        (req, res) => void handle(req, res).catch(() => res.headersSent || sendText(res, 500, 'error')),
      );
      srv.headersTimeout = 15_000;
      srv.requestTimeout = 60_000;
      const timer = setInterval(() => {
        try {
          const m = Math.max(statSync(keyFile).mtimeMs, statSync(certFile).mtimeMs);
          if (m !== mtime) {
            srv.setSecureContext(load());
            mtime = m;
          }
        } catch {
          /* keep the certificate in use */
        }
      }, 3_600_000);
      timer.unref();
      await new Promise((resolve, reject) => srv.once('error', reject).listen(port, host, resolve));
      return {
        port: srv.address().port,
        close: () => new Promise((r) => (clearInterval(timer), srv.close(() => r()))),
      };
    },
    /** Plain-HTTP listener for unit tests only (the cookie has no Secure flag). */
    async listenForTests(port = 0) {
      if (!server) throw new Error('not created for tests');
      await new Promise((r) => server.listen(port, '127.0.0.1', r));
      return { port: server.address().port, close: () => new Promise((r) => server.close(() => r())) };
    },
  };
}
