#!/usr/bin/env node
/**
 * Proves no secret of this server leaked into places a stranger (or a tester, or a support person) can read (docs/ops/HOSTED_SECURITY.md):
 *   --dist DIR      the beta client page that the edge serves to everybody
 *   --scan DIR      any folder (a report archive about to be written, saved test reports, the Control Centre's log folder)
 *   --project NAME  the logs of every container of that Docker Compose project
 * It reads every secret VALUE from <state>/secrets (names are reported, values never) and searches for each value, its base64 form and,
 * for a PEM key, its body. Exit 0 = nothing found. Pure matching lives in `findLeaks` (unit-tested: tests/ops/hosted.test.ts).
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const MIN = 12; // shorter values are not secrets (and would match by accident)

/** @returns {{name:string, needles:Buffer[]}[]} one entry per secret file; invite_codes gives one needle per code */
export function secretNeedles(files) {
  const out = [];
  for (const [name, text] of Object.entries(files)) {
    const t = String(text).trim();
    if (!t) continue;
    const values =
      name === 'invite_codes'
        ? t.split('\n').map((x) => x.trim())
        : /BEGIN [A-Z ]*PRIVATE KEY/.test(t)
          ? [
              t
                .split('\n')
                .filter((l) => !l.startsWith('-----'))
                .join(''),
            ]
          : [t];
    if (name === 'admins.json') {
      // the web administrators' password hashes and authenticator keys (docs/ops/HOSTED_ADMIN_ACCESS.md)
      try {
        for (const u of Object.values(JSON.parse(t).users ?? {})) values.push(u.pwHash, u.totpSecret);
      } catch {
        /* a damaged file is reported by the gate, not here */
      }
    }
    const needles = [];
    for (const v of values.filter((x) => x.length >= MIN)) {
      needles.push(Buffer.from(v), Buffer.from(Buffer.from(v).toString('base64')));
    }
    if (name === 'database_url') {
      const m = /:\/\/[^:]+:([^@]+)@/.exec(t);
      if (m && m[1].length >= MIN) needles.push(Buffer.from(m[1]));
    }
    if (needles.length) out.push({ name, needles });
  }
  return out;
}

/** Names of the secrets found in `buffer` (never their values). */
export function findLeaks(secrets, buffer) {
  return secrets.filter((s) => s.needles.some((n) => buffer.includes(n))).map((s) => s.name);
}

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile() && statSync(p).size <= 200 * 1024 * 1024) yield p;
  }
}

function main() {
  const a = process.argv.slice(2);
  const opt = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
  const state = resolve(opt('--state') ?? 'ops/hosted/state');
  const dir = join(state, 'secrets');
  if (!existsSync(dir)) {
    console.error(`no secrets folder at ${dir}`);
    process.exit(2);
  }
  const files = {};
  for (const f of readdirSync(dir))
    if (statSync(join(dir, f)).isFile()) files[f] = readFileSync(join(dir, f), 'utf8');
  const secrets = secretNeedles(files);
  let bad = 0;
  let scanned = 0;
  const check = (label, buf) => {
    scanned++;
    const hit = findLeaks(secrets, buf);
    if (hit.length) {
      bad++;
      console.log(`LEAK  ${label}: contains the value of ${hit.join(', ')}`);
    }
  };
  for (const root of [opt('--dist'), opt('--scan'), join(state, 'logs'), join(state, 'tests')].filter(
    (d) => d && existsSync(d),
  ))
    for (const f of walk(root)) check(f.replace(state, '<state>'), readFileSync(f));
  const project = opt('--project');
  if (project) {
    const ids = spawnSync(
      'docker',
      ['ps', '-aq', '--filter', `label=com.docker.compose.project=${project}`],
      { encoding: 'utf8' },
    )
      .stdout.split('\n')
      .filter(Boolean);
    for (const id of ids) {
      const name = spawnSync('docker', ['inspect', '-f', '{{.Name}}', id], {
        encoding: 'utf8',
      }).stdout.trim();
      const logs = spawnSync('docker', ['logs', id], { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
      check(`container log ${name}`, Buffer.concat([logs.stdout, logs.stderr]));
      // `docker inspect` carries the environment and the command line: secrets are files precisely so they are not here
      check(
        `container configuration ${name}`,
        Buffer.from(spawnSync('docker', ['inspect', id], { encoding: 'utf8' }).stdout),
      );
    }
  }
  console.log(
    `${bad === 0 ? 'PASS' : 'FAIL'}  ${scanned} item(s) searched for ${secrets.length} secrets (${secrets.map((s) => s.name).join(', ')}): ${bad} leak(s)`,
  );
  process.exit(bad === 0 ? 0 : 1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
