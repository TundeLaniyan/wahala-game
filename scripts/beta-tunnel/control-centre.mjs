/**
 * The founder's CONTROL CENTRE (docs/ops/CONTROL_CENTRE.md): a small web page + API on THIS computer's loopback (127.0.0.1) only,
 * started by the launcher (`npm run beta:tunnel`). It talks to the match server's control plane (bearer token, published on 127.0.0.1 only)
 * and to docker; it never goes through the tunnel and the edge has no route to it.
 *
 * Guards on every request: Host is exactly the loopback address and port; a browser Origin (if sent) must be that same address; the cookie
 * `wahala_panel` (set once by opening the printed link, HttpOnly, SameSite=Strict) must equal this run's token (constant-time compare);
 * every POST needs the header `x-wahala-panel: 1` and a JSON body (so a page on another site cannot post to it).
 *
 * Emails, private links, invite codes and room codes appear only in responses to this authenticated loopback panel; they are never written
 * to a log or to a report (reports name players P1, P2 ...; tests/ops/control-centre.test.ts scans for leaks).
 */
import { execFile, spawn } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  chmodSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { summariseEdge } from './lib.mjs';
import {
  CSV_COLUMNS,
  buildReport,
  capacityByPreset,
  isTestId,
  prunableTests,
  retentionSettings,
  summariseFeedback,
  mergeThresholds,
  renderCsv,
  renderMarkdown,
  summaryRow,
  testId,
} from './report.mjs';
import { addEmails, invitationFor, listTesters, normalise, removeById } from './testers.mjs';

const COOKIE = 'wahala_panel';
const MAX_BODY = 32 * 1024;
const LIVE_POINTS = 180;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const round1 = (x) => Math.round(x * 10) / 10;

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Cookie header -> value of one cookie (or ''). */
export function cookieValue(header, name) {
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

/**
 * The request guard, pure so it is tested without a server. Returns null when the request may proceed, else `{ status, error }`.
 * `needCookie` is false only for the one-time `/?k=` entry (checked separately).
 */
export function guardRequest({ method, headers, token, port, needCookie = true }) {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!hosts.includes(String(headers.host ?? ''))) return { status: 421, error: 'wrong host' };
  const origin = headers.origin;
  if (origin !== undefined && !hosts.some((h) => origin === `http://${h}`))
    return { status: 403, error: 'wrong origin' };
  if (method !== 'GET' && method !== 'HEAD') {
    if (headers['x-wahala-panel'] !== '1') return { status: 403, error: 'missing panel header' };
    if (!/^application\/json/i.test(String(headers['content-type'] ?? '')))
      return { status: 415, error: 'JSON only' };
  }
  if (needCookie && !safeEqual(cookieValue(headers.cookie, COOKIE), token))
    return { status: 401, error: 'open the private link printed by the launcher' };
  return null;
}

function sendJson(res, status, body) {
  const raw = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(raw),
  });
  res.end(raw);
}

function sendText(res, status, type, text, extra = {}) {
  res.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(text),
    ...extra,
  });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolveBody) => {
    const chunks = [];
    let n = 0;
    let done = false;
    const end = (r) => {
      if (!done) {
        done = true;
        resolveBody(r);
      }
    };
    req.on('data', (c) => {
      n += c.length;
      if (n > MAX_BODY) {
        end({ ok: false, error: 'body too large' });
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (n === 0) return end({ ok: true, value: {} });
      try {
        end({ ok: true, value: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
      } catch {
        end({ ok: false, error: 'the body is not JSON' });
      }
    });
    req.on('error', () => end({ ok: false, error: 'bad request' }));
  });
}

function run(cmd, args, opts = {}) {
  return new Promise((done) => {
    execFile(
      cmd,
      args,
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 120_000, ...opts },
      (error, stdout, stderr) =>
        done({
          status: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
          stdout: stdout ?? '',
          stderr: stderr ?? '',
        }),
    );
  });
}

const readJsonFile = (f, fallback) => {
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return fallback;
  }
};

/** The harness's final line, reduced to what the report shows (no per-client rows, no nicknames). Simulated clients are never real humans. */
export function harnessSummary(ev) {
  const sum = (a) => (Array.isArray(a) ? a.reduce((n, f) => n + (Number(f.count) || 0), 0) : 0);
  return {
    kind: 'simulated-network-clients',
    realHumans: 0,
    ok: ev.ok === true,
    clients: ev.clients?.requested ?? null,
    joined: ev.clients?.joined ?? null,
    ready: ev.clients?.ready ?? null,
    resultsIdentical: ev.resultsIdentical === true,
    joinFailures: sum(ev.joinFailures),
    drops: ev.drops ?? null,
    rtt: ev.rtt ?? null,
    wallSeconds: ev.wallSeconds ?? null,
  };
}

/** `12.3%` -> 12.3 ; `210MiB / 1GiB` -> { memMb: 210, memLimitMb: 1024 } (docker stats text). */
export function parseDockerStats(text) {
  const rows = {};
  const unit = (s) => {
    const m = /^([\d.]+)\s*([KMGT]?i?B)$/i.exec(String(s).trim());
    if (!m) return null;
    const f = {
      B: 1 / 1048576,
      KB: 1 / 1024,
      KIB: 1 / 1024,
      MB: 1,
      MIB: 1,
      GB: 1024,
      GIB: 1024,
      TB: 1048576,
      TIB: 1048576,
    }[m[2].toUpperCase()];
    return f === undefined ? null : Number(m[1]) * f;
  };
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let j;
    try {
      j = JSON.parse(line);
    } catch {
      continue;
    }
    const m = /^(?:.+?)[-_](rumble|platform|db|edge|monitor|backup)[-_]\d+$/.exec(String(j.Name ?? ''));
    if (!m) continue;
    const [used, limit] = String(j.MemUsage ?? '').split('/');
    const cpu = Number.parseFloat(String(j.CPUPerc ?? '').replace('%', ''));
    const u = unit(used);
    const l = unit(limit ?? '');
    rows[m[1]] = {
      cpuPercent: Number.isFinite(cpu) ? round1(cpu) : null,
      memMb: u === null ? null : round1(u),
      memLimitMb: l === null ? null : round1(l),
    };
  }
  return rows;
}

/**
 * ctx = {
 *   port, token, stateDir, repoRoot, project,
 *   controlUrl, controlToken,                       // the match server's control plane (127.0.0.1)
 *   files: { testers, invites, run, thresholds },   // absolute paths
 *   infra(): { running, tunnelUrl, tunnelUp, startedAt, emailCheck: 'cloudflare'|'off', cloudflareN: number[]|null },
 *   build(): { commit, dirty, branch, frontendBuiltAt },
 *   composeBase: string[], composeEnv: object,      // `docker <composeBase> ...`
 *   writeGate(testers): void,                       // renders gate.conf with labels
 *   requestStop(): void,                            // the launcher shuts everything down (after the response is sent)
 *   mode?: 'tunnel' | 'hosted',                     // hosted: the stack lives on a server and this process is reached over SSH (docs/ops/HOSTED_BETA.md)
 *   invitation?(testers, id, info): {link, inviteCode, text} | null   // hosted: the join-link invitation instead of the tunnel's private link
 *   log(text)                                       // no emails, codes or links
 * }
 */
export async function startControlCentre(ctx) {
  const testsDir = join(ctx.stateDir, 'tests');
  mkdirSync(testsDir, { recursive: true, mode: 0o700 });
  const panelDir = resolve(ctx.repoRoot, 'scripts/beta-tunnel/panel');
  const defaultThresholds = readJsonFile(join(ctx.repoRoot, 'ops/beta/test-thresholds.json'), {});
  const log = ctx.log ?? (() => undefined);

  const cc = {
    points: [],
    last: null, // the last control-plane answer
    controlOk: false,
    controlError: null,
    session: null,
    docker: null,
    dockerAt: null,
    edge: null,
    restarts: null, // {name: 'count|startedAt'}
    active: null, // { id, preset, matchN, startedAt, baseline: {...} }
    memberTele: [],
    provisional: new Set(),
    history: [],
    filed: new Map(), // "session:match" -> { id, roomCode, sig }: late feedback is added to the filed report
    harness: { state: 'idle' },
    harnessProc: null,
    stopping: false,
    lastTicks: null,
    services: [],
  };

  // ------------------------------------------------------------------------------------------------------------- docker
  const composeAsync = (args, opts = {}) =>
    run('docker', [...ctx.composeBase, ...args], { env: { ...process.env, ...ctx.composeEnv }, ...opts });

  // ------------------------------------------------------------------------------------------------------- control plane
  async function control(method, path, body) {
    try {
      const r = await fetch(`${ctx.controlUrl}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${ctx.controlToken}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      });
      const text = await r.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        /* not json */
      }
      return { status: r.status, json };
    } catch (e) {
      return { status: 0, json: null, error: String(e?.message ?? e) };
    }
  }

  // ---------------------------------------------------------------------------------------------------------- sampling
  function pointFrom(j) {
    const s = j.session;
    const room = s?.room;
    const p = j.process ?? {};
    const t = Math.floor(Date.now() / 1000);
    const pt = {
      t,
      phase: s?.phase ?? 'none',
      connected: s?.counts?.connected ?? 0,
      cpu: isNum(p.cpuPercentOfOneCore) ? p.cpuPercentOfOneCore : null,
      rssMb: isNum(p.rssBytes) ? round1(p.rssBytes / 1048576) : null,
      uptimeSec: p.uptimeSec ?? null,
      ticksRun: room?.ticks?.run ?? null,
      ticksDropped: room?.ticks?.dropped ?? null,
      stepP50: room?.ticks?.stepMs?.p50 ?? null,
      stepP95: room?.ticks?.stepMs?.p95 ?? null,
      stepP99: room?.ticks?.stepMs?.p99 ?? null,
      stepMax: room?.ticks?.stepMs?.max ?? null,
      latenessP99: room?.ticks?.timerLatenessMs?.p99 ?? null,
      loopP99: p.eventLoopDelayMs?.p99 ?? null,
      loopMax: p.eventLoopDelayMs?.max ?? null,
      bytesOut: room?.net?.bytesSentTotal ?? null,
      msgsIn: room?.net?.messagesIn ?? null,
      inputsAccepted: room?.inputs?.accepted ?? null,
      inputsStale: room?.inputs?.stale ?? null,
      drops: room?.net?.drops ?? null,
      reconnects: room?.net?.reconnections ?? null,
      kicks: room?.net?.kicks ?? null,
      invalid: room?.net?.invalidMessages ?? null,
      tickHz: null,
      outKBps: null,
      inMsgsPerSec: null,
    };
    const prev = cc.lastTicks;
    if (prev && pt.t > prev.t) {
      const dt = pt.t - prev.t;
      if (isNum(pt.ticksRun) && isNum(prev.ticksRun) && pt.ticksRun >= prev.ticksRun)
        pt.tickHz = round1((pt.ticksRun - prev.ticksRun) / dt);
      if (isNum(pt.bytesOut) && isNum(prev.bytesOut) && pt.bytesOut >= prev.bytesOut)
        pt.outKBps = round1((pt.bytesOut - prev.bytesOut) / 1024 / dt);
      if (isNum(pt.msgsIn) && isNum(prev.msgsIn) && pt.msgsIn >= prev.msgsIn)
        pt.inMsgsPerSec = round1((pt.msgsIn - prev.msgsIn) / dt);
    }
    cc.lastTicks = pt;
    return pt;
  }

  const testDir = (id) => join(testsDir, id);
  const samplesFile = (id) => join(testDir(id), 'samples.ndjson');
  const dockerFile = (id) => join(testDir(id), 'docker.ndjson');

  function readNdjson(f) {
    if (!existsSync(f)) return [];
    const out = [];
    for (const l of readFileSync(f, 'utf8').split('\n')) {
      if (!l.trim()) continue;
      try {
        out.push(JSON.parse(l));
      } catch {
        /* a torn last line */
      }
    }
    return out;
  }

  async function poll() {
    if (cc.stopping) return;
    const r = await control('GET', '/control/v1/state');
    if (r.status !== 200 || !r.json) {
      cc.controlOk = false;
      cc.controlError = r.error ?? `the match server answered ${r.status}`;
      return;
    }
    cc.controlOk = true;
    cc.controlError = null;
    cc.last = r.json;
    cc.session = r.json.session;
    const pt = pointFrom(r.json);
    cc.points.push(pt);
    if (cc.points.length > LIVE_POINTS) cc.points.shift();
    trackTest(pt);
  }

  function trackTest(pt) {
    const s = cc.session;
    if (s?.running && !cc.active) {
      const m = s.running;
      const id = testId(m.startedAt, s.config.preset, m.n);
      mkdirSync(testDir(id), { recursive: true, mode: 0o700 });
      cc.active = {
        id,
        preset: s.config.preset,
        matchN: m.n,
        startedAt: m.startedAt,
        sessionId: s.id,
        roomCode: s.roomCode,
        edgeAtStart: cc.edge ? JSON.parse(JSON.stringify(cc.edge)) : null,
        restartsAtStart: cc.restarts ? { ...cc.restarts } : null,
      };
      log(`test ${id} started`);
    }
    if (cc.active) {
      appendFileSync(samplesFile(cc.active.id), `${JSON.stringify(pt)}\n`);
      if (s && (s.running || s.phase === 'results'))
        cc.memberTele = s.members.map((m) => ({ id: m.id, telemetry: m.telemetry }));
      const rec = s?.matches?.find((m) => m.n === cc.active.matchN);
      if (!s || s.id !== cc.active.sessionId) void finalise('the test room closed');
      else if (rec?.endedAt) {
        if (rec.returnedToLobby) void finalise('back in the lobby');
        else {
          // the provisional report, written again whenever feedback arrives
          const sig = `${cc.active.id}|${JSON.stringify(rec.feedback ?? [])}`;
          if (!cc.provisional.has(sig)) {
            cc.provisional.add(sig);
            void writeReport(cc.active, rec, false);
          }
        }
      }
    }
    amendFiled(s);
  }

  /** Feedback that reaches the server after the report was filed is added to it (the verdict is not touched). */
  function amendFiled(s) {
    for (const rec of s?.matches ?? []) {
      const filed = cc.filed.get(`${s.id}:${rec.n}`);
      const sig = JSON.stringify(rec.feedback ?? []);
      if (!filed || filed.sig === sig) continue;
      filed.sig = sig;
      const report = readJsonFile(join(testDir(filed.id), 'report.json'), null);
      if (!report) continue;
      report.feedback = summariseFeedback(rec.feedback, secretsNow(filed.roomCode));
      saveReport(filed.id, report);
    }
  }

  /** Every secret this process knows, so that none can reach a saved file through a player's comment. */
  function secretsNow(roomCode) {
    const d = loadTesterData();
    return [
      roomCode,
      ctx.token,
      ctx.controlToken,
      ...d.invites,
      ...Object.keys(d.testers),
      ...Object.values(d.testers).map((t) => t.token),
    ];
  }

  let finalising = false;
  async function finalise(why) {
    const a = cc.active;
    if (!a || finalising) return;
    finalising = true;
    try {
      const rec = cc.session?.matches?.find((m) => m.n === a.matchN) ?? cc.lastRecord?.(a);
      cc.active = null;
      if (rec) await writeReport(a, rec, true);
      log(`test ${a.id} filed (${why})`);
    } finally {
      finalising = false;
    }
  }

  // keep the last known record of the active match, so a closed room still gets a report
  const rememberRecord = () => {
    const a = cc.active;
    const rec = a && cc.session?.matches?.find((m) => m.n === a.matchN);
    if (rec)
      cc.lastRec = {
        id: a.id,
        rec: JSON.parse(JSON.stringify(rec)),
        config: JSON.parse(JSON.stringify(cc.session.config)),
      };
  };
  cc.lastRecord = (a) => (cc.lastRec?.id === a.id ? cc.lastRec.rec : null);

  const saveHistory = () =>
    writeFileSync(join(testsDir, 'history.csv'), renderCsv([...cc.history].reverse()), { mode: 0o600 });

  function saveReport(id, report) {
    const write = (name, text) => writeFileSync(join(testDir(id), name), text, { mode: 0o600 });
    const row = summaryRow(report);
    write('report.json', `${JSON.stringify(report, null, 2)}\n`);
    write('report.md', renderMarkdown(report));
    write('report.csv', renderCsv([row]));
    cc.history = [row, ...cc.history.filter((h) => h.id !== row.id)].sort((x, y) =>
      String(y.date).localeCompare(String(x.date)),
    );
    saveHistory();
  }

  /** The build the report names: what the launcher knows, plus the match server's version. */
  function buildInfo() {
    const b = ctx.build();
    const server = readJsonFile(join(ctx.repoRoot, 'server/package.json'), null);
    return { ...b, version: b.version ?? cc.last?.build?.version ?? server?.version ?? null };
  }

  /** Retention (docs/ops/CONTROL_CENTRE.md): only folders named like this program's own test reports are ever removed. */
  function prune() {
    try {
      const settings = retentionSettings(readJsonFile(join(ctx.stateDir, 'retention.json'), null));
      const dirs = readdirSync(testsDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name);
      const old = prunableTests(dirs, Date.now(), settings).filter((id) => id !== cc.active?.id);
      if (!old.length) return;
      for (const id of old) rmSync(join(testsDir, id), { recursive: true, force: true });
      cc.history = cc.history.filter((h) => !old.includes(h.id));
      saveHistory();
      log(`retention: removed ${old.length} report(s) older than ${settings.days} days`);
    } catch (e) {
      log(`retention failed: ${String(e?.message ?? e)}`);
    }
  }

  function thresholds() {
    return mergeThresholds(defaultThresholds, readJsonFile(ctx.files.thresholds, null));
  }

  async function writeReport(a, rec, final) {
    try {
      const config = cc.session?.id === a.sessionId ? cc.session.config : cc.lastRec?.config;
      if (!config) return;
      const match = { ...rec };
      if (!match.endedAt) match.endedAt = new Date().toISOString();
      const edgeNow = cc.edge;
      const edge =
        edgeNow && a.edgeAtStart
          ? {
              serverErrors: Math.max(0, edgeNow.serverErrors - a.edgeAtStart.serverErrors),
              refused: Math.max(
                0,
                edgeNow.refused.gate403 +
                  edgeNow.refused.limited429 -
                  a.edgeAtStart.refused.gate403 -
                  a.edgeAtStart.refused.limited429,
              ),
            }
          : null;
      let containerRestarts = 0;
      if (cc.restarts && a.restartsAtStart)
        for (const [k, v] of Object.entries(cc.restarts))
          if (k in a.restartsAtStart && a.restartsAtStart[k] !== v) containerRestarts++;
      const harness = match.evidence === 'simulated' ? (cc.harness.summary ?? null) : null;
      const input = {
        id: a.id,
        session: config,
        match,
        samples: readNdjson(samplesFile(a.id)),
        members: cc.memberTele,
        docker: readNdjson(dockerFile(a.id)),
        edge,
        containerRestarts,
        build: buildInfo(),
        secrets: secretsNow(a.roomCode),
        final,
        generatedAt: new Date().toISOString(),
        history: cc.history,
        harness,
        hosting: ctx.mode === 'hosted' ? 'hosted' : 'tunnel',
      };
      saveReport(a.id, buildReport(input, thresholds()));
      if (final)
        cc.filed.set(`${a.sessionId}:${a.matchN}`, {
          id: a.id,
          roomCode: a.roomCode,
          sig: JSON.stringify(rec.feedback ?? []),
        });
    } catch (e) {
      log(`could not write the report: ${String(e?.message ?? e)}`);
    }
  }

  function loadHistory() {
    const rows = [];
    for (const name of existsSync(testsDir) ? readdirSync(testsDir) : []) {
      if (!isTestId(name)) continue;
      const r = readJsonFile(join(testsDir, name, 'report.json'), null);
      if (r?.schema) rows.push(summaryRow(r));
    }
    cc.history = rows.sort((x, y) => String(y.date).localeCompare(String(x.date)));
  }
  loadHistory();
  prune();

  // docker numbers every 5 s; the edge log and restart counters every 10 s
  async function sampleDocker() {
    if (cc.stopping) return;
    const r = await run('docker', ['stats', '--no-stream', '--format', '{{json .}}']);
    if (r.status !== 0) return;
    const rows = parseDockerStats(r.stdout);
    if (Object.keys(rows).length) {
      cc.docker = { at: new Date().toISOString(), ...rows };
      if (cc.active)
        appendFileSync(
          dockerFile(cc.active.id),
          `${JSON.stringify({ t: Math.floor(Date.now() / 1000), ...rows })}\n`,
        );
    }
  }
  async function sampleEdge() {
    if (cc.stopping) return;
    const info = ctx.infra();
    if (!info.running) return;
    const logs = await composeAsync([
      'logs',
      '--no-color',
      '--no-log-prefix',
      '--since',
      info.startedAt,
      'edge',
    ]);
    if (logs.status === 0) cc.edge = summariseEdge(logs.stdout.split('\n'));
    const ps = await composeAsync(['ps', '--all', '--format', 'json']);
    if (ps.status === 0) {
      const rows = [];
      for (const line of ps.stdout.split('\n')) {
        try {
          const j = JSON.parse(line);
          if (j.Service && j.Service !== 'migrate')
            rows.push({ name: j.Service, state: j.State, health: j.Health || '' });
        } catch {
          /* not a json line */
        }
      }
      cc.services = rows;
    }
    const ids = await composeAsync(['ps', '-q']);
    if (ids.status === 0) {
      const list = ids.stdout.split('\n').filter(Boolean);
      if (list.length) {
        const ins = await run('docker', [
          'inspect',
          '-f',
          '{{.Name}}|{{.RestartCount}}|{{.State.StartedAt}}',
          ...list,
        ]);
        if (ins.status === 0) {
          const o = {};
          for (const l of ins.stdout.split('\n')) {
            const [n, c, st] = l.split('|');
            if (n && !/migrate/.test(n)) o[n.replace(/^\//, '')] = `${c}|${st}`;
          }
          cc.restarts = o;
        }
      }
    }
  }

  const timers = [];
  const every = (ms, fn) => {
    let busy = false;
    const t = setInterval(() => {
      if (busy) return;
      busy = true;
      Promise.resolve(fn())
        .catch((e) => log(`sampler: ${String(e?.message ?? e)}`))
        .finally(() => {
          busy = false;
        });
    }, ms);
    t.unref?.();
    timers.push(t);
  };
  every(1000, async () => {
    await poll();
    rememberRecord();
  });
  every(24 * 3600_000, prune);
  every(5000, sampleDocker);
  every(10_000, sampleEdge);
  void sampleDocker();
  void sampleEdge();

  // -------------------------------------------------------------------------------------------------------------- testers
  function loadTesterData() {
    const testers = readJsonFile(ctx.files.testers, {});
    const invites = existsSync(ctx.files.invites)
      ? readFileSync(ctx.files.invites, 'utf8')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    return { testers, invites };
  }
  function saveTesterData(testers, invites) {
    writeFileSync(ctx.files.testers, `${JSON.stringify(testers, null, 2)}\n`, { mode: 0o600 });
    chmodSync(ctx.files.testers, 0o600);
    // 0644 like every other secret file (the folder itself is 0700): the accounts service runs as another user and must read this file
    // (a 0600 file made the recreated service crash-loop in the real-stack run)
    writeFileSync(ctx.files.invites, `${invites.join('\n')}\n`, { mode: 0o644 });
    chmodSync(ctx.files.invites, 0o644);
  }
  // numbers and per-tester codes for testers added from the command line
  {
    const d = loadTesterData();
    const n = normalise(d.testers, d.invites);
    if (n.changed) saveTesterData(n.testers, n.invites);
  }

  async function applyTesterChange({ inviteChanged }) {
    const d = loadTesterData();
    ctx.writeGate(d.testers);
    const info = ctx.infra();
    const steps = [];
    if (info.running) {
      const rl = await composeAsync(['exec', '-T', 'edge', 'nginx', '-s', 'reload']);
      steps.push({ step: 'entrance reloaded', ok: rl.status === 0 });
      if (inviteChanged) {
        const up = await composeAsync(['up', '-d', '--force-recreate', '--wait', 'platform'], {
          timeout: 180_000,
        });
        steps.push({ step: 'accounts service refreshed', ok: up.status === 0 });
      }
    }
    return steps;
  }

  function testersView() {
    const d = loadTesterData();
    const info = ctx.infra();
    return listTesters(
      d.testers,
      cc.edge?.byTester ?? {},
      info.emailCheck === 'off' ? null : (info.cloudflareN ?? []),
    );
  }

  // ---------------------------------------------------------------------------------------------------------------- state
  function warnings() {
    const w = [];
    const info = ctx.infra();
    if (!cc.controlOk)
      w.push(
        `The match server's control channel is not answering (${cc.controlError ?? 'not started yet'}). Wait a few seconds; if it persists, stop and start the test.`,
      );
    if (testersView().cloudflareListStale)
      w.push(
        'Some testers were added after the tunnel opened. Cloudflare checks its own fixed list: they cannot get in until you stop and start the tunnel (a new address). Add everybody before you start.',
      );
    const s = cc.session;
    if (s && !s.announced)
      w.push('The player platform has not accepted the open test: invited players cannot get a ticket yet.');
    if (s && s.phase === 'lobby' && s.counts.connected < s.counts.target)
      w.push(`Waiting for people: ${s.counts.connected} of ${s.counts.target} are connected.`);
    if (s?.config.evidence === 'simulated')
      w.push('This is a SIMULATED test: headless clients, not people. It is never real-human acceptance.');
    if (!info.tunnelUp && info.running) w.push('The tunnel is not up.');
    return w;
  }

  function buildState() {
    const info = ctx.infra();
    const s = cc.session;
    const services = cc.restarts ? Object.keys(cc.restarts).map((n) => n) : [];
    void services;
    return {
      now: new Date().toISOString(),
      infra: {
        running: info.running,
        mode: ctx.mode === 'hosted' ? 'hosted' : 'tunnel',
        tunnelUrl: info.tunnelUrl ?? null,
        tunnelUp: info.tunnelUp,
        startedAt: info.startedAt ?? null,
        build: ctx.build(),
        emailCheck: info.emailCheck,
        services: cc.services,
        backend: {
          matchServer: cc.controlOk ? 'ok' : 'down',
          platform: cc.services.find((x) => x.name === 'platform')?.health === 'healthy' ? 'ok' : 'down',
          database: cc.services.find((x) => x.name === 'db')?.health === 'healthy' ? 'ok' : 'down',
        },
        docker: cc.docker,
        cloudflareListStale: testersView().cloudflareListStale,
      },
      session: s,
      live: { points: cc.points, current: cc.points[cc.points.length - 1] ?? null },
      activeTest: cc.active
        ? {
            id: cc.active.id,
            preset: cc.active.preset,
            matchN: cc.active.matchN,
            startedAt: cc.active.startedAt,
          }
        : null,
      history: cc.history.slice(0, 20),
      capacity: capacityByPreset(cc.history),
      harness: cc.harness,
      warnings: warnings(),
    };
  }

  // ---------------------------------------------------------------------------------------------------------------- harness
  async function ensureDriverImage() {
    const have = await run('docker', ['image', 'inspect', 'wahala-validate-driver:local']);
    if (have.status === 0) return true;
    cc.harness = {
      ...cc.harness,
      message: 'Building the load driver image (first time only, a few minutes)...',
    };
    const b = await run(
      'docker',
      [
        'build',
        '-f',
        join(ctx.repoRoot, 'ops/beta/Dockerfile.validate'),
        '-t',
        'wahala-validate-driver:local',
        ctx.repoRoot,
      ],
      { timeout: 900_000 },
    );
    return b.status === 0;
  }

  async function startHarness(body) {
    if (cc.harness.state === 'running')
      return { status: 409, body: { error: 'a simulated run is already in progress' } };
    const s = cc.session;
    if (s && s.config.evidence !== 'simulated' && (s.counts.connected > 0 || s.phase !== 'lobby'))
      return {
        status: 409,
        body: { error: 'a real test session with people in it is open: close it before a simulated run' },
      };
    const cfg = { ...body, evidence: 'simulated' };
    const opened = await control('POST', '/control/v1/session', cfg);
    if (opened.status >= 300)
      return {
        status: opened.status === 0 ? 502 : opened.status,
        body: { error: opened.json?.error ?? 'could not open the test room' },
      };
    const session = opened.json.session;
    const clients = session.config.humans;
    const invite = existsSync(join(ctx.stateDir, 'secrets/harness_invite'))
      ? readFileSync(join(ctx.stateDir, 'secrets/harness_invite'), 'utf8').trim()
      : '';
    if (!invite)
      return {
        status: 500,
        body: { error: 'the simulated clients have no invite code (restart the test once to create it)' },
      };
    cc.harness = {
      state: 'running',
      preset: session.config.preset,
      startedAt: new Date().toISOString(),
      message: 'Preparing...',
      clients,
      joined: 0,
      ready: 0,
      summary: null,
    };
    void (async () => {
      try {
        if (!(await ensureDriverImage())) throw new Error('the load driver image could not be built');
        const args = [
          'run',
          '--rm',
          '--name',
          `${ctx.project}-harness`,
          '--network',
          `${ctx.project}_app`,
          '--user',
          `${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`,
          '-v',
          `${join(ctx.repoRoot, 'ops')}:/repo/ops:ro`,
          'wahala-validate-driver:local',
          'node',
          '/repo/ops/beta/testsession-harness.mjs',
          '--platform',
          'http://platform:4567',
          '--rumble',
          'http://rumble:2567',
          '--invite',
          invite,
          '--clients',
          String(clients),
          '--linger-sec',
          '8',
        ];
        const drop = Number(cfg.dropSeconds ?? 0);
        if (drop > 0 && clients >= 2)
          args.push('--drop-count', '1', '--drop-at-sec', '30', '--drop-for-sec', String(Math.min(60, drop)));
        const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
        cc.harnessProc = child;
        cc.harness.message = 'Simulated clients are joining...';
        let buf = '';
        let started = false;
        let backToLobby = false;
        const onLine = async (line) => {
          const m = /^HARNESS (\{.*\})$/.exec(line.trim());
          if (!m) return;
          let ev;
          try {
            ev = JSON.parse(m[1]);
          } catch {
            return;
          }
          if (ev.ev === 'joined') cc.harness.joined++;
          if (ev.ev === 'ready') cc.harness.ready++;
          if (ev.ev === 'summary') cc.harness.summary = harnessSummary(ev);
          if (ev.ev === 'results' && !backToLobby) {
            // results are in: send everybody back to the lobby while the simulated clients are still connected, so the report is filed with the room intact
            backToLobby = true;
            cc.harness.message = 'The match finished.';
            setTimeout(() => void control('POST', '/control/v1/session/lobby', {}), 1500);
          }
          if (cc.harness.ready >= cc.harness.clients && !started) {
            started = true;
            cc.harness.message = 'All simulated clients are ready: starting the match.';
            const st = await control('POST', '/control/v1/session/start', {});
            if (st.status >= 300)
              cc.harness.message = `The match could not start: ${st.json?.decision?.message ?? st.json?.error ?? 'refused'}`;
          }
        };
        child.stdout.on('data', (d) => {
          buf += d.toString();
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i);
            buf = buf.slice(i + 1);
            void onLine(line);
          }
        });
        child.stderr.on('data', () => undefined);
        await new Promise((done) => child.on('close', done));
        cc.harnessProc = null;
        // everybody back to the lobby so the report can be filed with the room intact, then the simulated room is closed
        if (cc.harness.state === 'running') {
          if (cc.active) await control('POST', '/control/v1/session/lobby', {});
          for (let i = 0; i < 20 && cc.active; i++) await new Promise((r) => setTimeout(r, 500));
          if (cc.active) await finalise('the simulated run ended');
          await control('POST', '/control/v1/session/close', {});
          cc.harness = {
            ...cc.harness,
            state: cc.harness.summary ? 'done' : 'failed',
            message: cc.harness.summary
              ? 'Finished. The report is in the history (marked SIMULATED).'
              : 'The simulated clients ended without a summary.',
          };
        }
      } catch (e) {
        cc.harness = { ...cc.harness, state: 'failed', message: String(e?.message ?? e) };
      }
    })();
    return { status: 202, body: { harness: cc.harness } };
  }

  // ------------------------------------------------------------------------------------------------------------------ routes
  async function sessionRoute(path, body) {
    const map = {
      '/api/session': '/control/v1/session',
      '/api/session/start': '/control/v1/session/start',
      '/api/session/cancel': '/control/v1/session/cancel',
      '/api/session/lobby': '/control/v1/session/lobby',
      '/api/session/kick': '/control/v1/session/kick',
      '/api/session/close': '/control/v1/session/close',
    };
    if (path === '/api/session' && cc.harness.state === 'running')
      return { status: 409, body: { error: 'a simulated run is in progress' } };
    if (path === '/api/session')
      body = { ...body, evidence: body.evidence === 'simulated' ? 'simulated' : 'real' };
    if (path === '/api/session/close') {
      await poll(); // the newest record (feedback included) before it is filed
      await finalise('the founder closed the test');
    }
    const r = await control('POST', map[path], body);
    if (r.status === 0) return { status: 502, body: { error: 'the match server is not reachable' } };
    await poll();
    return { status: r.status, body: r.json ?? { error: 'no answer' } };
  }

  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://panel.local');
    const path = url.pathname;
    // the one-time entry: /?k=<token> sets the cookie and goes to /
    if (path === '/' && url.searchParams.has('k')) {
      const bad = guardRequest({
        method: req.method,
        headers: req.headers,
        token: ctx.token,
        port: ctx.port,
        needCookie: false,
      });
      if (bad) return sendText(res, bad.status, 'text/plain; charset=utf-8', bad.error);
      if (!safeEqual(url.searchParams.get('k'), ctx.token))
        return sendText(
          res,
          401,
          'text/plain; charset=utf-8',
          'This link is not valid. Use the one the launcher printed.',
        );
      res.writeHead(302, {
        location: '/',
        'set-cookie': `${COOKIE}=${ctx.token}; Path=/; HttpOnly; SameSite=Strict`,
        'cache-control': 'no-store',
      });
      return res.end();
    }
    const bad = guardRequest({ method: req.method, headers: req.headers, token: ctx.token, port: ctx.port });
    if (bad) {
      if (path.startsWith('/api/')) return sendJson(res, bad.status, { error: bad.error });
      return sendText(res, bad.status, 'text/plain; charset=utf-8', `${bad.error}\n`);
    }

    // ---- read-only API
    if (req.method === 'GET') {
      if (path === '/api/state') return sendJson(res, 200, buildState());
      if (path === '/api/presets') {
        const r = await control('GET', '/control/v1/presets');
        return r.json
          ? sendJson(res, 200, r.json)
          : sendJson(res, 502, { error: 'the match server is not reachable' });
      }
      if (path === '/api/testers') return sendJson(res, 200, testersView());
      let m = /^\/api\/testers\/(t\d{1,3})\/invitation$/.exec(path);
      if (m) {
        const info = ctx.infra();
        const inv = ctx.invitation
          ? ctx.invitation(loadTesterData().testers, m[1], info)
          : invitationFor(loadTesterData().testers, m[1], info.tunnelUrl, info.emailCheck !== 'off');
        return inv
          ? sendJson(res, 200, inv)
          : sendJson(res, 404, { error: 'the tunnel is not running, or no such tester' });
      }
      if (path === '/api/tests') return sendJson(res, 200, { tests: cc.history });
      if (path === '/api/tests/history.csv') {
        const f = join(testsDir, 'history.csv');
        return sendText(
          res,
          200,
          'text/csv; charset=utf-8',
          existsSync(f) ? readFileSync(f, 'utf8') : `${CSV_COLUMNS.join(',')}\n`,
          { 'content-disposition': 'attachment; filename="wahala-test-history.csv"' },
        );
      }
      m = /^\/api\/tests\/([0-9a-z-]+)\/report\.(md|json|csv)$/.exec(path);
      if (m && isTestId(m[1])) {
        const f = join(testDir(m[1]), `report.${m[2]}`);
        if (!existsSync(f)) return sendJson(res, 404, { error: 'no such report' });
        const type = {
          md: 'text/markdown; charset=utf-8',
          json: 'application/json; charset=utf-8',
          csv: 'text/csv; charset=utf-8',
        }[m[2]];
        return sendText(res, 200, type, readFileSync(f, 'utf8'), {
          'content-disposition': `attachment; filename="wahala-${m[1]}.${m[2]}"`,
        });
      }
      if (path === '/api/thresholds')
        return sendJson(res, 200, {
          thresholds: thresholds(),
          overrideFile: 'ops/beta/tunnel-state/thresholds.json',
        });
      if (path.startsWith('/api/')) return sendJson(res, 404, { error: 'not found' });
      // ---- the panel's own files (a fixed folder, no traversal)
      const rel = path === '/' ? 'index.html' : path.slice(1);
      // only the panel's three files are served (the dev mock server and check script beside them never are)
      if (!['index.html', 'panel.js', 'panel.css'].includes(rel))
        return sendJson(res, 404, { error: 'not found' });
      const file = normalize(join(panelDir, rel));
      if ((file === panelDir || file.startsWith(panelDir + sep)) && TYPES[extname(file)] && existsSync(file))
        return sendText(res, 200, TYPES[extname(file)], readFileSync(file, 'utf8'), {
          'content-security-policy':
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
        });
      if (path === '/')
        return sendText(
          res,
          200,
          'text/html; charset=utf-8',
          '<!doctype html><title>Control Centre</title><p>The panel files are missing (scripts/beta-tunnel/panel). The API at /api/state still works.</p>',
        );
      return sendJson(res, 404, { error: 'not found' });
    }

    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method not allowed' });
    const body = await readBody(req);
    if (!body.ok) return sendJson(res, 400, { error: body.error });
    const b = body.value && typeof body.value === 'object' && !Array.isArray(body.value) ? body.value : {};

    if (path.startsWith('/api/session')) {
      if (!cc.controlOk) await poll(); // the first sample may not have run yet: ask once, now, before refusing
      if (!cc.controlOk)
        return sendJson(res, 503, { error: 'the match server control channel is not ready' });
      const r = await sessionRoute(path, b);
      return sendJson(res, r.status, r.body);
    }
    if (path === '/api/testers/add') {
      const d = loadTesterData();
      const r = addEmails(d.testers, d.invites, String(b.emails ?? ''));
      if (r.added.length === 0 && r.bad.length === 0 && r.already.length === 0)
        return sendJson(res, 400, { error: 'type at least one email address' });
      saveTesterData(r.testers, r.invites);
      const steps = r.added.length ? await applyTesterChange({ inviteChanged: true }) : [];
      const info = ctx.infra();
      return sendJson(res, 200, {
        added: r.added,
        already: r.already,
        bad: r.bad,
        restartNeeded: info.running && info.emailCheck !== 'off' && r.added.length > 0,
        steps,
      });
    }
    if (path === '/api/testers/remove') {
      const d = loadTesterData();
      const r = removeById(d.testers, d.invites, String(b.id ?? ''));
      if (!r) return sendJson(res, 404, { error: 'no such tester' });
      saveTesterData(r.testers, r.invites);
      const steps = await applyTesterChange({ inviteChanged: r.inviteChanged });
      return sendJson(res, 200, { removed: true, steps });
    }
    if (path === '/api/infra/stop') {
      const s = cc.session;
      const active = s && (['countdown', 'playing'].includes(s.phase) || s.counts.connected > 0);
      if (active && b.confirm !== true) {
        const warning =
          s.phase === 'playing' || s.phase === 'countdown'
            ? 'A match is in progress. Stopping now ends it for everybody and files the test as incomplete.'
            : `${s.counts.connected} player(s) are connected to the lobby. Stopping now disconnects them.`;
        return sendJson(res, 409, { error: warning, needsConfirm: true, warning });
      }
      cc.stopping = true;
      await finalise('the founder stopped the test');
      sendJson(res, 200, { stopping: true });
      setTimeout(() => ctx.requestStop(), 300);
      return undefined;
    }
    if (path === '/api/harness/run') {
      if (!cc.controlOk) await poll(); // the first sample may not have run yet: ask once, now, before refusing
      if (!cc.controlOk)
        return sendJson(res, 503, { error: 'the match server control channel is not ready' });
      const r = await startHarness(b);
      return sendJson(res, r.status, r.body);
    }
    if (path === '/api/harness/cancel') {
      if (cc.harnessProc) {
        cc.harness = { ...cc.harness, state: 'failed', message: 'Cancelled by you.' };
        try {
          cc.harnessProc.kill('SIGTERM');
        } catch {
          /* gone */
        }
        await run('docker', ['rm', '-f', `${ctx.project}-harness`]);
        await control('POST', '/control/v1/session/close', {});
      }
      return sendJson(res, 200, { harness: cc.harness });
    }
    return sendJson(res, 404, { error: 'not found' });
  }

  const server = createServer((req, res) => {
    void handle(req, res).catch((e) => {
      log(`panel request failed: ${String(e?.message ?? e)}`);
      if (!res.headersSent) sendJson(res, 500, { error: 'internal error' });
    });
  });
  server.requestTimeout = 150_000;
  server.headersTimeout = 10_000;
  await new Promise((ok, no) => {
    server.once('error', no);
    server.listen(ctx.port, '127.0.0.1', ok);
  });
  log(`control centre listening on 127.0.0.1:${ctx.port}`);

  return {
    server,
    port: ctx.port,
    /** Files what is open, stops sampling and closes the panel. Safe to call twice. */
    async stop() {
      cc.stopping = true;
      for (const t of timers) clearInterval(t);
      try {
        if (cc.harnessProc) cc.harnessProc.kill('SIGTERM');
        await finalise('shutdown');
      } catch {
        /* best effort */
      }
      await new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      });
    },
    state: buildState,
  };
}
