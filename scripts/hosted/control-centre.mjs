#!/usr/bin/env node
/**
 * The founder's Control Centre for the HOSTED beta (docs/ops/HOSTED_BETA.md, docs/ops/HOSTED_ADMIN.md): the same panel, API, reports and
 * headless harness as the Mac tunnel test (scripts/beta-tunnel/control-centre.mjs, reused unchanged), started on the SERVER next to the
 * stack instead of on a laptop. It is never published:
 *
 *   * it listens on 127.0.0.1 only; the edge has no route to it (tested: /control /admin /internal ... answer 404 publicly);
 *   * the founder reaches it through an SSH port-forward (`ssh -L 18077:127.0.0.1:18077 you@server`), so the SSH key is the first lock;
 *   * it still needs the panel token (cookie from the private link), a loopback Host header, a same-origin Origin and an `x-wahala-panel`
 *     header on every change, exactly as on the Mac;
 *   * it talks to the match server's control plane over the host-loopback forwarder (control-bridge) with a bearer token held in a 0600 file.
 *
 * Usage (normally through ops/hosted/wahala-hosted.sh panel):
 *   node scripts/hosted/control-centre.mjs --state ops/hosted/state [--port 18077] [--project wahala-hosted]
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { startControlCentre } from '../beta-tunnel/control-centre.mjs';
import { invitationText } from '../beta-tunnel/testers.mjs';
import { createGate } from './admin-gate.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** `--name value` pairs only; anything else is refused (no silent typo). */
export function parseArgs(argv) {
  const o = {};
  argv = argv.filter((a) => a !== '--show-link');
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    const v = argv[i + 1];
    if (!/^--(state|port|project|compose|env-file|control-port)$/.test(k ?? '') || v === undefined)
      throw new Error(`unknown or incomplete option ${k ?? ''}`);
    o[k.slice(2)] = v;
  }
  return o;
}

/** The value of `KEY=value` in an env file (no quotes, last one wins), or ''. */
export function envValue(text, key) {
  let v = '';
  for (const line of String(text).split('\n')) {
    const m = new RegExp(`^${key}=(.*)$`).exec(line.trim());
    if (m) v = m[1].trim();
  }
  return v;
}

/** The hosted invitation: the join link carries the code in the fragment, so no server ever sees it. */
export function hostedInvitation(testers, id, siteUrl) {
  const entry = Object.values(testers).find((t) => `t${t.n}` === id);
  if (!entry || !siteUrl) return null;
  const link = `${siteUrl}/#join=${entry.invite}`;
  return {
    link,
    inviteCode: entry.invite,
    text: invitationText({ link, inviteCode: entry.invite, cloudflare: false }).replace(
      '2. In the game, choose the private test / invite option and type your invite code:\n   ' +
        entry.invite,
      '2. The link already carries your invite code: you do not type anything. If the game asks for a code anyway, it is:\n   ' +
        entry.invite,
    ),
  };
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const state = resolve(o.state ?? join(ROOT, 'ops/hosted/state'));
  const project = o.project ?? 'wahala-hosted';
  const port = Number(o.port ?? 18077);
  const secrets = join(state, 'secrets');
  const envFile = o['env-file'] ?? join(state, 'beta.env');
  if (!existsSync(envFile)) throw new Error(`no ${envFile}: run  ops/hosted/wahala-hosted.sh init  first`);
  const env = readFileSync(envFile, 'utf8');
  const controlPort = Number(o['control-port'] ?? (envValue(env, 'CONTROL_RUMBLE_PORT') || 18090));
  const read = (n) => readFileSync(join(secrets, n), 'utf8').trim();
  const siteUrl = envValue(env, 'PUBLIC_WEB_URL');

  // the panel's own token: persistent (0600), so a service restart does not invalidate a bookmarked link; rotate with --rotate-panel-token in wahala-hosted.sh
  const tokenFile = join(secrets, 'panel_token');
  if (!existsSync(tokenFile)) {
    writeFileSync(tokenFile, randomBytes(16).toString('hex'), { mode: 0o600 });
    chmodSync(tokenFile, 0o600);
  }
  const panelToken = read('panel_token');
  mkdirSync(join(state, 'logs'), { recursive: true, mode: 0o700 });
  mkdirSync(join(state, 'tests'), { recursive: true, mode: 0o700 });
  const testersFile = join(state, 'testers.json');
  if (!existsSync(testersFile)) writeFileSync(testersFile, '{}\n', { mode: 0o600 });
  const composeFiles = (
    o.compose ?? `${join(ROOT, 'ops/beta/compose.yml')},${join(ROOT, 'ops/hosted/compose.hosted.yml')}`
  )
    .split(',')
    .flatMap((f) => ['-f', f]);
  const sh = (cmd, args) => spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8' });
  const commit = sh('git', ['rev-parse', '--short', 'HEAD']).stdout.trim() || null;
  const branch = sh('git', ['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim() || null;
  const dirty = sh('git', ['status', '--porcelain']).stdout.trim() !== '';
  const startedAt = new Date().toISOString();
  const logFile = join(state, 'logs/control-centre.log');
  const log = (m) => {
    try {
      writeFileSync(
        logFile,
        `${new Date().toISOString()} ${String(m).replace(/\b[0-9a-f]{32,}\b/g, '[redacted]')}\n`,
        { flag: 'a', mode: 0o600 },
      );
    } catch {
      /* best effort */
    }
  };

  let stopping = false;
  const cc = await startControlCentre({
    mode: 'hosted',
    port,
    token: panelToken,
    stateDir: state,
    repoRoot: ROOT,
    project,
    controlUrl: `http://127.0.0.1:${controlPort}`,
    controlToken: read('rumble_control_token'),
    files: {
      testers: testersFile,
      invites: join(secrets, 'invite_codes'),
      thresholds: join(state, 'thresholds.json'),
    },
    infra: () => ({
      running: !stopping,
      tunnelUrl: siteUrl || null,
      tunnelUp: true,
      startedAt,
      emailCheck: 'off',
      cloudflareN: null,
    }),
    build: () => ({
      commit: commit ? `${commit}${dirty ? '+' : ''}` : null,
      dirty,
      branch,
      frontendBuiltAt: null,
    }),
    composeBase: ['compose', '-p', project, ...composeFiles, '--env-file', envFile],
    composeEnv: { BETA_STATE: state, GAME_DIST: process.env.GAME_DIST ?? join(ROOT, 'dist-beta') },
    writeGate: () => undefined, // no email gate on a hosted server: admission is the platform's (docs/ops/HOSTED_GUEST_ACCESS.md)
    invitation: (testers, id) => hostedInvitation(testers, id, siteUrl),
    requestStop: () => void shutdown(),
    log,
  });
  // The HTTPS entry for a phone (docs/ops/HOSTED_ADMIN_ACCESS.md): only when the founder switched it on (wahala-hosted.sh admin-web enable) and
  // at least one administrator exists. It needs the real certificate; with the temporary one browsers warn, which is the point of the warning.
  let gate = null;
  if (envValue(env, 'ADMIN_WEB') === '1') {
    const gatePort = Number(envValue(env, 'ADMIN_WEB_PORT') || 8444);
    const domain = siteUrl.replace(/^https:\/\//, '').replace(/:\d+$/, '');
    const g = createGate({
      panelPort: port,
      panelToken,
      adminsFile: join(secrets, 'admins.json'),
      stepsFile: join(state, 'admin-totp-steps.json'),
      auditFile: join(state, 'logs/admin-audit.ndjson'),
      hosts: [`${domain}:${gatePort}`.toLowerCase(), ...(gatePort === 443 ? [domain.toLowerCase()] : [])],
    });
    if (g.store.count() === 0) {
      console.log(
        'HTTPS admin entry: switched on, but there is no administrator yet. Create one:  ops/hosted/wahala-hosted.sh admin-web add NAME',
      );
    } else {
      gate = await g.listenTls({
        port: gatePort,
        keyFile: join(state, 'certs/privkey.pem'),
        certFile: join(state, 'certs/fullchain.pem'),
      });
      console.log(
        `HTTPS admin entry: https://${domain}:${gatePort}/  (password + authenticator code; audit log ${join(state, 'logs/admin-audit.ndjson')})`,
      );
    }
  }
  const link = `http://127.0.0.1:${port}/?k=${panelToken}`;
  console.log(`Control Centre listening on 127.0.0.1:${port} (this server only).`);
  console.log('From YOUR computer, open a tunnel first (leave it running):');
  console.log(`  ssh -N -L ${port}:127.0.0.1:${port} <user>@<server>`);
  console.log(
    `then open the private link (the token is in the file ${join(secrets, 'panel_token')}; it is not logged; add --show-link to print it once):`,
  );
  console.log(
    process.argv.includes('--show-link')
      ? `  ${link}`
      : `  http://127.0.0.1:${port}/?k=<contents of panel_token>`,
  );

  async function shutdown() {
    if (stopping) return;
    stopping = true;
    await gate?.close();
    await cc.stop();
    process.exit(0);
  }
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`control centre: ${e.message}`);
    process.exit(1);
  });
}
