#!/usr/bin/env node
/**
 * `npm run preview:phone` (alias `npm run phone`): the offline game of THIS checkout, built and served to phones on the same Wi-Fi.
 * Nothing is published: it is a local web server on this machine (0.0.0.0), the offline build (the online adapter is
 * NOT compiled in: any WAHALA_ONLINE_* value in the environment is removed for the build), and nothing leaves the
 * machine. docs/CAREER_ARSENAL_PREVIEW.md.
 *
 * It prints the addresses to open on the phone, including the `?arsenal` link (Fighter & Loadout with the three
 * experimental generators) and the Test Lab link. Ctrl-C stops it.
 * Options: `--port N` (default 4180), `--no-build` (serve the dist/ already built), `--local` (this machine only), `--help`.
 */
import { spawn, spawnSync } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lanAddresses } from './dev-online.mjs';

export const DEFAULT_PORT = 4180;
/** `vite preview` serves the build under the repository's Pages path (vite.config.ts). */
export const BASE = '/wahala-game/';

export const parseArgs = (argv) => {
  const out = { port: DEFAULT_PORT, build: true, lan: true, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--no-build' || a === '--skip-build') out.build = false;
    else if (a === '--local') out.lan = false;
    else if (a === '--port') out.port = Number(argv[++i]);
    else throw new Error(`unknown option ${a} (try --help)`);
  }
  if (!Number.isInteger(out.port) || out.port < 1 || out.port > 65535)
    throw new Error('--port needs 1-65535');
  return out;
};

/** The links worth opening, for each address this machine can be reached on. */
export const previewLinks = ({ addresses, port }) => {
  const hosts = addresses.length ? addresses : ['localhost'];
  const links = [];
  for (const h of hosts) {
    const root = `http://${h}:${port}${BASE}`;
    links.push(
      { label: 'Fighter Builder + generators', url: `${root}?arsenal` },
      { label: 'Test Lab (scenario list)', url: `${root}?testlab=1` },
      { label: 'Normal game (Standard only)', url: root },
    );
  }
  return links;
};

const HELP = `npm run preview:phone [-- options]
  Builds the game of this checkout and serves it to phones on the same Wi-Fi. Nothing is published.
  --port N     web port (default ${DEFAULT_PORT})
  --no-build   serve the dist/ that is already built
  --local      this machine only (no phone)
  --help       this text`;

const say = (m) => console.log(`[preview] ${m}`);

async function waitFor(url, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(HELP);
    return;
  }
  const root = fileURLToPath(new URL('..', import.meta.url));
  const vite = resolve(root, 'node_modules/vite/bin/vite.js');
  // the offline build: the online adapter is compiled in only when these are set (vite.config.ts)
  const env = { ...process.env, WAHALA_ONLINE_ENABLED: '', WAHALA_ONLINE_URL: '' };
  if (opts.build) {
    say('building the offline game (about a minute the first time) ...');
    const b = spawnSync(process.execPath, [vite, 'build'], { cwd: root, env, stdio: 'inherit' });
    if (b.status !== 0) {
      console.error('[preview] the build failed: see above');
      process.exit(b.status ?? 1);
    }
  }
  const host = opts.lan ? '0.0.0.0' : '127.0.0.1';
  const server = spawn(
    process.execPath,
    [vite, 'preview', '--host', host, '--port', String(opts.port), '--strictPort'],
    { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit'] },
  );
  const stop = (code) => {
    server.kill('SIGTERM');
    setTimeout(() => process.exit(code), 500);
  };
  process.on('SIGINT', () => stop(0));
  process.on('SIGTERM', () => stop(0));
  server.once('exit', (code) => {
    say(
      `the web server ended (exit ${code}): is port ${opts.port} already in use? try --port ${opts.port + 1}`,
    );
    process.exit(code || 1);
  });

  if (!(await waitFor(`http://127.0.0.1:${opts.port}${BASE}`, 60_000))) {
    say('NOT READY after 60 s: see the logs above');
    return;
  }
  const addresses = opts.lan ? lanAddresses(networkInterfaces()) : [];
  const lines = ['', opts.lan ? 'READY. Open on the phone (same Wi-Fi):' : 'READY (this machine only):'];
  for (const { label, url } of previewLinks({ addresses, port: opts.port }))
    lines.push(`  ${label.padEnd(30)} ${url}`);
  if (opts.lan && addresses.length === 0)
    lines.push('  (no Wi-Fi / LAN address found: connect to a network, or use --local)');
  lines.push(
    'Open the first link. Add it to the phone bookmarks: the ?arsenal part must stay on the address.',
    'Stop with Ctrl-C. Trouble? docs/CAREER_ARSENAL_PREVIEW.md',
    '',
  );
  say(lines.join('\n'));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((e) => {
    console.error(`[preview] ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
