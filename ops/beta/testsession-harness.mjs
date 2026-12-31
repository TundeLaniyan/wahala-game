#!/usr/bin/env node
// Headless load harness for the founder-controlled TEST SESSION (docs/ops/CONTROL_CENTRE.md, "Headless harness contract").
//
// N SIMULATED network clients (Node, the match server's own SDK): they are not phones and not people. Each one makes its own guest
// player through the platform (invite code, the real signup, the real access token), asks for the open test's ticket
// (POST /v1/test-session/ticket), joins that room with the ticket, presses Ready, plays random-walk inputs (10/s) until the results
// arrive, measures its round-trip time (1 ping/s), sends one opt-in telemetry report every ~10 s and reports. Output: one line per
// event, `HARNESS {json}`; the last line is the summary. Nothing secret is ever printed (no invite code, token, ticket or room code).
//
// Run it in the driver container on the stack's private network (see docs/ops/CONTROL_CENTRE.md):
//   docker run --rm --network wahala-tunnel_app --user "$(id -u):$(id -g)" -v "$PWD/ops:/repo/ops:ro" wahala-validate-driver:local \
//     node /repo/ops/beta/testsession-harness.mjs --platform http://platform:4567 --rumble http://rumble:2567 \
//     --invite "$INVITE" --clients 8 --drop-count 2 --drop-at-sec 20 --drop-for-sec 4 --max-wait-sec 600
//
//   --platform URL        the player platform (private network address)         --rumble URL   the match server
//   --invite CODE         an invite code of the beta (required unless --no-platform)
//   --clients N           simulated clients (1..32)                              --prefix Sim   nickname prefix
//   --drop-count K        the first K clients connect through a local TCP relay that cuts their sockets
//   --drop-at-sec S       ... S seconds after their seat is announced (the match start)
//   --drop-for-sec D      ... and refuses new connections for D seconds (the SDK retries by itself, as the game does)
//   --max-wait-sec W      how long to wait for the founder to open the room (ticket 404s, "room not open" answers)
//   --play-after-start    true (default) = send inputs during the match; false = connected and silent
//   --stagger-ms M        minimum spacing between two clients' ticket + join calls (default 40)
//   --start-wait-sec / --results-wait-sec / --linger-sec / --signup-wait-sec   patience knobs (defaults 1800 / 600 / 3 / 600)
//   --no-platform --room CODE   ONLY for the server's own integration test: no signup and no ticket, join the given room as a guest.
//                               (The ticket path is exercised by the wired test and by the real stack, never by this mode.)
import { createHash, randomBytes, randomInt } from 'node:crypto';
import net from 'node:net';
import { Client, parseArgs, sleep } from '../scripts/lib.mjs';

const o = parseArgs(process.argv.slice(2), {
  platform: 'http://platform:4567',
  rumble: 'http://rumble:2567',
  invite: '',
  room: '',
  clients: 4,
  prefix: 'Sim',
  'drop-count': 0,
  'drop-at-sec': 20,
  'drop-for-sec': 0,
  'max-wait-sec': 120,
  'play-after-start': 'true',
  'no-platform': false,
  'stagger-ms': 40,
  'start-wait-sec': 1800,
  'results-wait-sec': 600,
  'linger-sec': 3,
  'signup-wait-sec': 600,
});

const N = o.clients;
const K = o['drop-count'];
const NO_PLATFORM = o['no-platform'] === true;
const PLAY = String(o['play-after-start']).toLowerCase() !== 'false';
const usage = (m) => {
  console.error(`testsession-harness: ${m}`);
  process.exit(2);
};
if (!Number.isInteger(N) || N < 1 || N > 32) usage('--clients must be a whole number from 1 to 32');
if (!Number.isInteger(K) || K < 0 || K > N) usage('--drop-count must be a whole number from 0 to --clients');
if (!/^[\p{L}\p{N}]{1,8}$/u.test(o.prefix)) usage('--prefix must be 1-8 letters or digits');
for (const k of [
  'drop-at-sec',
  'drop-for-sec',
  'max-wait-sec',
  'stagger-ms',
  'start-wait-sec',
  'results-wait-sec',
  'linger-sec',
  'signup-wait-sec',
])
  if (!Number.isFinite(o[k]) || o[k] < 0) usage(`--${k} must be a number, 0 or more`);
if (NO_PLATFORM ? !/^[A-Za-z0-9]{6}$/.test(o.room) : !o.invite)
  usage(NO_PLATFORM ? '--no-platform needs --room CODE' : '--invite CODE is required');

// ------------------------------------------------------------------------------------------------------------------ plumbing

const T0 = Date.now();
const secs = () => (Date.now() - T0) / 1000;
const SECRETS = [o.invite, o.room].filter((s) => s && s.length >= 6);
/** Replaces anything secret (the invite code, the room code, tokens, tickets) in a text before it can be printed or kept. */
const redact = (s) => {
  let t = String(s);
  for (const x of SECRETS) t = t.split(x).join('<redacted>');
  return t;
};
// The SDK narrates reconnections with console.log / warn / error, and those lines carry the room code and session ids: the harness prints
// only its own `HARNESS` lines (through the real console.log, saved here) and counts what it swallowed.
const realLog = console.log.bind(console);
let swallowedLogLines = 0;
for (const k of ['log', 'info', 'debug', 'warn', 'error', 'trace'])
  console[k] = () => void swallowedLogLines++;
const emit = (ev, data = {}) =>
  realLog(`HARNESS ${redact(JSON.stringify({ ev, t: Math.round(secs() * 10) / 10, ...data }))}`);
const learn = (secret) => {
  if (typeof secret === 'string' && secret.length >= 6 && !SECRETS.includes(secret)) SECRETS.push(secret);
};
const round1 = (x) => Math.round(x * 10) / 10;
const quantile = (arr, p) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return round1(s[Math.min(s.length - 1, Math.floor(s.length * p))]);
};
/** Mean absolute difference of neighbouring samples (the definition the protocol's telemetry uses). */
const jitterOf = (arr) =>
  arr.length < 2 ? 0 : arr.slice(1).reduce((a, v, i) => a + Math.abs(v - arr[i]), 0) / (arr.length - 1);
const stable = (v) => {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
      .join(',')}}`;
  return JSON.stringify(v) ?? 'null';
};
const sha = (v) => createHash('sha256').update(stable(v)).digest('hex');
const waitFor = async (cond, ms) => {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end && !aborted) await sleep(100);
  return cond();
};
const jitter = (ms) => ms * (0.75 + Math.random() * 0.5);

let aborted = false;
const errors = [];
const noteError = (who, text) => {
  const line = redact(`${who}: ${text}`).slice(0, 200);
  if (errors.length < 50 && !errors.includes(line)) errors.push(line);
  emit('error', { client: who, message: redact(text).slice(0, 200) });
};

// ------------------------------------------------------------------------------------------------------------------ platform

let ticketsRefused = 0;
let ticketAttempts = 0;
let ticketNotYet = 0;
let signupRetries = 0;
const joinFailures = new Map(); // reason -> {count, example}
const noteJoinFailure = (reason, text) => {
  const f = joinFailures.get(reason) ?? { count: 0, example: redact(text).slice(0, 120) };
  f.count++;
  joinFailures.set(reason, f);
};

async function api(method, path, { token, body } = {}) {
  try {
    const r = await fetch(o.platform + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    let json = null;
    try {
      json = await r.json();
    } catch {
      /* no body */
    }
    const header = Number(r.headers.get('retry-after'));
    const ms = json?.error?.retryAfterMs;
    const retryAfterSec =
      typeof ms === 'number' ? Math.ceil(ms / 1000) : Number.isFinite(header) && header > 0 ? header : null;
    return { status: r.status, json, code: json?.error?.code ?? null, retryAfterSec };
  } catch (e) {
    return { status: 0, json: null, code: 'network', retryAfterSec: null, text: String(e?.name ?? e) };
  }
}

/** A queue: one signup at a time (the platform's per-address creation limit is shared by all of us, so a retry storm helps nobody). */
let signupChain = Promise.resolve();
const oneSignupAtATime = (fn) => {
  const run = signupChain.then(fn, fn);
  signupChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
};

/** The spacing of ticket + join calls across clients: each takes the next free slot, `--stagger-ms` apart. */
let nextSlot = 0;
const takeSlot = async () => {
  const at = Math.max(Date.now(), nextSlot);
  nextSlot = at + o['stagger-ms'];
  if (at > Date.now()) await sleep(at - Date.now());
};

// ------------------------------------------------------------------------------------------------------------------ relay

/** A tiny TCP relay in front of the match server: cutting its sockets looks to the server like a dying network (close 1006). */
function relay(target) {
  const { hostname, port } = new URL(target);
  const socks = new Set();
  let blockedUntil = 0;
  const server = net.createServer((c) => {
    if (Date.now() < blockedUntil) return void c.destroy();
    const up = net.connect(Number(port), hostname);
    socks.add(c);
    socks.add(up);
    c.pipe(up);
    up.pipe(c);
    const end = () => {
      c.destroy();
      up.destroy();
      socks.delete(c);
      socks.delete(up);
    };
    c.on('error', end);
    up.on('error', end);
    c.on('close', end);
    up.on('close', end);
  });
  return new Promise((res) =>
    server.listen(0, '127.0.0.1', () =>
      res({
        url: `http://127.0.0.1:${server.address().port}`,
        cut(blackoutMs) {
          blockedUntil = Date.now() + blackoutMs;
          for (const s of socks) s.destroy();
        },
        close() {
          for (const s of socks) s.destroy();
          server.close();
        },
      }),
    ),
  );
}

// ------------------------------------------------------------------------------------------------------------------ one simulated client

const DIRS = ['up', 'down', 'left', 'right'];
const BUTTON_PLACE = 1; // protocol BUTTON.place
const matchIds = new Set();

const classify = (e) => {
  const message = String(e?.message ?? e);
  const busy = /(?:^|\b)(server_busy|rate_limited|room_unavailable);retry=(\d{1,5});/.exec(message);
  let reason = 'other';
  let retryAfterSec = 0;
  if (busy) {
    reason = busy[1];
    retryAfterSec = Number(busy[2]);
  } else if (/\bticket\b/i.test(message)) reason = 'ticket';
  else if (e?.code === 4212 || /not found|invalid room|no rooms? (found|available)/i.test(message))
    reason = 'room_unavailable';
  else if (/locked|match has started|already started|in progress/i.test(message)) reason = 'match_started';
  else if (/full|max(imum)? clients|no seats|more players|expects/i.test(message)) reason = 'room_full';
  else if (
    e?.name === 'TypeError' ||
    /fetch|network|ECONN|ENOTFOUND|timeout|timed out|websocket|socket|refused/i.test(message)
  )
    reason = 'unreachable';
  return { reason, retryAfterSec, text: message };
};
const RETRYABLE = new Set(['room_unavailable', 'ticket', 'server_busy', 'rate_limited', 'unreachable']);

class SimClient {
  constructor(index) {
    this.index = index;
    this.nick = this.makeNick();
    this.gid = randomBytes(16).toString('base64url'); // the real client sends one random guest id per page
    this.drops = index < K;
    this.relay = null;
    this.room = null;
    this.tokens = null;
    this.tokenAt = 0;
    // state
    this.joined = false;
    this.ready = false;
    this.seated = false;
    this.results = null;
    this.left = null; // close code when the server (or the SDK, after giving up) ended the connection unexpectedly
    this.leaving = false;
    this.down = false;
    this.failed = null;
    // counters
    this.frames = 0;
    this.keyframes = 0;
    this.bytes = 0;
    this.inputs = 0;
    this.pings = 0;
    this.telemetrySent = 0;
    this.rtts = [];
    this.notices = {};
    // timers
    this.timers = new Set();
    this.seq = 0;
    this.pingSeq = 0;
    this.pending = new Map();
    this.windowFrom = 0; // index into rtts of the first sample of the current telemetry window
    this.teleOk = false;
    this.dir = null;
    this.dirTicks = 0;
    this.nextPlaceAt = 0;
    // drop bookkeeping
    this.cutAt = null;
    this.reconnectMs = null;
    this.unplannedDrops = 0;
  }

  makeNick() {
    const tag = randomBytes(3)
      .toString('base64url')
      .replace(/[^A-Za-z0-9]/g, 'x')
      .slice(0, 3)
      .toLowerCase();
    return `${o.prefix}${String(this.index + 1).padStart(2, '0')}-${tag}`;
  }

  // ---------------------------------------------------------------- platform steps

  async signup() {
    const deadline = Date.now() + o['signup-wait-sec'] * 1000;
    for (;;) {
      if (aborted || Date.now() > deadline) return { ok: false, reason: 'signup_timeout' };
      const r = await oneSignupAtATime(async () => {
        const res = await api('POST', '/v1/auth/guest', {
          body: {
            platform: 'web',
            inviteCode: o.invite,
            nickname: this.nick,
            deviceLabel: 'simulated harness client',
          },
        });
        if (res.status === 429) await sleep(jitter(Math.max(1, res.retryAfterSec ?? 5) * 1000)); // inside the queue: everyone shares the bucket
        return res;
      });
      if (r.status === 201 && r.json?.tokens?.accessToken) {
        this.setTokens(r.json.tokens);
        return { ok: true };
      }
      if (r.status === 429) {
        signupRetries++;
        continue;
      }
      if (r.code === 'name_taken' || r.code === 'name_rejected') {
        this.nick = this.makeNick();
        continue;
      }
      if (r.code === 'invite_required') return { ok: false, reason: 'invite_refused' };
      if (r.status === 0 || r.status >= 500) {
        signupRetries++;
        await sleep(jitter(1500));
        continue;
      }
      return { ok: false, reason: `signup_${r.code ?? r.status}` };
    }
  }

  async refresh() {
    const r = await api('POST', '/v1/auth/refresh', { body: { refreshToken: this.tokens.refreshToken } });
    if (r.status !== 200 || !r.json?.tokens?.accessToken) return false;
    this.setTokens(r.json.tokens);
    return true;
  }

  setTokens(tokens) {
    this.tokens = tokens;
    this.tokenAt = Date.now();
    learn(tokens.accessToken);
    learn(tokens.refreshToken);
  }

  /** The ticket for the open test room. Polls politely while the founder has not opened it (404). */
  async ticket(deadline) {
    // the platform's per-address limit counts every poll of every client: slow the poll down as the crowd grows
    const poll = 2000 + N * 150;
    for (;;) {
      if (aborted) return { ok: false, reason: 'aborted' };
      // an access token lives 15 minutes: renew it by OUR clock (the platform's timestamps may be skewed against ours), or on a 401
      if (Date.now() - this.tokenAt > 12 * 60_000 && !(await this.refresh()))
        return { ok: false, reason: 'token_refresh_failed' };
      await takeSlot();
      ticketAttempts++;
      const r = await api('POST', '/v1/test-session/ticket', { token: this.tokens.accessToken, body: {} });
      if (r.status === 201 && r.json?.ticket && r.json?.roomCode) {
        learn(r.json.ticket);
        learn(r.json.roomCode);
        return { ok: true, ticket: r.json.ticket, code: r.json.roomCode };
      }
      if (r.status === 404 || r.status === 0 || r.status >= 500) {
        ticketNotYet++;
        if (Date.now() + poll > deadline)
          return { ok: false, reason: r.status === 404 ? 'no_open_session' : 'platform_unreachable' };
        await sleep(jitter(poll));
        continue;
      }
      if (r.status === 429) {
        if (Date.now() + 1000 > deadline) return { ok: false, reason: 'ticket_rate_limited' };
        await sleep(jitter(Math.max(1, r.retryAfterSec ?? 5) * 1000));
        continue;
      }
      if (r.status === 401) {
        if (await this.refresh()) continue;
        return { ok: false, reason: 'unauthenticated' };
      }
      return { ok: false, reason: `ticket_${r.code ?? r.status}` };
    }
  }

  // ---------------------------------------------------------------- room

  /** Gets a ticket (unless --no-platform) and joins; retries what a founder opening / closing the room can cause, until the deadline. */
  async connect(deadline) {
    if (this.drops) this.relay = await relay(o.rumble);
    const sdk = new Client(this.relay?.url ?? o.rumble);
    for (;;) {
      if (aborted) throw new Error('interrupted');
      let ticket;
      let code = o.room;
      if (!NO_PLATFORM) {
        const t = await this.ticket(deadline);
        if (!t.ok) {
          ticketsRefused++;
          throw new Error(
            t.reason === 'no_open_session'
              ? `no test room was opened within ${o['max-wait-sec']} s`
              : `no ticket: ${t.reason}`,
          );
        }
        ticket = t.ticket;
        code = t.code;
      } else await takeSlot();
      try {
        const room = await sdk.joinById(code, {
          ...(ticket ? { ticket } : {}),
          name: this.nick,
          characterId: 'streetBaller',
          gid: this.gid,
        });
        this.attach(room);
        return;
      } catch (e) {
        const c = classify(e);
        noteJoinFailure(c.reason, c.text);
        const left = deadline - Date.now();
        if (!RETRYABLE.has(c.reason) || left <= 0) {
          throw new Error(
            c.reason === 'room_unavailable'
              ? `the test room did not appear within ${o['max-wait-sec']} s`
              : `join refused (${c.reason}): ${redact(c.text).slice(0, 100)}`,
            { cause: e },
          );
        }
        await sleep(
          Math.min(
            left,
            jitter(Math.max(c.retryAfterSec * 1000, c.reason === 'room_unavailable' ? 2000 : 1000)),
          ),
        );
      }
    }
  }

  attach(room) {
    this.room = room;
    this.joined = true;
    emit('joined', { client: this.nick, afterSec: round1(secs()) });
    room.reconnection.maxRetries = 30; // as the game client: the SDK itself retries after a drop
    room.reconnection.maxDelay = 2000;
    room.reconnection.minUptime = 0;
    room.onMessage('welcome', (m) => {
      if (m?.descriptor?.matchId) matchIds.add(m.descriptor.matchId);
      if (m && m.seat !== null && m.seat !== undefined && !this.seated) {
        this.seated = true;
        emit('matchStarted', { client: this.nick });
        if (PLAY) this.startPlaying();
        if (this.drops) this.later(o['drop-at-sec'] * 1000, () => this.cut());
      }
    });
    room.onMessage('lobby', (m) => {
      const me = m?.you !== null && m?.you !== undefined ? m.members?.[m.you] : null;
      if (me?.ready && !this.ready) {
        this.ready = true;
        emit('ready', { client: this.nick });
      }
      if (m?.controlled?.telemetry === true) this.teleOk = true; // the server asks for opt-in reports: ours are always on (simulated)
    });
    room.onMessage('kf', (b) => {
      this.keyframes++;
      this.bytes += b?.byteLength ?? b?.length ?? 0;
    });
    room.onMessage('fr', (b) => {
      this.frames++;
      this.bytes += b?.byteLength ?? b?.length ?? 0;
    });
    room.onMessage('pong', (m) => {
      const sent = this.pending.get(m?.c);
      if (sent === undefined) return;
      this.pending.delete(m.c);
      this.rtts.push(performance.now() - sent);
    });
    room.onMessage('results', (m) => {
      if (this.results) return;
      this.results = {
        hash: sha(m),
        rows: Array.isArray(m?.players) ? m.players.length : null,
        matchId: m?.matchId ?? null,
      };
      if (m?.matchId) matchIds.add(m.matchId);
      this.stopPlaying();
      emit('results', { client: this.nick, rows: this.results.rows, hash: this.results.hash.slice(0, 12) });
    });
    room.onMessage('notice', (m) => {
      const code = String(m?.code ?? 'notice').slice(0, 40);
      this.notices[code] = (this.notices[code] ?? 0) + 1;
    });
    room.onMessage('*', () => {});
    room.onDrop(() => {
      this.down = true;
      if (this.cutAt === null) {
        this.unplannedDrops++;
        this.cutAt = performance.now();
        emit('dropped', { client: this.nick, planned: false });
      }
    });
    room.onReconnect(() => {
      this.down = false;
      if (this.cutAt !== null && this.reconnectMs === null) {
        this.reconnectMs = Math.round(performance.now() - this.cutAt);
        emit('reconnected', { client: this.nick, msToReconnect: this.reconnectMs });
      }
    });
    room.onLeave((code) => {
      if (this.leaving) return;
      this.left = code;
    });
    room.onError(() => {});
    this.every(1000, () => this.ping());
    this.later(3000, () => this.telemetryLoop());
  }

  later(ms, fn) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  every(ms, fn) {
    const t = setInterval(fn, ms);
    this.timers.add(t);
    return t;
  }

  safeSend(type, msg) {
    if (this.down || this.leaving || !this.room) return false;
    try {
      this.room.send(type, msg);
      return true;
    } catch {
      return false; // the connection is gone: the SDK is already reconnecting
    }
  }

  ping() {
    const c = ++this.pingSeq;
    const now = performance.now();
    for (const [k, t] of this.pending) if (now - t > 10_000) this.pending.delete(k);
    if (this.safeSend('ping', { c })) {
      this.pending.set(c, now);
      this.pings++;
    }
  }

  /** One opt-in report now and every ~10 s: honest numbers (we have no frames, no page, no load time and we are not a phone). */
  telemetryLoop() {
    if (this.leaving) return;
    if (this.teleOk && !this.down) {
      const win = this.rtts.slice(this.windowFrom);
      this.windowFrom = this.rtts.length;
      const sent = this.safeSend('tele', {
        fps: 0,
        frameP95Ms: 0,
        rttP50Ms: quantile(win, 0.5) ?? 0,
        rttP95Ms: quantile(win, 0.95) ?? 0,
        jitterMs: round1(jitterOf(win)),
        rttSamples: win.length,
        loadMs: 0,
        errors: 0,
        stalls: 0,
        stallMaxMs: 0,
        device: 'other',
        browser: 'other',
      });
      if (sent) this.telemetrySent++;
      this.later(10_000, () => this.telemetryLoop());
      return;
    }
    // not asked yet, or this client is cut off right now: look again soon, so a slow start or a reconnect never costs a whole 10 s window
    this.later(1_000, () => this.telemetryLoop());
  }

  startPlaying() {
    if (this.playTimer) return;
    this.nextPlaceAt = Date.now() + 1500 + Math.random() * 2500;
    this.playTimer = this.every(100, () => {
      if (this.down || this.results) return;
      if (--this.dirTicks <= 0) {
        this.dir = Math.random() < 0.12 ? null : DIRS[randomInt(4)]; // walks in one direction for 0.3-1.2 s, sometimes stands still
        this.dirTicks = 3 + randomInt(10);
      }
      let b = 0;
      if (Date.now() >= this.nextPlaceAt) {
        b = BUTTON_PLACE; // a generator press every 2.5-6 s
        this.nextPlaceAt = Date.now() + 2500 + Math.random() * 3500;
      }
      if (this.safeSend('in', { s: ++this.seq, m: this.dir, h: false, b })) this.inputs++;
    });
  }

  stopPlaying() {
    if (this.playTimer) {
      clearInterval(this.playTimer);
      this.timers.delete(this.playTimer);
      this.playTimer = null;
    }
  }

  cut() {
    if (this.results || this.leaving || this.cutAt !== null || !this.relay) return;
    this.cutAt = performance.now();
    this.down = true;
    this.cutExecuted = true;
    emit('dropped', { client: this.nick, planned: true, forSec: o['drop-for-sec'] });
    this.relay.cut(o['drop-for-sec'] * 1000);
  }

  // ---------------------------------------------------------------- the whole life of one client

  async run() {
    try {
      await sleep(this.index * o['stagger-ms']);
      const deadline = Date.now() + o['max-wait-sec'] * 1000;
      if (!NO_PLATFORM) {
        const s = await this.signup();
        if (!s.ok) throw new Error(`signup failed: ${s.reason}`);
      }
      await this.connect(deadline);
      this.safeSend('ready', { ready: true });
      if (!(await waitFor(() => this.ready || this.left !== null, 8000))) {
        this.safeSend('ready', { ready: true });
        if (!(await waitFor(() => this.ready || this.left !== null, 8000)))
          noteError(this.nick, 'Ready was not confirmed by the lobby');
      }
      if (!(await waitFor(() => this.seated || this.left !== null, o['start-wait-sec'] * 1000)))
        throw new Error(`the match did not start within ${o['start-wait-sec']} s`);
      if (!(await waitFor(() => this.results !== null || this.left !== null, o['results-wait-sec'] * 1000)))
        throw new Error(`no results within ${o['results-wait-sec']} s of the start`);
      if (!this.results) throw new Error(`the connection ended (close code ${this.left}) before the results`);
    } catch (e) {
      this.failed = redact(String(e?.message ?? e));
      noteError(this.nick, this.failed);
    }
  }

  async leave() {
    this.leaving = true;
    for (const t of this.timers) {
      clearTimeout(t);
      clearInterval(t);
    }
    this.timers.clear();
    if (this.room) await Promise.race([this.room.leave().catch(() => undefined), sleep(3000)]);
    this.relay?.close();
  }
}

// ------------------------------------------------------------------------------------------------------------------ main

function summarise(clients) {
  const rtts = clients.flatMap((c) => c.rtts);
  const jitters = clients.flatMap((c) => c.rtts.slice(1).map((v, i) => Math.abs(v - c.rtts[i])));
  const withResults = clients.filter((c) => c.results);
  const hashes = new Set(withResults.map((c) => c.results.hash));
  const rowCounts = new Set(withResults.map((c) => c.results.rows));
  const droppers = clients.filter((c) => c.drops);
  const executed = droppers.filter((c) => c.cutExecuted);
  const back = executed.filter((c) => c.reconnectMs !== null);
  const summary = {
    kind: 'simulated-network-clients',
    realHumans: 0,
    mode: NO_PLATFORM ? 'no-platform (integration test only)' : 'platform',
    clients: {
      requested: N,
      joined: clients.filter((c) => c.joined).length,
      ready: clients.filter((c) => c.ready).length,
      seated: clients.filter((c) => c.seated).length,
    },
    ticketsRefused,
    ticketAttempts,
    ticketNotOpenYet: ticketNotYet,
    signupRetries,
    joinFailures: [...joinFailures].map(([reason, f]) => ({ reason, count: f.count, example: f.example })),
    matchesSeen: matchIds.size,
    resultsReceived: withResults.length,
    resultsIdentical: withResults.length > 0 && hashes.size === 1,
    resultHash: hashes.size === 1 ? [...hashes][0].slice(0, 12) : null,
    resultRows: rowCounts.size === 1 ? [...rowCounts][0] : null,
    rtt: {
      p50: quantile(rtts, 0.5),
      p95: quantile(rtts, 0.95),
      max: rtts.length ? round1(Math.max(...rtts)) : null,
      jitter: jitters.length ? round1(jitters.reduce((a, v) => a + v, 0) / jitters.length) : null,
      samples: rtts.length,
    },
    frames: {
      total: clients.reduce((a, c) => a + c.frames, 0),
      keyframes: clients.reduce((a, c) => a + c.keyframes, 0),
      bytes: clients.reduce((a, c) => a + c.bytes, 0),
    },
    inputsSent: clients.reduce((a, c) => a + c.inputs, 0),
    telemetrySent: clients.reduce((a, c) => a + c.telemetrySent, 0),
    drops: {
      attempted: executed.length,
      scheduled: droppers.length,
      reconnected: back.length,
      failed: executed.length - back.length,
      unplanned: clients.reduce((a, c) => a + c.unplannedDrops, 0),
      maxMs: back.length ? Math.max(...back.map((c) => c.reconnectMs)) : null,
    },
    notices: clients.reduce((acc, c) => {
      for (const [k, v] of Object.entries(c.notices)) acc[k] = (acc[k] ?? 0) + v;
      return acc;
    }, {}),
    perClient: clients.map((c) => ({
      name: c.nick,
      joined: c.joined,
      ready: c.ready,
      results: c.results !== null,
      frames: c.frames,
      keyframes: c.keyframes,
      bytes: c.bytes,
      inputs: c.inputs,
      rttP50: quantile(c.rtts, 0.5),
      ...(c.drops
        ? {
            dropped: c.cutExecuted === true,
            reconnected: c.reconnectMs !== null,
            msToReconnect: c.reconnectMs,
          }
        : {}),
      ...(c.failed ? { failed: c.failed } : {}),
    })),
    errors,
    sdkLogLinesSwallowed: swallowedLogLines,
    wallSeconds: round1(secs()),
  };
  summary.ok =
    summary.clients.joined === N &&
    summary.clients.ready === N &&
    summary.resultsReceived === N &&
    summary.resultsIdentical &&
    summary.drops.failed === 0 &&
    summary.drops.attempted === K &&
    !aborted;
  return summary;
}

emit('started', {
  clients: N,
  prefix: o.prefix,
  mode: NO_PLATFORM ? 'no-platform' : 'platform',
  dropCount: K,
  dropAtSec: o['drop-at-sec'],
  dropForSec: o['drop-for-sec'],
  maxWaitSec: o['max-wait-sec'],
  play: PLAY,
  kind: 'simulated-network-clients',
  realHumans: 0,
});
for (const sig of ['SIGINT', 'SIGTERM'])
  process.on(sig, () => {
    aborted = true;
  });

const clients = Array.from({ length: N }, (_, i) => new SimClient(i));
await Promise.all(clients.map((c) => c.run()));
if (!aborted) await sleep(o['linger-sec'] * 1000); // everyone stays until the last results are in, then leaves together
await Promise.all(clients.map((c) => c.leave()));
if (aborted) noteError('harness', 'interrupted before the end');
const summary = summarise(clients);
if (!summary.ok && errors.length === 0)
  noteError('harness', 'the run did not reach identical results for every client');
summary.errors = errors;
emit('summary', summary);
process.exit(summary.ok ? 0 : 1);
