/**
 * Career XP switches in the beta stack (docs/CAREER_STAGE_B.md): both are OFF unless the operator sets them for a supervised XP
 * test, and only the right service receives each one. Read two ways: the file text (always) and `docker compose config` (when
 * Docker Compose is installed), which shows what the services would really be given.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM without types
import { careerSwitchEnv, judgeCareerSwitches } from '../../scripts/beta-tunnel/lib.mjs';

const ROOT = join(__dirname, '..', '..');
const BETA = join(ROOT, 'ops/beta/compose.yml');
const TUNNEL = join(ROOT, 'ops/beta/compose.tunnel.yml');

/** The text of one top-level service block of a compose file. */
function serviceBlock(file: string, name: string): string {
  const lines = readFileSync(file, 'utf8').split('\n');
  const start = lines.findIndex((l) => l === `  ${name}:`);
  if (start < 0) return '';
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^ {2}[a-z][a-z-]*:\s*$/.test(lines[i]!) || /^[a-z]/.test(lines[i]!)) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join('\n');
}

describe('compose files: the Career switches default to OFF and reach only their own service', () => {
  it('the platform gets PLATFORM_CAREER_ENABLED, defaulting to 0, and nothing else does', () => {
    expect(serviceBlock(BETA, 'platform')).toContain(
      'PLATFORM_CAREER_ENABLED: ${PLATFORM_CAREER_ENABLED:-0}',
    );
    for (const s of ['rumble', 'migrate', 'edge', 'backup', 'monitor'])
      expect(serviceBlock(BETA, s), s).not.toContain('PLATFORM_CAREER_ENABLED');
  });

  it('the match server gets PLATFORM_QUICK_TICKETS, defaulting to 0, and nothing else does', () => {
    expect(serviceBlock(BETA, 'rumble')).toContain('PLATFORM_QUICK_TICKETS: ${PLATFORM_QUICK_TICKETS:-0}');
    for (const s of ['platform', 'migrate', 'edge', 'backup', 'monitor'])
      expect(serviceBlock(BETA, s), s).not.toContain('PLATFORM_QUICK_TICKETS');
  });

  it('no compose file or env example switches either on', () => {
    for (const f of [
      BETA,
      TUNNEL,
      'ops/compose/compose.platform.yml',
      'ops/compose/compose.local.yml',
      'ops/compose/compose.edge.yml',
    ]) {
      const text = readFileSync(f.startsWith('/') ? f : join(ROOT, f), 'utf8');
      expect(text, f).not.toMatch(/PLATFORM_(CAREER_ENABLED|QUICK_TICKETS):\s*['"]?(1|true)/i);
    }
    expect(readFileSync(join(ROOT, 'ops/env/platform.env.example'), 'utf8')).toMatch(
      /^PLATFORM_CAREER_ENABLED=0$/m,
    );
    expect(readFileSync(join(ROOT, 'ops/env/server.env.example'), 'utf8')).toMatch(
      /^PLATFORM_QUICK_TICKETS=0$/m,
    );
  });

  it('the launcher can switch them on only through its one explicit option', () => {
    const launcher = readFileSync(join(ROOT, 'scripts/beta-tunnel.mjs'), 'utf8');
    expect(launcher).toContain('--career-xp-test');
    expect((launcher.match(/PLATFORM_QUICK_TICKETS/g) ?? []).length).toBeGreaterThan(0);
  });
});

const hasCompose = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8' }).status === 0;

/** What `docker compose config` says the two services would get, for the given operator environment. */
function resolved(extra: Record<string, string>): {
  platform: Record<string, string>;
  rumble: Record<string, string>;
} {
  const dir = mkdtempSync(join(tmpdir(), 'career-flags-'));
  const envFile = join(dir, 'x.env');
  writeFileSync(
    envFile,
    'GAME_ORIGINS=https://x.example.test\nPUBLIC_WEB_URL=https://x.example.test\nGAME_DIST=/tmp/game\n',
  );
  const env = { ...process.env, BETA_STATE: dir } as Record<string, string | undefined>;
  delete env.PLATFORM_CAREER_ENABLED;
  delete env.PLATFORM_QUICK_TICKETS;
  const r = spawnSync(
    'docker',
    [
      'compose',
      '-p',
      'career-flags-test',
      '-f',
      BETA,
      '-f',
      TUNNEL,
      '--env-file',
      envFile,
      'config',
      '--format',
      'json',
    ],
    { encoding: 'utf8', env: { ...env, ...extra }, maxBuffer: 1 << 26 },
  );
  expect(r.status, r.stderr).toBe(0);
  const cfg = JSON.parse(r.stdout) as { services: Record<string, { environment: Record<string, string> }> };
  return { platform: cfg.services.platform!.environment, rumble: cfg.services.rumble!.environment };
}

describe.skipIf(!hasCompose)(
  'docker compose config (the real tunnel stack: compose.yml + compose.tunnel.yml)',
  () => {
    it('a plain start: Career XP off, quick tickets off', () => {
      const c = resolved({});
      expect(c.platform.PLATFORM_CAREER_ENABLED).toBe('0');
      expect(c.rumble.PLATFORM_QUICK_TICKETS).toBe('0');
    });

    it('only an explicit operator setting turns them on, and each reaches only its own service', () => {
      const c = resolved({ PLATFORM_CAREER_ENABLED: '1', PLATFORM_QUICK_TICKETS: '1' });
      expect(c.platform.PLATFORM_CAREER_ENABLED).toBe('1');
      expect(c.rumble.PLATFORM_QUICK_TICKETS).toBe('1');
      expect(c.platform.PLATFORM_QUICK_TICKETS).toBeUndefined();
      expect(c.rumble.PLATFORM_CAREER_ENABLED).toBeUndefined();
      // switching on one does not switch on the other
      expect(resolved({ PLATFORM_CAREER_ENABLED: '1' }).rumble.PLATFORM_QUICK_TICKETS).toBe('0');
      expect(resolved({ PLATFORM_QUICK_TICKETS: '1' }).platform.PLATFORM_CAREER_ENABLED).toBe('0');
    });
  },
);

describe('the launcher decides the switches', () => {
  it('a plain start removes both, even when an old export is still in the shell', () => {
    const env = careerSwitchEnv(false, {
      PATH: '/bin',
      PLATFORM_CAREER_ENABLED: '1',
      PLATFORM_QUICK_TICKETS: '1',
    });
    expect(env.PLATFORM_CAREER_ENABLED).toBeUndefined();
    expect(env.PLATFORM_QUICK_TICKETS).toBeUndefined();
    expect(env.PATH).toBe('/bin');
  });

  it('--career-xp-test sets both to 1 and nothing else changes', () => {
    const env = careerSwitchEnv(true, { PATH: '/bin' });
    expect(env).toEqual({ PATH: '/bin', PLATFORM_CAREER_ENABLED: '1', PLATFORM_QUICK_TICKETS: '1' });
  });

  it('judges what the services logged: right answer passes, wrong answer fails, missing is only unconfirmed', () => {
    const off = [
      'Career XP: OFF (matches are recorded, no XP is paid)',
      'public quick play: quick-play tickets NOT accepted (default)',
    ];
    const on = [
      'Career XP: ON (PLATFORM_CAREER_ENABLED)',
      'public quick play: quick-play tickets ACCEPTED (PLATFORM_QUICK_TICKETS=1, Career XP test)',
    ];
    expect(judgeCareerSwitches(off[0], off[1], false)).toMatchObject({ ok: true, confirmed: true });
    expect(judgeCareerSwitches(on[0], on[1], true)).toMatchObject({ ok: true, confirmed: true });
    // asked for OFF but a service says ON (or the reverse): stop
    expect(judgeCareerSwitches(on[0], off[1], false).ok).toBe(false);
    expect(judgeCareerSwitches(off[0], on[1], false).ok).toBe(false);
    expect(judgeCareerSwitches(off[0], off[1], true).ok).toBe(false);
    // the latest line wins (a restart logs again)
    expect(judgeCareerSwitches(`${on[0]}\n${off[0]}`, off[1], false).ok).toBe(true);
    // nothing logged yet: not a failure, not a confirmation
    expect(judgeCareerSwitches('', '', false)).toMatchObject({ ok: true, confirmed: false });
  });
});
