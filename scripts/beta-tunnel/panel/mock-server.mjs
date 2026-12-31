#!/usr/bin/env node
// =============================================================================================
// DEV TOOL ONLY. Not the Control Centre server.
//
// A dependency-free mock of the Control Centre API (docs/ops/CONTROL_CENTRE.md, "API of the panel
// server") plus a static server for this folder, so the panel can be developed and screenshotted
// without Docker, a tunnel or the match server. All data here is invented (example.* addresses,
// made-up numbers). The real server is scripts/beta-tunnel/control-centre.mjs.
//
//   node scripts/beta-tunnel/panel/mock-server.mjs [port]     (default 18099, 127.0.0.1 only)
//   open http://127.0.0.1:18099/?scenario=filling
//
// Scenarios (query ?scenario= on the page URL, or GET /__mock/scenario?name=...):
//   idle     no test room; history, testers and metrics idle (some metrics not available)
//   filling  lobby, 3 of 4 humans connected, 2 ready (START refused)
//   ready    lobby, everybody ready (START allowed); the Cloudflare list is stale
//   playing  match in progress with live points (one metric over its warning line, one player dropped)
//   results  match finished, report filed in the history
//   stale    like playing, but the API stops answering after 4 s (shows the "not reachable" banner)
//   unauth   every API call answers 401
// In the idle scenario people join the room by themselves after you open it; press START to run
// the countdown -> playing -> results cycle (3 s + 12 s).
// =============================================================================================
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { capacityByPreset, capacityResultOf } from '../report.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/panel.css': ['panel.css', 'text/css; charset=utf-8'],
  '/panel.js': ['panel.js', 'text/javascript; charset=utf-8'],
};

const PRESETS = [
  { id: 'connectivity', label: 'Connectivity Test', humans: 2, bots: 30 },
  { id: 'gameplay', label: 'Gameplay Test', humans: 4, bots: 28 },
  { id: 'stability', label: 'Network Stability Test', humans: 8, bots: 24 },
  { id: 'performance', label: 'Performance Test', humans: 16, bots: 16 },
  { id: 'capacity', label: 'Full Capacity Test', humans: 32, bots: 0 },
];
const ARENAS = [
  { id: 'rumbleOshodi', label: 'Oshodi Transport Metropolis' },
  { id: 'rumbleOjuelegba', label: 'Ojuelegba Junction' },
  { id: 'rumbleMarina', label: 'Marina Waterfront' },
];
const DIFFICULTIES = ['rookie', 'easy', 'standard', 'hard', 'expert', 'master', 'nightmare'];

const iso = (ms) => new Date(ms).toISOString();
const MEMBER_NAMES = ['Ada', 'Bayo', 'Chidi', 'Dayo', 'Ebere', 'Femi', 'Gozie', 'Halima'];

// ---------------------------------------------------------------------------------------------
// Scenario state
// ---------------------------------------------------------------------------------------------
let M = null;

function defaults() {
  return {
    mode: 'deathmatch',
    arena: 'random',
    durationSec: 180,
    difficulty: 'standard',
    friendlyFire: false,
    evidence: 'real',
  };
}

function mkConfig(body, prev) {
  const opts = { ...defaults(), ...(prev ? stripPreset(prev) : {}) };
  for (const k of ['mode', 'arena', 'durationSec', 'difficulty', 'friendlyFire', 'evidence']) {
    if (body[k] !== undefined) opts[k] = body[k];
  }
  if (opts.mode !== 'team') opts.friendlyFire = false;
  let humans;
  let bots;
  let preset;
  let label;
  if (body.preset === 'custom') {
    humans = body.humans;
    bots = body.bots;
    if (!Number.isInteger(humans) || humans < 1 || humans > 32) return { error: 'humans must be 1 to 32' };
    if (!Number.isInteger(bots) || bots < 0 || bots > 31) return { error: 'bots must be 0 to 31' };
    if (humans + bots > 32 || humans + bots < 2) return { error: 'humans + bots must be 2 to 32' };
    preset = 'custom';
    label = 'Custom Test';
  } else {
    const p = PRESETS.find((x) => x.id === body.preset);
    if (!p) return { error: 'unknown preset' };
    ({ humans, bots, id: preset, label } = p);
  }
  return { config: { preset, label, humans, bots, ...opts } };
}
function stripPreset(c) {
  const { mode, arena, durationSec, difficulty, friendlyFire, evidence } = c;
  return { mode, arena, durationSec, difficulty, friendlyFire, evidence };
}

function mkMember(i, over = {}) {
  return {
    id: `m${i + 1}`,
    name: MEMBER_NAMES[i % MEMBER_NAMES.length],
    ready: false,
    connected: true,
    botControlled: false,
    verified: true,
    seat: null,
    drops: 0,
    reconnects: 0,
    telemetry: null,
    ...over,
  };
}
const phoneTel = {
  reports: 3,
  fps: 57.2,
  fpsMin: 41,
  frameP95Ms: 22,
  rttP50Ms: 35,
  rttP95Ms: 80,
  jitterMs: 5,
  loadMs: 2800,
  errors: 0,
  device: 'phone',
  browser: 'safari',
};
const deskTel = {
  reports: 4,
  fps: 60,
  fpsMin: 54,
  frameP95Ms: 17,
  rttP50Ms: 22,
  rttP95Ms: 41,
  jitterMs: 3,
  loadMs: 1500,
  errors: 0,
  device: 'desktop',
  browser: 'chrome',
};

function mkSession(config) {
  M.sessionSeq += 1;
  return {
    id: `ts-mock${M.sessionSeq}`,
    createdAt: iso(Date.now() - 90_000),
    config,
    phase: 'lobby',
    roomCode: 'K7M4QX',
    countdownUntil: null,
    playingUntil: null,
    waitingForSlot: false,
    members: [],
    matches: [],
    running: null,
    telemetryRejected: 0,
    announced: true,
  };
}

function seedTesters() {
  const row = (n, email, status, lastSeenMin, inList = true) => ({
    id: `t${n}`,
    email,
    addedAt: iso(Date.now() - 86_400_000),
    status,
    lastSeen: lastSeenMin === null ? null : iso(Date.now() - lastSeenMin * 60_000),
    inCloudflareList: inList,
    hasInviteCode: true,
  });
  return [
    row(1, 'ada@example.com', 'connected', 0),
    row(2, 'bayo@example.org', 'joined', 2),
    row(3, 'chidi.okafor@example.net', 'signed_in', 15),
    row(4, 'dayo@example.com', 'entered', 125),
    row(5, 'ebere@example.org', 'invited', null),
    row(6, 'femi@example.net', 'connected', 1),
    row(7, 'gozie@example.com', 'invited', null),
    row(8, 'halima@example.org', 'joined', 8),
  ];
}

function seedHistory() {
  const t = (n, hoursAgo, o) => ({
    id: `2026120${n}-1015-${o.preset}`,
    date: iso(Date.now() - hoursAgo * 3_600_000),
    final: true,
    mode: 'deathmatch',
    arena: 'random',
    ...o,
  });
  return [
    t(3, 26, {
      preset: 'gameplay',
      label: 'Gameplay Test',
      evidence: 'real',
      verdict: 'PASS',
      targetHumans: 4,
      humansAtStart: 4,
      peakHumans: 4,
      botsAtStart: 28,
      cpuP95: 38.4,
      tickHzMin: 59.1,
      rttP95: 96,
    }),
    t(2, 50, {
      preset: 'stability',
      label: 'Network Stability Test',
      evidence: 'simulated',
      verdict: 'WARNING',
      targetHumans: 8,
      humansAtStart: 8,
      peakHumans: 8,
      botsAtStart: 24,
      cpuP95: 72.9,
      tickHzMin: 57.2,
      rttP95: null,
    }),
    t(2, 52, {
      preset: 'capacity',
      label: 'Full Capacity Test',
      evidence: 'simulated',
      verdict: 'FAIL',
      targetHumans: 32,
      humansAtStart: 32,
      peakHumans: 32,
      botsAtStart: 0,
      cpuP95: 94.1,
      tickHzMin: 44.6,
      rttP95: null,
    }),
    t(1, 75, {
      preset: 'connectivity',
      label: 'Connectivity Test',
      evidence: 'real',
      verdict: 'INCOMPLETE',
      targetHumans: 2,
      humansAtStart: 1,
      peakHumans: 1,
      botsAtStart: 31,
      cpuP95: 12.0,
      tickHzMin: 59.9,
      rttP95: 143,
    }),
  ];
}

function newState(scenario) {
  M = {
    scenario,
    startedAt: Date.now() - 47 * 60_000,
    tunnelUp: true,
    running: true,
    session: null,
    testers: seedTesters(),
    history: seedHistory(),
    harness: { state: 'idle', message: '' },
    live: [],
    sessionSeq: 0,
    cloudflareListStale: false,
    stress: false,
    autoJoin: false,
    failAfter: null,
    nextTester: 9,
    activeTest: null,
    warnings: [],
    docker: true,
  };
  const now = Date.now();
  const gameplay = () => mkConfig({ preset: 'gameplay' }).config;
  if (scenario === 'idle') {
    M.autoJoin = true;
    M.docker = 'partial';
  } else if (scenario === 'filling') {
    M.session = mkSession(gameplay());
    M.session.members = [
      mkMember(0, { ready: true, telemetry: phoneTel }),
      mkMember(1, { ready: false }),
      mkMember(2, { ready: true, telemetry: deskTel }),
    ];
    M.warnings = ['Bayo has been in the lobby for 4 minutes without pressing Ready.'];
  } else if (scenario === 'ready') {
    M.session = mkSession(gameplay());
    M.session.members = [0, 1, 2, 3].map((i) =>
      mkMember(i, { ready: true, telemetry: i === 0 ? phoneTel : i === 2 ? deskTel : null }),
    );
    M.cloudflareListStale = true;
    M.testers.push({
      id: 't9',
      email: 'ife@example.org',
      addedAt: iso(now - 600_000),
      status: 'invited',
      lastSeen: null,
      inCloudflareList: false,
      hasInviteCode: true,
    });
    M.nextTester = 10;
  } else if (scenario === 'playing' || scenario === 'stale') {
    M.session = mkSession(gameplay());
    M.session.members = [
      mkMember(0, { ready: true, telemetry: phoneTel }),
      mkMember(1, { ready: true }),
      mkMember(2, { ready: true, telemetry: deskTel }),
      mkMember(3, { ready: true, connected: false, botControlled: true, drops: 1 }),
    ];
    M.session.phase = 'playing';
    M.session.playingUntil = now + 10 * 60_000;
    M.session.running = mkRecord(M.session, 1, 4);
    M.session.running.drops = 1;
    M.activeTest = {
      id: '20261203-101500-gameplay',
      preset: 'gameplay',
      matchN: 1,
      startedAt: iso(now - 70_000),
    };
    M.stress = true;
    M.warnings = ['The match step time (p99) is 13.4 ms; the limit is 16.7 ms.'];
    if (scenario === 'stale') M.failAfter = now + 4000;
  } else if (scenario === 'results') {
    M.session = mkSession(gameplay());
    M.session.members = [0, 1, 2, 3].map((i) =>
      mkMember(i, { ready: true, telemetry: i === 0 ? phoneTel : null }),
    );
    M.session.phase = 'results';
    const rec = mkRecord(M.session, 1, 4);
    rec.completed = true;
    rec.endedAt = iso(now - 8000);
    rec.peakConnectedHumans = 4;
    rec.connectedAtEnd = 4;
    M.session.matches = [rec];
    M.history.unshift(mkHistoryEntry(M.session, rec));
  }
  seedLive(scenario);
}

function mkRecord(sess, n, humansAtStart) {
  const c = sess.config;
  return {
    n,
    startedAt: iso(Date.now() - 70_000),
    endedAt: null,
    targetHumans: c.humans,
    humansAtStart,
    botsAtStart: Math.max(0, c.humans + c.bots - humansAtStart),
    belowTarget: humansAtStart < c.humans,
    startOverride: { allowFewer: humansAtStart < c.humans, allowUnready: false },
    mode: c.mode,
    arena: c.arena,
    durationSec: c.durationSec,
    difficulty: c.difficulty,
    evidence: c.evidence,
    peakConnectedHumans: humansAtStart,
    connectedAtEnd: null,
    drops: 0,
    reconnects: 0,
    botTakeovers: 0,
    completed: false,
  };
}

function mkHistoryEntry(sess, rec) {
  const pts = M.live.filter((p) => p.phase === 'playing');
  const cpu = pts.map((p) => p.cpu).sort((a, b) => a - b);
  const hz = pts.map((p) => p.tickHz).filter((v) => v !== null);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15).replace('T', '-');
  return {
    id: `${stamp}-${sess.config.preset}-${rec.n}`,
    date: iso(Date.now()),
    preset: sess.config.preset,
    label: sess.config.label,
    evidence: rec.evidence,
    verdict: rec.belowTarget ? 'INCOMPLETE' : rec.drops > 0 ? 'WARNING' : 'PASS',
    targetHumans: rec.targetHumans,
    humansAtStart: rec.humansAtStart,
    peakHumans: rec.peakConnectedHumans,
    botsAtStart: rec.botsAtStart,
    mode: rec.mode,
    arena: rec.arena,
    cpuP95: cpu.length ? cpu[Math.floor(cpu.length * 0.95)] : null,
    tickHzMin: hz.length ? Math.min(...hz) : null,
    rttP95: rec.evidence === 'simulated' ? null : 88,
    final: true,
  };
}

// ---------------------------------------------------------------------------------------------
// Live points (deterministic wiggle, so screenshots look the same every time)
// ---------------------------------------------------------------------------------------------
function wig(t, a, b) {
  return Math.sin(t * 0.37) * a + Math.sin(t * 1.31 + 2) * b;
}
function mkPoint(t, phase, connected, stress) {
  const playing = phase === 'playing';
  const r1 = (v) => Math.round(v * 10) / 10;
  const p = {
    t,
    phase,
    connected,
    cpu: r1(playing ? 34 + wig(t, 5, 3) : 4 + wig(t, 0.8, 0.4)),
    rssMb: Math.round(playing ? 236 + wig(t, 4, 2) : 188 + wig(t, 1, 0.5)),
    tickHz: playing ? r1(59.9 + wig(t, 0.12, 0.08)) : null,
    stepP99: playing ? r1((stress ? 11.6 : 3.2) + wig(t, 0.6, 0.4)) : null,
    latenessP99: playing ? r1(4.2 + wig(t, 1.5, 0.8) + (t % 61 < 3 ? 17 : 0)) : null,
    loopP99: r1(playing ? 3 + wig(t, 1, 0.8) : 1.1 + wig(t, 0.1, 0.1)),
    outKBps: Math.round(playing ? 190 + wig(t, 25, 10) : 3 + wig(t, 0.5, 0.2)),
    inMsgsPerSec:
      M && M.scenario === 'idle' ? null : Math.round(playing ? 150 + wig(t, 20, 8) : 4 + wig(t, 1, 0.5)),
  };
  if (stress && playing && t % 1 === 0 && M._ramp) {
    p.stepP99 = r1(13.4 + wig(t, 0.3, 0.2));
    p.loopP99 = 46.3;
  }
  return p;
}
function seedLive(scenario) {
  const now = Math.floor(Date.now() / 1000);
  const connected = M.session ? M.session.members.filter((m) => m.connected).length : 0;
  M.live = [];
  for (let i = 179; i >= 0; i--) {
    const playing = (scenario === 'playing' || scenario === 'stale') && i < 120;
    const finished = scenario === 'results' && i > 12 && i < 100;
    M._ramp = scenario === 'playing' || scenario === 'stale' ? i < 12 : false;
    M.live.push(
      mkPoint(
        now - i,
        playing || finished ? 'playing' : M.session ? M.session.phase : 'lobby',
        connected,
        M.stress || finished,
      ),
    );
  }
  M._ramp = M.stress;
}
function pushLive() {
  const t = Math.floor(Date.now() / 1000);
  const phase = M.session ? M.session.phase : 'lobby';
  const connected = M.session ? M.session.members.filter((m) => m.connected).length : 0;
  M._ramp = M.stress;
  M.live.push(mkPoint(t, phase, connected, M.stress));
  if (M.live.length > 180) M.live.shift();
}

// ---------------------------------------------------------------------------------------------
// Start rule and session view
// ---------------------------------------------------------------------------------------------
function counts(sess) {
  const c = sess.config;
  const connected = sess.members.filter((m) => m.connected).length;
  const ready = sess.members.filter((m) => m.connected && m.ready).length;
  return {
    target: c.humans,
    connected,
    ready,
    inRoom: sess.members.length,
    extra: Math.max(0, connected - c.humans),
    botsExpected: c.bots,
    botsIfStartedNow: Math.max(0, c.humans + c.bots - connected),
    disconnected: sess.members.length - connected,
  };
}

function decide(sess, { allowFewer, allowUnready }) {
  const k = counts(sess);
  const base = {
    humans: k.connected,
    bots: k.botsIfStartedNow,
    belowTarget: k.connected < k.target,
    readyCount: k.ready,
    connectedCount: k.connected,
  };
  const no = (refusal, message) => ({ ok: false, refusal, message, ...base });
  if (sess.phase !== 'lobby') return no('not_in_lobby', 'The test is not in the lobby.');
  if (k.connected === 0) return no('no_humans', 'Nobody is connected yet.');
  if (k.connected < k.target && !allowFewer) {
    const n = k.target - k.connected;
    return no(
      'waiting_for_humans',
      `Waiting for ${n} more human${n === 1 ? '' : 's'}: ${k.connected} of ${k.target} are connected.`,
    );
  }
  if (allowFewer && k.connected >= k.target) return no('at_target', 'Everybody is here: use START.');
  if (k.ready < k.connected && !allowUnready) {
    const n = k.connected - k.ready;
    return no('not_ready', `${n} connected player${n === 1 ? ' is' : 's are'} not ready yet.`);
  }
  return { ok: true, refusal: null, message: 'Ready to start.', ...base };
}

function sessionView(sess) {
  if (!sess) return null;
  const now = Date.now();
  return {
    id: sess.id,
    createdAt: sess.createdAt,
    config: sess.config,
    phase: sess.phase,
    roomCode: sess.roomCode,
    countdownMs: sess.phase === 'countdown' ? Math.max(0, sess.countdownUntil - now) : null,
    waitingForSlot: sess.waitingForSlot,
    members: sess.members,
    counts: counts(sess),
    start: {
      strict: decide(sess, { allowFewer: false, allowUnready: false }),
      fewer: decide(sess, { allowFewer: true, allowUnready: false }),
    },
    running: sess.running,
    matches: sess.matches,
    telemetryRejected: sess.telemetryRejected,
    announced: sess.announced,
  };
}

function dockerView() {
  if (!M.docker) return null;
  const j = (a) => Math.round((a + wig(Date.now() / 1000, 0.6, 0.3)) * 10) / 10;
  const busy = M.session && M.session.phase === 'playing';
  return {
    at: iso(Date.now() - 1500),
    rumble: { cpuPercent: j(busy ? 36 : 4), memMb: busy ? 238 : 190, memLimitMb: 1024 },
    platform: { cpuPercent: j(1.6), memMb: 118, memLimitMb: 512 },
    db: { cpuPercent: j(0.8), memMb: 64, memLimitMb: 512 },
    edge: M.docker === 'partial' ? null : { cpuPercent: j(busy ? 7 : 0.5), memMb: 22, memLimitMb: 256 },
  };
}

function stateView() {
  const now = Date.now();
  const up = M.running;
  const sess = M.session;
  const live = M.live.slice(-180);
  return {
    now: iso(now),
    infra: {
      running: up,
      tunnelUrl: up && M.tunnelUp ? 'https://quiet-river-lamp.trycloudflare.com' : null,
      tunnelUp: up && M.tunnelUp,
      startedAt: iso(M.startedAt),
      build: {
        commit: '7989af4',
        dirty: M.scenario === 'ready',
        branch: 'claude/wahala-beta-control-centre-v1',
        frontendBuiltAt: iso(M.startedAt - 600_000),
      },
      emailCheck: 'cloudflare',
      services: ['edge', 'platform', 'rumble', 'db', 'monitor', 'backup'].map((name) => ({
        name,
        state: 'running',
        health: name === 'backup' || name === 'monitor' ? 'none' : 'healthy',
      })),
      backend: { matchServer: 'ok', platform: 'ok', database: 'ok' },
      docker: dockerView(),
      cloudflareListStale: M.cloudflareListStale,
    },
    session: sessionView(sess),
    live: { points: live, current: live.length ? live[live.length - 1] : null },
    activeTest: M.activeTest,
    history: M.history.slice(0, 20).map((t) => ({ ...t, capacityResult: resultOf(t) })),
    capacity: capacityByPreset(M.history.map((t) => ({ ...t, capacityResult: resultOf(t) }))),
    harness: M.harness,
    warnings: M.warnings,
  };
}

// ---------------------------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------------------------
/** The capacity result of a mock row, by the real rule. */
const resultOf = (t) => capacityResultOf({ ...t, peakHumans: t.peakHumans });

/** Invented feedback, with a comment that must show as plain text. */
const MOCK_FEEDBACK = {
  count: 2,
  averageRating: 3.5,
  smooth: { yes: 1, someLag: 1, lotOfLag: 0 },
  controlsOk: { yes: 2, no: 0 },
  entries: [
    {
      player: 'P1',
      rating: 4,
      smooth: 'yes',
      controlsOk: true,
      comment: '<img src=x onerror=alert(1)> good',
    },
    { player: 'P2', rating: 3, smooth: 'some_lag', controlsOk: true, comment: '' },
  ],
};
function reportMd(t) {
  return [
    `# Test report ${t.id}`,
    '',
    `- Capacity: ${t.targetHumans}-player (${t.label})`,
    `- Evidence: **${t.evidence === 'simulated' ? 'SIMULATED (not real people; does not count as real-human acceptance)' : 'REAL'}**`,
    `- Verdict: **${t.verdict}**`,
    `- Humans at start: ${t.humansAtStart} of ${t.targetHumans}; peak ${t.peakHumans}; bots ${t.botsAtStart}`,
    '',
    '## Measurements (mock data)',
    '',
    '| Measure | Value | Limit |',
    '| --- | --- | --- |',
    `| Server CPU p95 | ${t.cpuP95 ?? 'n/a'} % | 70 % warn, 90 % fail |`,
    `| Lowest tick rate | ${t.tickHzMin ?? 'n/a'} Hz | 58 Hz warn |`,
    `| RTT p95 | ${t.rttP95 ?? 'n/a'} ms | n/a |`,
    '',
    t.verdict === 'INCOMPLETE'
      ? 'This test had fewer humans than planned and cannot count as a full test of this capacity.'
      : 'All sections follow the contract; this is a mock report.',
    '',
  ].join('\n');
}
const CSV_COLS = [
  'id',
  'date',
  'preset',
  'evidence',
  'verdict',
  'targetHumans',
  'humansAtStart',
  'peakHumans',
  'botsAtStart',
  'cpuP95',
  'tickHzMin',
  'rttP95',
];
const csvRow = (t) =>
  CSV_COLS.map((c) => (t[c] === null || t[c] === undefined ? '' : String(t[c]))).join(',');

// ---------------------------------------------------------------------------------------------
// Time-driven changes (countdown, play, results, auto-join, harness)
// ---------------------------------------------------------------------------------------------
function finishMatch(sess) {
  const rec = sess.running;
  if (rec) {
    rec.completed = true;
    rec.endedAt = iso(Date.now());
    rec.connectedAtEnd = sess.members.filter((m) => m.connected).length;
    sess.matches.push(rec);
    M.history.unshift(mkHistoryEntry(sess, rec));
  }
  sess.running = null;
  sess.phase = 'results';
  M.activeTest = null;
}

let tickCount = 0;
function tick() {
  if (!M) return;
  const now = Date.now();
  tickCount += 1;
  const sess = M.session;
  if (sess) {
    if (sess.phase === 'countdown' && now >= sess.countdownUntil) {
      sess.phase = 'playing';
      sess.playingUntil = now + 12_000;
      M.stress = false;
    } else if (sess.phase === 'playing' && now >= sess.playingUntil) {
      finishMatch(sess);
    }
    if (
      M.autoJoin &&
      sess.phase === 'lobby' &&
      tickCount % 12 === 0 &&
      sess.members.length < sess.config.humans
    ) {
      sess.members.push(
        mkMember(sess.members.length, { telemetry: sess.members.length % 2 ? deskTel : phoneTel }),
      );
    }
    if (M.autoJoin && sess.phase === 'lobby' && tickCount % 8 === 0) {
      const m = sess.members.find((x) => !x.ready);
      if (m) m.ready = true;
    }
  }
  const hr = M.harness;
  if (hr.state === 'running') {
    hr.joined = Math.min(hr.clients, hr.joined + Math.ceil(hr.clients / 8));
    if (hr.joined >= hr.clients) hr.ready = Math.min(hr.clients, hr.ready + Math.ceil(hr.clients / 6));
    if (hr.ready >= hr.clients && now - hr.startedMs > 7000) {
      hr.state = 'done';
      hr.message = 'Finished: report filed as SIMULATED.';
      M.history.unshift({
        id: `sim-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15).replace('T', '-')}-${hr.preset}`,
        date: iso(now),
        preset: hr.preset,
        label: PRESETS.find((p) => p.id === hr.preset).label,
        evidence: 'simulated',
        verdict: 'WARNING',
        targetHumans: hr.clients,
        humansAtStart: hr.clients,
        peakHumans: hr.clients,
        botsAtStart: 32 - hr.clients,
        mode: 'deathmatch',
        arena: 'random',
        cpuP95: 58.2,
        tickHzMin: 58.4,
        rttP95: null,
        final: true,
      });
    }
  }
}

// ---------------------------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------------------------
function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(text);
}
function text(res, status, body, type) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 100_000) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve(null);
      }
    });
  });
}

async function handleApi(req, res, pathname) {
  if (M.scenario === 'unauth') return json(res, 401, { error: 'not signed in' });
  const isPost = req.method === 'POST';
  let body = {};
  if (isPost) {
    if (req.headers['x-wahala-panel'] !== '1')
      return json(res, 403, { error: 'missing x-wahala-panel header' });
    if (!String(req.headers['content-type'] || '').startsWith('application/json'))
      return json(res, 415, { error: 'JSON body required' });
    body = await readBody(req);
    if (body === null) return json(res, 400, { error: 'invalid JSON' });
  }
  const sess = M.session;
  const sv = () => ({ session: sessionView(M.session) });

  if (pathname === '/api/state' && !isPost) {
    if (M.failAfter && Date.now() > M.failAfter) {
      req.socket.destroy();
      return undefined;
    }
    return json(res, 200, stateView());
  }
  if (pathname === '/api/presets' && !isPost) {
    return json(res, 200, {
      presets: PRESETS,
      arenas: ARENAS,
      difficulties: DIFFICULTIES,
      durations: [180, 300],
    });
  }

  if (pathname === '/api/session' && isPost) {
    if (sess && sess.phase !== 'lobby')
      return json(res, 409, {
        error: `The test cannot be changed while it is ${sess.phase}. Return to the lobby first.`,
      });
    const r = mkConfig(body, sess ? sess.config : null);
    if (r.error) return json(res, 400, { error: r.error });
    if (sess) sess.config = r.config;
    else M.session = mkSession(r.config);
    return json(res, 200, sv());
  }
  if (pathname === '/api/session/start' && isPost) {
    if (!sess) return json(res, 409, { error: 'No test room is open.' });
    const decision = decide(sess, {
      allowFewer: body.allowFewer === true,
      allowUnready: body.allowUnready === true,
    });
    if (!decision.ok) return json(res, 409, { error: decision.message, decision, ...sv() });
    const c = counts(sess);
    sess.running = mkRecord(sess, sess.matches.length + 1, c.connected);
    sess.running.startOverride = {
      allowFewer: body.allowFewer === true,
      allowUnready: body.allowUnready === true,
    };
    sess.phase = 'countdown';
    sess.countdownUntil = Date.now() + 3000;
    M.activeTest = {
      id: `mock-${sess.config.preset}`,
      preset: sess.config.preset,
      matchN: sess.running.n,
      startedAt: iso(Date.now()),
    };
    return json(res, 200, { decision, ...sv() });
  }
  if (pathname === '/api/session/cancel' && isPost) {
    if (sess && sess.phase === 'countdown') {
      sess.phase = 'lobby';
      sess.running = null;
      M.activeTest = null;
    }
    return json(res, 200, sv());
  }
  if (pathname === '/api/session/lobby' && isPost) {
    if (!sess) return json(res, 409, { error: 'No test room is open.' });
    if (sess.phase !== 'results') return json(res, 409, { error: 'The test is not showing results.' });
    sess.phase = 'lobby';
    for (const m of sess.members) m.ready = false;
    return json(res, 200, sv());
  }
  if (pathname === '/api/session/kick' && isPost) {
    if (!sess) return json(res, 409, { error: 'No test room is open.' });
    sess.members = sess.members.filter((m) => m.id !== body.member);
    return json(res, 200, sv());
  }
  if (pathname === '/api/session/close' && isPost) {
    M.session = null;
    M.activeTest = null;
    return json(res, 200, sv());
  }

  if (pathname === '/api/testers' && !isPost) {
    return json(res, 200, {
      testers: M.testers,
      cloudflareListStale: M.cloudflareListStale,
      counts: { total: M.testers.length },
    });
  }
  if (pathname === '/api/testers/add' && isPost) {
    const parts = String(body.emails || '')
      .split(/[\s,;]+/)
      .filter(Boolean);
    const added = [];
    const already = [];
    const bad = [];
    for (const raw of parts) {
      const e = raw.toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) bad.push(raw);
      else if (M.testers.some((t) => t.email === e) || added.includes(e)) already.push(e);
      else added.push(e);
    }
    for (const e of added) {
      M.testers.push({
        id: `t${M.nextTester++}`,
        email: e,
        addedAt: iso(Date.now()),
        status: 'invited',
        lastSeen: null,
        inCloudflareList: !M.tunnelUp,
        hasInviteCode: true,
      });
    }
    const restartNeeded = added.length > 0 && M.tunnelUp;
    if (restartNeeded) M.cloudflareListStale = true;
    return json(res, 200, { added, already, bad, restartNeeded });
  }
  if (pathname === '/api/testers/remove' && isPost) {
    const n = M.testers.length;
    M.testers = M.testers.filter((t) => t.id !== body.id);
    if (M.testers.length === n) return json(res, 404, { error: 'unknown tester' });
    return json(res, 200, { ok: true });
  }
  const inv = pathname.match(/^\/api\/testers\/([^/]+)\/invitation$/);
  if (inv && !isPost) {
    const t = M.testers.find((x) => x.id === inv[1]);
    if (!t) return json(res, 404, { error: 'unknown tester' });
    if (!M.tunnelUp) return json(res, 404, { error: 'The tunnel is not running.' });
    const link = `https://quiet-river-lamp.trycloudflare.com/__enter?k=MOCK${t.id}tokenAbC123`;
    const inviteCode = `wb-MOCK-${t.id.toUpperCase()}`;
    return json(res, 200, {
      text: `Hi! You are invited to test WAHALA!.\n1. Open this private link: ${link}\n2. Cloudflare asks for your email; type ${t.email}.\n3. Invite code: ${inviteCode}`,
      link,
      inviteCode,
    });
  }

  if (pathname === '/api/tests' && !isPost) return json(res, 200, { tests: M.history });
  if (pathname === '/api/tests/history.csv' && !isPost) {
    return text(
      res,
      200,
      [CSV_COLS.join(','), ...M.history.map(csvRow)].join('\n') + '\n',
      'text/csv; charset=utf-8',
    );
  }
  const rep = pathname.match(/^\/api\/tests\/([^/]+)\/report\.(md|json|csv)$/);
  if (rep && !isPost) {
    const t = M.history.find((x) => x.id === decodeURIComponent(rep[1]));
    if (!t) return json(res, 404, { error: 'unknown test' });
    if (rep[2] === 'md') return text(res, 200, reportMd(t), 'text/markdown; charset=utf-8');
    if (rep[2] === 'json')
      return json(res, 200, { ...t, capacityResult: resultOf(t), feedback: MOCK_FEEDBACK });
    return text(res, 200, `${CSV_COLS.join(',')}\n${csvRow(t)}\n`, 'text/csv; charset=utf-8');
  }
  if (pathname === '/api/thresholds' && !isPost) {
    return json(res, 200, {
      cpu: { warn: 70, crit: 90 },
      stepP99Ms: { warn: 12, crit: 16 },
      tickHz: { warnBelow: 58 },
    });
  }

  if (pathname === '/api/infra/stop' && isPost) {
    const busy = sess && (sess.phase === 'countdown' || sess.phase === 'playing');
    const people = sess ? counts(sess).connected : 0;
    if ((busy || people > 0) && body.confirm !== true) {
      const warning = busy
        ? `A match is ${sess.phase === 'playing' ? 'being played' : 'about to start'} with ${people} human${people === 1 ? '' : 's'} connected. Stopping ends it for everybody and the address stops working.`
        : `${people} human${people === 1 ? ' is' : 's are'} still connected. Stopping sends them out and the address stops working.`;
      return json(res, 409, { error: warning, needsConfirm: true, warning });
    }
    M.running = false;
    M.tunnelUp = false;
    M.session = null;
    return json(res, 200, { ok: true });
  }
  if (pathname === '/api/harness/run' && isPost) {
    const p = PRESETS.find((x) => x.id === body.preset);
    if (!p) return json(res, 400, { error: 'unknown preset' });
    if (M.session) return json(res, 409, { error: 'Close the open test before running the simulated test.' });
    if (M.harness.state === 'running')
      return json(res, 409, { error: 'A simulated test is already running.' });
    M.harness = {
      state: 'running',
      preset: p.id,
      startedAt: iso(Date.now()),
      startedMs: Date.now(),
      message: 'Simulated clients are signing up and joining.',
      clients: p.humans,
      joined: 0,
      ready: 0,
    };
    return json(res, 200, { harness: M.harness });
  }
  if (pathname === '/api/harness/cancel' && isPost) {
    M.harness = { state: 'idle', message: 'Cancelled.' };
    return json(res, 200, { harness: M.harness });
  }
  return json(res, 404, { error: 'not found' });
}

function handler(req, res) {
  const u = new URL(req.url, 'http://127.0.0.1');
  const pathname = u.pathname;
  if (pathname === '/__mock/scenario') {
    newState(u.searchParams.get('name') || 'idle');
    return json(res, 200, { scenario: M.scenario });
  }
  if (pathname.startsWith('/api/')) {
    handleApi(req, res, pathname).catch(() => json(res, 500, { error: 'mock error' }));
    return;
  }
  const f = STATIC[pathname];
  if (!f || req.method !== 'GET') return text(res, 404, 'not found', 'text/plain');
  if (pathname === '/' || pathname === '/index.html') {
    const sc = u.searchParams.get('scenario');
    if (sc || !M) newState(sc || 'idle');
  }
  return text(res, 200, fs.readFileSync(path.join(HERE, f[0])), f[1]);
}

/** Start the mock. Resolves with { server, port, url, close }. */
export function startMock(port = 18099, scenario = 'idle') {
  newState(scenario);
  const server = http.createServer(handler);
  const timer = setInterval(tick, 250);
  const live = setInterval(() => M && pushLive(), 1000);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const p = server.address().port;
      resolve({
        server,
        port: p,
        url: `http://127.0.0.1:${p}`,
        close: () => {
          clearInterval(timer);
          clearInterval(live);
          return new Promise((r) => {
            server.closeAllConnections?.();
            server.close(() => r());
          });
        },
      });
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] || 18099);
  const m = await startMock(port);
  process.stdout.write(`Mock Control Centre on ${m.url}/?scenario=filling  (dev tool, invented data)\n`);
}
