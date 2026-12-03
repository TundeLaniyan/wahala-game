/**
 * The founder's CONTROL PLANE of the match server (docs/ops/CONTROL_CENTRE.md): a second, tiny HTTP listener, off by default.
 *
 *   - It exists only when `RUMBLE_CONTROL_TOKEN` is set (the launcher writes it as a secret file). Every request needs
 *     `Authorization: Bearer <token>` (constant-time comparison); no token = no listener at all.
 *   - It is a SEPARATE port from the game's (default 2568) that the edge never proxies: testers reach the game through the tunnel, the
 *     founder's launcher reaches this one over the Docker host's loopback only (ops/beta/compose.tunnel.yml publishes it on 127.0.0.1).
 *   - It never creates a second way into a match: a tester still needs the Cloudflare check, the private link, an invite code and a
 *     signed platform ticket for the room. What it adds is the founder's say over ONE test room: open / change / start / cancel /
 *     back to lobby / remove a player / close, plus read-only state and an event log.
 */
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { createServer } from 'node:http';
import type { IncomingMessage, Server as HttpServer, ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { matchMaker } from '@colyseus/core';
import type { Guard } from './guard';
import type { MetricsRegistry } from './metrics';
import type { PlatformLink } from './platform';
import type { TestRegistry } from './testRegistry';
import { DIFFICULTIES, RUMBLE_ARENA_IDS, getArena } from '../../../src/sim';
import { ALLOWED_DURATIONS } from './options';
import { TEST_PRESETS, parseTestConfig } from './testSession';
import type { StartOptions } from './testSession';
import type { RumbleRoom, TestRoomView } from '../rooms/RumbleRoom';

export interface ControlOptions {
  token: string;
  port: number;
  host?: string;
  registry: TestRegistry;
  guard: Guard;
  metrics: MetricsRegistry;
  platform: PlatformLink;
  /** Test-only fast mode (short matches), from the server's runtime config. */
  fast?: boolean;
  /** Build facts the launcher knows (commit, version) and passes in; shown in the panel and written to the report. */
  build?: { commit: string | null; version: string | null };
  log?: (message: string) => void;
}

export interface ControlServer {
  http: HttpServer;
  port: number;
  close(): Promise<void>;
}

const MAX_BODY = 16 * 1024;

function bearerOk(header: string | undefined, token: string): boolean {
  if (typeof header !== 'string') return false;
  const want = Buffer.from(`Bearer ${token}`);
  const got = Buffer.from(header);
  return got.length === want.length && timingSafeEqual(got, want);
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const raw = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(raw),
  });
  res.end(raw);
}

function readJson(
  req: IncomingMessage,
): Promise<{ ok: true; value: unknown } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let n = 0;
    let done = false;
    const end = (r: { ok: true; value: unknown } | { ok: false; error: string }): void => {
      if (!done) {
        done = true;
        resolve(r);
      }
    };
    req.on('data', (c: Buffer) => {
      n += c.length;
      if (n > MAX_BODY) {
        end({ ok: false, error: 'body too large' });
        req.destroy();
        return;
      }
      chunks.push(c);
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

export async function startControlServer(opts: ControlOptions): Promise<ControlServer> {
  const { registry, guard, metrics, platform } = opts;
  const log = opts.log ?? (() => undefined);
  const loopDelay = monitorEventLoopDelay({ resolution: 10 });
  loopDelay.enable();
  let lastCpu = process.cpuUsage();
  let lastAt = process.hrtime.bigint();
  const startedAt = Date.now();

  /** The control plane's own CPU / event-loop window (independent of /metrics, which the monitor also reads). */
  const processStats = (): Record<string, unknown> => {
    const cpu = process.cpuUsage();
    const now = process.hrtime.bigint();
    const wallUs = Number(now - lastAt) / 1000;
    const usedUs = cpu.user - lastCpu.user + (cpu.system - lastCpu.system);
    lastCpu = cpu;
    lastAt = now;
    const ms = (ns: number): number => Math.max(0, Math.round((ns / 1e6 - 10) * 1000) / 1000);
    const h = loopDelay;
    const out = {
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      node: process.version,
      cpuPercentOfOneCore: wallUs > 0 ? Math.round((usedUs / wallUs) * 1000) / 10 : 0,
      rssBytes: process.memoryUsage().rss,
      heapUsedBytes: process.memoryUsage().heapUsed,
      eventLoopDelayMs: {
        mean: ms(h.mean),
        p50: ms(h.percentile(50)),
        p99: ms(h.percentile(99)),
        max: ms(h.max),
      },
    };
    h.reset();
    return out;
  };

  const testRoom = (): RumbleRoom | null => {
    const code = registry.active?.code;
    if (!code) return null;
    return (matchMaker.getLocalRoomById(code) as RumbleRoom | undefined) ?? null;
  };

  const view = (): (TestRoomView & { announced: boolean }) | null => {
    const room = testRoom();
    if (!room || !registry.active) return null;
    return { ...room.testView(), announced: registry.active.announced };
  };

  const announce = async (open: boolean): Promise<void> => {
    const a = registry.active;
    if (!a?.code) return;
    a.announced = await platform.announceTestSession({
      roomCode: a.code,
      open,
      maxPlayers: a.session.config.humans,
    });
    if (!a.announced)
      log('the player platform did not accept the test-session notice: invited players cannot join yet');
  };

  // the room went away on its own (idle, server restart of the room): tell the platform nobody can join it any more
  registry.onReleased = (code) =>
    void platform.announceTestSession({ roomCode: code, open: false, maxPlayers: 0 });
  // a fresh process knows no test room: clear whatever the platform remembered from before
  void platform.announceTestSession({ roomCode: null, open: false, maxPlayers: 0 }, 2);

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://control.local');
    const path = url.pathname;
    if (!bearerOk(req.headers.authorization, opts.token)) return send(res, 401, { error: 'unauthorized' });
    if (path === '/control/v1/health') return send(res, 200, { ok: true });
    if (path === '/control/v1/presets')
      return send(res, 200, {
        presets: TEST_PRESETS,
        arenas: RUMBLE_ARENA_IDS.map((id) => ({ id, label: getArena(id).name })),
        difficulties: DIFFICULTIES,
        durations: ALLOWED_DURATIONS,
      });

    if (path === '/control/v1/state' && req.method === 'GET') {
      return send(res, 200, {
        now: new Date().toISOString(),
        build: opts.build ?? { commit: null, version: null },
        process: processStats(),
        limits: guard.snapshot(),
        rooms: metrics.roomSnapshots().length,
        session: view(),
      });
    }

    if (path === '/control/v1/events' && req.method === 'GET') {
      const a = registry.active;
      const after = Number(url.searchParams.get('after') ?? '0');
      if (!a) return send(res, 200, { events: [], last: Number.isFinite(after) ? after : 0 });
      return send(res, 200, a.session.eventsAfter(Number.isFinite(after) ? after : 0));
    }

    if (req.method !== 'POST') return send(res, 404, { error: 'not found' });
    const body = await readJson(req);
    if (!body.ok) return send(res, 400, { error: body.error });

    if (path === '/control/v1/session') {
      const parsed = parseTestConfig(body.value, { fast: opts.fast === true });
      if (!parsed.ok) return send(res, 400, { error: parsed.error });
      const cfg = parsed.value;
      if (!registry.active) {
        if (guard.otherMatchRunning(''))
          return send(res, 409, { error: 'another match is running on this server' });
        const a = registry.open(cfg);
        try {
          await matchMaker.createRoom('rumble', { private: true, _test: a.session.id });
        } catch (e) {
          registry.clear();
          log(`could not open the test room: ${String(e)}`);
          return send(res, 500, { error: 'could not open the test room' });
        }
        await announce(true);
        return send(res, 201, { session: view() });
      }
      const room = testRoom();
      if (!room) return send(res, 409, { error: 'the test room is not available' });
      if (registry.active.session.config.evidence !== cfg.evidence && room.testView().phase !== 'lobby')
        return send(res, 409, { error: 'the test can only be changed in the lobby' });
      const r = room.testConfigure(cfg);
      if (!r.ok) return send(res, 409, { error: r.message });
      await announce(true);
      return send(res, 200, { session: view() });
    }

    const room = testRoom();
    if (!room) return send(res, 409, { error: 'no test session is open' });

    if (path === '/control/v1/session/start') {
      const o = (body.value ?? {}) as Record<string, unknown>;
      const so: StartOptions = { allowFewer: o.allowFewer === true, allowUnready: o.allowUnready === true };
      const d = room.testStart(so);
      return send(res, d.ok ? 200 : 409, { decision: d, session: view() });
    }
    if (path === '/control/v1/session/cancel') {
      const r = room.testCancel();
      return send(res, r.ok ? 200 : 409, r.ok ? { session: view() } : { error: r.message });
    }
    if (path === '/control/v1/session/lobby') {
      const r = room.testToLobby();
      return send(res, r.ok ? 200 : 409, r.ok ? { session: view() } : { error: r.message });
    }
    if (path === '/control/v1/session/kick') {
      const id = (body.value as { member?: unknown } | null)?.member;
      if (typeof id !== 'string' || !/^m\d{1,6}$/.test(id))
        return send(res, 400, { error: 'member must be a member id' });
      return send(res, room.testRemove(id) ? 200 : 404, { ok: true });
    }
    if (path === '/control/v1/session/close') {
      const code = registry.active?.code ?? null;
      const finalView = view();
      // the platform stops handing out tickets for the room first, then the room closes
      if (code) await platform.announceTestSession({ roomCode: code, open: false, maxPlayers: 0 });
      room.testClose();
      return send(res, 200, { closed: true, session: finalView });
    }
    return send(res, 404, { error: 'not found' });
  }

  const http = createServer((req, res) => {
    void handle(req, res).catch((e) => {
      log(`control request failed: ${String(e)}`);
      if (!res.headersSent) send(res, 500, { error: 'internal error' });
    });
  });
  http.requestTimeout = 15_000;
  http.headersTimeout = 10_000;
  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(opts.port, opts.host ?? '0.0.0.0', () => resolve());
  });
  const addr = http.address();
  const port = typeof addr === 'object' && addr ? addr.port : opts.port;
  log(`control plane listening on :${port} (bearer token required; never routed by the edge)`);
  return {
    http,
    port,
    close: () =>
      new Promise<void>((resolve) => {
        loopDelay.disable();
        http.close(() => resolve());
        http.closeAllConnections();
      }),
  };
}
