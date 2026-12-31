#!/usr/bin/env node
/**
 * Probes a hosted beta FROM OUTSIDE (docs/ops/HOSTED_SECURITY.md): the page and the health answers are there; every operator, control,
 * metrics and readiness path is not (404, the same as an unknown route); http redirects to https; a plain request to the WebSocket
 * address is refused; the platform's operator API cannot be reached with or without a guessed token.
 *   node ops/hosted/public-check.mjs --url https://beta.example.com [--insecure] [--state DIR]
 * `--insecure` accepts a self-signed certificate (a local rehearsal only; the real certificate must pass without it).
 * `--state DIR` also proves the page references no secret. Exit 0 = every check passed.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { request } from 'node:https';
import { request as httpRequest } from 'node:http';

/** The paths that must never be served to the public (every one answers 404, whatever the method). */
export const HIDDEN_PATHS = [
  ['GET', '/metrics'],
  ['GET', '/ready'],
  ['GET', '/debug'],
  ['GET', '/debug/anything'],
  ['GET', '/admin/v1/reports'],
  ['POST', '/admin/v1/restrictions'],
  ['GET', '/internal/v1/matches'],
  ['POST', '/internal/v1/test-sessions'],
  ['GET', '/control/v1/session'],
  ['POST', '/control/v1/session'],
  ['GET', '/control/v1/presets'],
];
/** Paths of the Control Centre. The edge has no route for them, so they fall into the page's own fallback (the HTML shell, never JSON). */
export const PANEL_PATHS = ['/api/state', '/api/tests', '/__panel', '/login'];

function fetchRaw(urlStr, { method = 'GET', headers = {}, insecure = false, body } = {}) {
  const u = new URL(urlStr);
  const req = (u.protocol === 'https:' ? request : httpRequest)({
    protocol: u.protocol,
    hostname: u.hostname,
    port: u.port || undefined,
    path: u.pathname + u.search,
    method,
    headers,
    rejectUnauthorized: !insecure,
    timeout: 10_000,
  });
  return new Promise((ok) => {
    req.on('response', (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => ok({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', (e) => ok({ status: 0, error: e.code ?? e.message, headers: {}, body: Buffer.alloc(0) }));
    req.on('timeout', () => req.destroy(new Error('timeout')));
    if (body) req.write(body);
    req.end();
  });
}

async function main() {
  const a = process.argv.slice(2);
  const opt = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
  const url = (opt('--url') ?? '').replace(/\/+$/, '');
  const insecure = a.includes('--insecure');
  if (!/^https:\/\/[^/]+$/.test(url)) {
    console.error('usage: public-check.mjs --url https://host[:port] [--insecure] [--state DIR]');
    process.exit(2);
  }
  let failed = 0;
  const row = (ok, name, extra = '') => {
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
  };
  const g = (p, o) => fetchRaw(url + p, { insecure, ...o });

  const page = await g('/');
  row(
    page.status === 200 && /text\/html/.test(page.headers['content-type'] ?? ''),
    'the page is served (200, HTML)',
    `status ${page.status}${page.error ? ' ' + page.error : ''}`,
  );
  // `nosniff` makes a browser refuse a script or stylesheet with the wrong type: the page then stays on its loading splash for ever
  const files = [...new Set(page.body.toString().match(/\bassets\/[\w.-]+\.(?:js|css)\b/g) ?? [])];
  row(files.length > 0, 'the page names its scripts and styles', `${files.length}`);
  for (const file of files) {
    const type = String((await g(`/${file}`)).headers['content-type'] ?? '');
    row(
      (file.endsWith('.css') ? /^text\/css/ : /^(application|text)\/javascript/).test(type),
      `a browser will run ${file}`,
      type || 'no type',
    );
  }
  row(page.headers['strict-transport-security'] !== undefined, 'HSTS header on the page');
  row((page.headers['x-content-type-options'] ?? '') === 'nosniff', 'nosniff header on the page');
  row(
    !/powered-by/i.test(JSON.stringify(page.headers)) && !/nginx\/\d/.test(String(page.headers.server ?? '')),
    'no server version is announced',
  );
  const health = await g('/health');
  row(health.status === 200 && /"ok":true/.test(health.body.toString()), 'match server liveness /health');
  const ph = await g('/platform-health');
  row(ph.status === 200 && /"ok":true/.test(ph.body.toString()), 'platform liveness /platform-health');
  const jwks = await g('/.well-known/jwks.json');
  row(
    jwks.status === 200 && /"keys"/.test(jwks.body.toString()) && !/"d":/.test(jwks.body.toString()),
    'ticket public keys are published and carry no private part',
  );

  for (const [method, path] of HIDDEN_PATHS) {
    const r = await g(path, {
      method,
      headers: method === 'POST' ? { 'content-type': 'application/json' } : {},
      body: method === 'POST' ? '{}' : undefined,
    });
    // 404 is the answer of an unknown route. Anything else (401, 403, 200) would mean the path exists publicly.
    row(r.status === 404, `${method} ${path} does not exist publicly`, `status ${r.status}`);
  }
  for (const path of PANEL_PATHS) {
    const r = await g(path);
    const json =
      /json/.test(String(r.headers['content-type'] ?? '')) || /^\s*[{[]/.test(r.body.toString().slice(0, 4));
    row(
      !json && r.status !== 401 && r.status !== 403 && r.status < 500,
      `${path} (Control Centre) is not served publicly: no API answer`,
      `status ${r.status}`,
    );
  }
  // a guessed bearer token must not change that (nothing is routed, so nothing checks a token)
  const guess = await g('/admin/v1/reports', { headers: { authorization: `Bearer ${'0'.repeat(64)}` } });
  row(
    guess.status === 404,
    'a guessed admin token still gets 404, not 401 (the route does not exist)',
    `status ${guess.status}`,
  );

  const noUpgrade = await g('/some/room?sessionId=x', {});
  // a non-upgrade request to the realtime address is the SPA fallback (an HTML page) or a refusal: never a game server answer
  row(
    noUpgrade.status !== 500 && !/colyseus/i.test(noUpgrade.body.toString()),
    'a plain request to a realtime address leaks no game-server answer',
    `status ${noUpgrade.status}`,
  );

  const cors = await g('/v1/auth/providers', { headers: { origin: 'https://evil.example' } });
  row(
    !/access-control-allow-origin/i.test(JSON.stringify(cors.headers)) ||
      cors.headers['access-control-allow-origin'] !== 'https://evil.example',
    'another website origin is not allowed by CORS',
  );

  const httpUrl = url.replace('https://', 'http://');
  const u = new URL(url);
  // the plain-http port: 80 for a normal host; a rehearsal passes --http-port
  const httpPort = opt('--http-port');
  if (httpPort || !u.port) {
    const redir = await fetchRaw(`http://${u.hostname}${httpPort ? ':' + httpPort : ''}/`, {});
    row(
      [301, 302, 307, 308].includes(redir.status) &&
        String(redir.headers.location ?? '').startsWith('https://'),
      'plain http redirects to https',
      `status ${redir.status}`,
    );
  } else row(true, 'plain http redirect', `skipped: ${httpUrl} has a custom port (pass --http-port)`);

  const state = opt('--state');
  if (state && existsSync(join(resolve(state), 'secrets'))) {
    const { secretNeedles, findLeaks } = await import('./leak-check.mjs');
    const dir = join(resolve(state), 'secrets');
    const files = {};
    const { readdirSync } = await import('node:fs');
    for (const f of readdirSync(dir)) files[f] = readFileSync(join(dir, f), 'utf8');
    const secrets = secretNeedles(files);
    const hits = findLeaks(secrets, page.body);
    // every script the page references
    const srcs = [
      ...page.body.toString().matchAll(/(?:src|href)="([^"]+\.(?:js|css|webmanifest|json))"/g),
    ].map((m) => m[1]);
    for (const s of srcs.slice(0, 40)) {
      const r = await g(s.startsWith('http') ? new URL(s).pathname : s.startsWith('/') ? s : `/${s}`);
      hits.push(...findLeaks(secrets, r.body));
    }
    row(
      hits.length === 0,
      `the page and its ${srcs.length} script/style files contain no secret value`,
      hits.length ? [...new Set(hits)].join(',') : '',
    );
  }
  console.log(failed === 0 ? '\nPUBLIC CHECK: all passed' : `\nPUBLIC CHECK: ${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
