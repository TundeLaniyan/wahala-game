/**
 * TEST ONLY: a local stand-in for Cloudflare's Quick Tunnel, used by scripts/beta-tunnel-e2e.mjs and `--simulate-tunnel`. It terminates TLS at
 * a made-up trycloudflare-style host name on port 443 (with a throw-away certificate), then forwards plain http and WebSocket upgrades to the
 * tunnel edge on 127.0.0.1:<port>, the way cloudflared does: the visitor's address in CF-Connecting-IP, https in X-Forwarded-Proto, the public
 * name kept in Host, client-supplied copies of those headers dropped. It is NOT Cloudflare: it proves everything about OUR side of the tunnel
 * (dynamic host name, origins, wss, cookies, gate, limits) and nothing about Cloudflare's network.
 *
 * ACCESS MODEL (`access`): a stand-in for Cloudflare's email check, built only from what the launcher itself passes to cloudflared (the
 * `--allowed-mail` arguments), so the launcher's argument builder is exercised too. Mode 'enforce': every request, page, API call AND
 * WebSocket upgrade, needs the `CF_Authorization` cookie, otherwise it gets a 302 to a login address and never reaches the edge; the cookie is
 * issued by /__cf-access/verify only for an allowed address (the real thing sends a one-time code by email: that step cannot be simulated).
 * Requests that pass carry the headers real Access adds (Cf-Access-Authenticated-User-Email, Cf-Access-Jwt-Assertion) and the cookie, so the
 * tests can prove the edge never logs or forwards them. Mode 'broken': the same stand-in with the check silently NOT applied (the failure the
 * launcher must catch from outside). Mode 'off' (default): no check at all, as before. NOT Cloudflare: how the real login behaves with this
 * game's cookies and sockets is exactly what the founder's first real run proves (docs/ops/BETA_TUNNEL_TESTING.md).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const STRIP = new Set([
  'host',
  'cf-connecting-ip',
  'x-forwarded-for',
  'x-forwarded-proto',
  'x-real-ip',
  'forwarded',
  'cf-access-authenticated-user-email', // only Access itself may set these
  'cf-access-jwt-assertion',
]);

const COOKIE = 'CF_Authorization';
/** The addresses a list of cloudflared arguments allows (`--allowed-mail a --allowed-mail b`, `--allowed-mail=a,b` and `--allowed-mail a,b` all work). */
export function allowedFromArgs(args) {
  const out = new Set();
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const v = a === '--allowed-mail' ? args[++i] : a.startsWith('--allowed-mail=') ? a.slice(15) : null;
    if (v) for (const e of v.split(',')) if (e.trim()) out.add(e.trim().toLowerCase());
  }
  return [...out];
}

export async function startSimulatedTunnel({
  host,
  port,
  stateDir,
  listenPort = 443,
  access = { mode: 'off', args: [] },
}) {
  const allowed = allowedFromArgs(access.args ?? []);
  const sessions = new Map(); // cookie value -> email
  const hasSession = (req) => {
    const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(String(req.headers.cookie ?? ''));
    return m ? sessions.get(m[1]) : undefined;
  };
  /** true when the request was answered here (it never reaches the edge) */
  const accessGate = (req, res) => {
    if (access.mode === 'off') return false;
    const url = new URL(req.url ?? '/', `https://${host}`);
    if (url.pathname === '/__cf-access/verify') {
      // the "one-time code" step: only an allowed address gets a cookie
      const email = (url.searchParams.get('email') ?? '').toLowerCase();
      if (!allowed.includes(email)) {
        res.writeHead(403, { 'content-type': 'text/plain' }).end('not allowed');
        return true;
      }
      const id = randomBytes(16).toString('hex');
      sessions.set(id, email);
      res
        .writeHead(200, {
          'content-type': 'text/plain',
          'set-cookie': `${COOKIE}=${id}; Path=/; HttpOnly; Secure; SameSite=Lax`,
        })
        .end('verified');
      return true;
    }
    if (access.mode === 'broken') return false;
    if (hasSession(req)) return false;
    res
      .writeHead(302, {
        location: 'https://team.cloudflareaccess.example/login',
        'content-type': 'text/html',
      })
      .end('login');
    return true;
  };
  const addAccessHeaders = (req, set) => {
    const email = access.mode === 'off' ? undefined : hasSession(req);
    if (!email) return;
    set('Cf-Access-Authenticated-User-Email', email);
    set('Cf-Access-Jwt-Assertion', 'simulated.access.jwt');
  };

  const dir = join(stateDir, 'simulated-tunnel');
  mkdirSync(dir, { recursive: true });
  const key = join(dir, 'key.pem');
  const cert = join(dir, 'cert.pem');
  const gen = spawnSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '2',
      '-subj',
      `/CN=${host}`,
      '-addext',
      `subjectAltName=DNS:${host}`,
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: 'ignore' },
  );
  if (gen.status !== 0) throw new Error('openssl could not make the stand-in certificate');
  const visitor = (req) => String(req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  const server = https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    if (accessGate(req, res)) return;
    const headers = {};
    for (let i = 0; i < req.rawHeaders.length; i += 2)
      if (!STRIP.has(req.rawHeaders[i].toLowerCase())) headers[req.rawHeaders[i]] = req.rawHeaders[i + 1];
    Object.assign(headers, { host, 'CF-Connecting-IP': visitor(req), 'X-Forwarded-Proto': 'https' });
    addAccessHeaders(req, (k, v) => (headers[k] = v));
    const up = http.request({ host: '127.0.0.1', port, path: req.url, method: req.method, headers }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    });
    up.on('error', () => {
      res.writeHead(502, { 'content-type': 'text/plain' });
      res.end('bad gateway');
    });
    req.pipe(up);
  });
  server.on('upgrade', (req, socket, head) => {
    if (access.mode === 'enforce' && !hasSession(req)) {
      // Access answers an upgrade without a login the same way: a redirect, never a 101
      socket.end(
        'HTTP/1.1 302 Found\r\nlocation: https://team.cloudflareaccess.example/login\r\ncontent-length: 0\r\nconnection: close\r\n\r\n',
      );
      return;
    }
    const up = net.connect(port, '127.0.0.1', () => {
      let raw = `${req.method} ${req.url} HTTP/1.1\r\nHost: ${host}\r\nCF-Connecting-IP: ${visitor(req)}\r\nX-Forwarded-Proto: https\r\n`;
      for (let i = 0; i < req.rawHeaders.length; i += 2)
        if (!STRIP.has(req.rawHeaders[i].toLowerCase()))
          raw += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
      addAccessHeaders(req, (k, v) => (raw += `${k}: ${v}\r\n`));
      up.write(`${raw}\r\n`);
      if (head?.length) up.write(head);
      socket.pipe(up);
      up.pipe(socket);
    });
    const end = () => {
      socket.destroy();
      up.destroy();
    };
    up.on('error', end);
    socket.on('error', end);
    up.on('close', end);
    socket.on('close', end);
  });
  await new Promise((ok, bad) => server.once('error', bad).listen(listenPort, '127.0.0.1', ok));
  return { url: `https://${host}`, host, child: null, stop: () => server.close() };
}
