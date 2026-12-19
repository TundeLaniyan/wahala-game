#!/usr/bin/env node
/**
 * The phone entry to the Control Centre, checked over real TLS against a running stack (docs/ops/HOSTED_ADMIN_ACCESS.md). Plays the browser:
 *   admin-check.mjs --url https://host:8444 --owner NAME:PASSWORD:TOTPSECRET [--viewer NAME:PASSWORD:TOTPSECRET] [--wrong-host HOST]
 * Proves: no page or API without signing in; a wrong password, a wrong code and an unknown name all get the same answer; a good sign-in reaches the
 * REAL panel (hosted mode) with its token never shown to the browser; a code cannot be used twice; a change needs this site's Origin; a viewer can
 * only read; stopping the panel is refused; sign-out ends the session. Prints PASS / FAIL lines; exit 0 only if nothing failed.
 */
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const { totpAt, stepOf } = await import(join(here, '../../scripts/hosted/admin-auth.mjs'));
const a = process.argv.slice(2);
const opt = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
const url = (opt('--url') ?? '').replace(/\/+$/, '');
const who = (s) => {
  const [name, password, secret] = String(s ?? '').split(':');
  return { name, password, secret };
};
const owner = who(opt('--owner'));
const viewer = opt('--viewer') ? who(opt('--viewer')) : null;
let failed = 0;
const row = (ok, name, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (path, { cookie, method = 'GET', body, headers = {}, origin = false } = {}) =>
  fetch(url + path, {
    method,
    redirect: 'manual',
    headers: { ...(cookie ? { cookie } : {}), ...(origin ? { origin: url } : {}), ...headers },
    body,
    signal: AbortSignal.timeout(20_000),
  });
const code = (secret, d = 0) => totpAt(secret, stepOf(Date.now()) + d);
const login = async (u, c = code(u.secret), p = u.password) => {
  const r = await call('/login', {
    method: 'POST',
    origin: true,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: u.name, password: p, code: c }).toString(),
  });
  return { r, cookie: (r.headers.get('set-cookie') ?? '').split(';')[0] };
};
const post = (path, cookie, o = {}) =>
  call(path, {
    cookie,
    method: 'POST',
    body: '{}',
    headers: { 'content-type': 'application/json', 'x-wahala-panel': '1' },
    origin: true,
    ...o,
  });

const anon = await call('/api/state');
row(anon.status === 401, 'no sign-in, no panel API (401)', `status ${anon.status}`);
const page = await call('/', { headers: { accept: 'text/html' } });
row(
  page.status === 303 && page.headers.get('location') === '/login',
  'no sign-in, the page sends you to the sign-in form',
);
const form = await (await call('/login')).text();
row(
  /autocomplete="one-time-code"/.test(form) && /name="viewport"/.test(form) && !/<script/i.test(form),
  'the sign-in form is phone-sized, asks for the authenticator code and runs no script',
);
const bad1 = await login(owner, code(owner.secret), 'AAAA-AAAA-AAAA-AAAA-AAAA');
const bad2 = await login(owner, '000000');
const bad3 = await login({ ...owner, name: 'nobody' });
const strip = async (r) => (await r.text()).replace(/nonce[-=]"?[\w-]+"?/g, '');
const texts = await Promise.all([bad1.r, bad2.r, bad3.r].map(strip));
row(
  [bad1.r.status, bad2.r.status, bad3.r.status].every((s) => s === 401) && new Set(texts).size === 1,
  'a wrong password, a wrong code and an unknown user get the very same refusal',
);
const good = await login(owner);
row(
  good.r.status === 303 &&
    /HttpOnly/.test(good.r.headers.get('set-cookie') ?? '') &&
    /Secure/.test(good.r.headers.get('set-cookie') ?? '') &&
    /SameSite=Strict/.test(good.r.headers.get('set-cookie') ?? '') &&
    good.cookie.startsWith('__Host-'),
  'a good password + current code signs in (cookie: HttpOnly, Secure, SameSite=Strict, __Host-)',
);
const st = await call('/api/state', { cookie: good.cookie });
const sj = st.status === 200 ? await st.json() : null;
row(
  st.status === 200 && sj?.infra?.mode === 'hosted',
  'the signed-in browser reaches the REAL Control Centre (hosted mode)',
  `status ${st.status}`,
);
row(
  !/wahala_panel|panel_token/.test(JSON.stringify([...st.headers])) && !st.headers.get('set-cookie'),
  "the panel's own token and cookie never reach the browser",
);
const home = await (await call('/', { cookie: good.cookie, headers: { accept: 'text/html' } })).text();
row(
  /Control Centre|control/i.test(home) && /action="\/logout"/.test(home),
  'the real panel page loads with a sign-out button',
);
await sleep(100);
const replay = await login(owner);
row(replay.r.status === 401, 'the same authenticator code cannot be used twice');
const noOrigin = await post('/api/harness/cancel', good.cookie, { origin: false });
row(noOrigin.status === 403, "a change without this site's Origin is refused (403)");
const stop = await post('/api/infra/stop', good.cookie);
row(stop.status === 403, 'stopping the panel is refused over HTTPS (SSH only)');
const evil = await post('/api/harness/cancel', good.cookie, {
  headers: { 'content-type': 'application/json', 'x-wahala-panel': '1', origin: 'https://evil.example' },
  origin: false,
});
row(evil.status === 403, 'a change claiming another site as its origin is refused');
const change = await post('/api/harness/cancel', good.cookie);
row(
  change.status < 500 && change.status !== 401 && change.status !== 403,
  "an owner's change reaches the panel",
  `status ${change.status}`,
);
if (viewer) {
  const v = await login(viewer);
  row(v.r.status === 303, 'a viewer signs in');
  row(
    (await call('/api/state', { cookie: v.cookie })).status === 200,
    'a viewer can read the monitoring page',
  );
  row(
    (await call('/api/testers', { cookie: v.cookie })).status === 403,
    'a viewer cannot read testers (invite codes)',
  );
  row((await post('/api/harness/cancel', v.cookie)).status === 403, 'a viewer cannot change anything');
}
const out = await call('/logout', { cookie: good.cookie, method: 'POST', origin: true });
row(out.status === 303, 'sign-out');
row((await call('/api/state', { cookie: good.cookie })).status === 401, 'the signed-out cookie is dead');
const wrongHost = opt('--wrong-host');
if (wrongHost) {
  const { request } = await import('node:https');
  const u = new URL(url);
  const status = await new Promise((resolve) => {
    const req = request(
      { host: u.hostname, port: u.port, path: '/', headers: { host: wrongHost }, servername: u.hostname },
      (res) => (res.resume(), resolve(res.statusCode)),
    );
    req.on('error', () => resolve(0));
    req.end();
  });
  row(status === 421, 'a request for another host name is refused (421)', `status ${status}`);
}
console.log(failed === 0 ? 'ADMIN ENTRY: all passed' : `ADMIN ENTRY: ${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
