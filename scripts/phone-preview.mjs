/**
 * One-command PHONE PREVIEW of the team-combat experiment (docs/PHONE_PLAYTEST.md):
 *
 *   npm run phone                 build, serve on the local network, print the URL to open on the phone
 *   npm run phone -- --skip-build serve the build that is already in dist/ (a few seconds)
 *   npm run phone -- --port 4180  another port (default 4173)
 *
 * It runs the normal OFFLINE production build (no server, no online code: the same build the public site is made from)
 * and serves it with `vite preview` bound to every network interface. The Test Lab is part of that build and opens with
 * `?testlab=1`, so the printed address already carries it. Nothing is deployed, uploaded or saved anywhere.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const skipBuild = args.includes('--skip-build');
const portAt = args.indexOf('--port');
const port = portAt >= 0 ? Number(args[portAt + 1]) : Number(process.env.PORT || 4173);
const BASE = '/wahala-game/';
const vite = join(root, 'node_modules', '.bin', 'vite');

const line = (s = '') => process.stdout.write(`${s}\n`);
const fail = (msg) => {
  console.error(`\n${msg}\n`);
  process.exit(1);
};

if (!Number.isInteger(port) || port < 1024 || port > 65535)
  fail('--port must be a number between 1024 and 65535.');
if (!existsSync(vite)) fail('The dependencies are not installed. Run:  npm ci   and then   npm run phone');

/** The addresses a phone on the same Wi-Fi can use, best guess first (private ranges, Wi-Fi / Ethernet names first). */
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const priv = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address);
      const wifi = /^(en0|en1|wlan|wl|wi-?fi|eth|en\d)/i.test(name);
      // a VPN / virtual adapter (utun, bridge, docker, vmnet) is the wrong one for a phone
      const virtual = /^(utun|awdl|llw|bridge|docker|veth|vmnet|vboxnet|tailscale|lo)/i.test(name);
      out.push({ name, address: a.address, rank: (priv ? 0 : 4) + (wifi ? 0 : 2) + (virtual ? 8 : 0) });
    }
  }
  return out.sort((a, b) => a.rank - b.rank);
}

if (!skipBuild) {
  line('1/2  Building the experimental game (about a minute)...');
  // the plain offline build: never an online or platform build, whatever the shell has set
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith('WAHALA_')) delete env[k];
  const built = spawnSync(vite, ['build', '--logLevel', 'warn'], { cwd: root, stdio: 'inherit', env });
  if (built.status !== 0) fail('The build failed (see above). Nothing is being served.');
} else if (!existsSync(join(root, 'dist', 'index.html'))) {
  fail('--skip-build was given but there is no dist/ yet. Run  npm run phone  once without it.');
}

line(skipBuild ? 'Starting the preview server...' : '2/2  Starting the preview server...');
const server = spawn(
  vite,
  ['preview', '--host', '0.0.0.0', '--port', String(port), '--strictPort', '--logLevel', 'warn'],
  {
    cwd: root,
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, WAHALA_ONLINE_ENABLED: '' },
  },
);
let up = false;
server.on('exit', (code) => {
  if (!up)
    fail(
      `The server could not start (port ${port} busy?). Try another port:  npm run phone -- --port ${port + 1}`,
    );
  process.exit(code ?? 0);
});
for (const sig of ['SIGINT', 'SIGTERM'])
  process.on(sig, () => {
    server.kill();
    process.exit(0);
  });

/** Waits until the build answers on this machine, then prints what to do on the phone. */
async function waitUp() {
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}${BASE}`);
      if (res.ok) return true;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

if (!(await waitUp())) {
  server.kill();
  fail('The server did not answer within 20 seconds.');
}
up = true;

const addrs = lanAddresses();
const url = (host) => `http://${host}:${port}${BASE}?testlab=1`;
line();
line('==================================================================================');
line('  WAHALA! team-combat experiment  -  ready for your phone');
line('==================================================================================');
line();
if (addrs.length === 0) {
  line('  No network address was found. Connect this computer to the same Wi-Fi as the phone,');
  line(`  then run this again.  (On this computer only: ${url('localhost')})`);
} else {
  line('  Open this on your phone (same Wi-Fi as this computer):');
  line();
  line(`      ${url(addrs[0].address)}`);
  if (addrs.length > 1) {
    line();
    line('  If that does not load, this computer has other addresses; try one of these instead:');
    for (const a of addrs.slice(1)) line(`      ${url(a.address)}      (${a.name})`);
  }
}
line();
line('  On the phone:');
line('    1. Tap  "Team Combat: Hold the Junction"  (or Squad Skirmish / 16 v 16), then START TEST.');
line('    2. Choose the same-target lockout on that card: A baseline, B balanced, C aggressive.');
line('    3. In the match, tap the pause button: the same A / B / C chips switch it live.');
line();
line('  macOS may ask "Allow node to accept incoming connections?"  Choose Allow.');
line(
  '  A guest or public Wi-Fi often blocks phone-to-computer traffic; use your normal Wi-Fi or a phone hotspot.',
);
line('  Stop with Ctrl+C.  Nothing was deployed or uploaded; the game runs from this computer only.');
line();
