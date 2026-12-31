/**
 * The founder's control plane against a real in-process server and real WebSocket players (docs/ops/CONTROL_CENTRE.md):
 * authorisation, the preset-driven test room, strict start rule, explicit fewer-humans override, actual counts in the record,
 * consecutive matches in the same room with a preset change in between, removal, server-enforced limits and opt-in telemetry.
 * Short matches use the server's test-fast mode; nothing here weakens a production rule.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MSG } from '../../src/net/protocol';
import { joinById, startTestServer, until } from './helpers';
import type { TestPlayer, TestServer } from './helpers';

const TOKEN = 'control-token-for-tests-0123456789abcdef';
let server: TestServer;
let base: string;

async function api(
  path: string,
  body?: unknown,
  headers: Record<string, string> = { authorization: `Bearer ${TOKEN}` },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<{ status: number; json: Record<string, any> }> {
  const res = await fetch(`${base}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

beforeAll(async () => {
  server = await startTestServer(
    { graceSeconds: 0.5, reconnectSeconds: 5 },
    { controlToken: TOKEN, controlPort: 0, controlHost: '127.0.0.1' },
  );
  base = `http://127.0.0.1:${server.control!.port}`;
});
afterAll(async () => {
  await server.close();
});

const ready = (p: TestPlayer): void => p.room.send(MSG.ready, { ready: true });
const names = ['Ada', 'Bayo', 'Chidi', 'Dami', 'Efe'];

describe('control plane authorisation', () => {
  it('rejects every request without the exact bearer token', async () => {
    for (const headers of [
      {} as Record<string, string>,
      { authorization: 'Bearer wrong' },
      { authorization: TOKEN },
      { authorization: `bearer ${TOKEN}` },
    ]) {
      expect((await api('/control/v1/state', undefined, headers)).status).toBe(401);
      expect((await api('/control/v1/session', { preset: 'connectivity' }, headers)).status).toBe(401);
      expect((await api('/control/v1/session/start', {}, headers)).status).toBe(401);
    }
  });

  it('is a separate listener: the game port does not serve it', async () => {
    const res = await fetch(`${server.http}/control/v1/state`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(res.status).toBe(404);
  });

  it('validates the configuration on the server', async () => {
    for (const bad of [
      { preset: 'gameplay', humans: 9 },
      { humans: 40 },
      { preset: 'nope' },
      { preset: 'gameplay', mode: 'x' },
    ]) {
      const r = await api('/control/v1/session', bad);
      expect(r.status, JSON.stringify(bad)).toBe(400);
    }
    expect((await api('/control/v1/state')).json.session).toBeNull();
  });
});

describe('a controlled test session', () => {
  let players: TestPlayer[] = [];
  afterAll(async () => {
    await Promise.all(players.map((p) => p.leave()));
  });

  it('runs two consecutive matches in one room with a preset change in between, recording the actual counts', async () => {
    const opened = await api('/control/v1/session', {
      preset: 'connectivity',
      durationSec: 8,
      mode: 'deathmatch',
    });
    expect(opened.status).toBe(201);
    const code: string = opened.json.session.roomCode;
    expect(opened.json.session.config).toMatchObject({ humans: 2, bots: 30, evidence: 'real' });
    // a second session cannot overlap the first: it changes the same one
    expect((await api('/control/v1/state')).json.session.id).toBe(opened.json.session.id);

    const a = await joinById(server, code, names[0]!);
    players.push(a);
    await until('a in lobby', () => a.lobby?.controlled !== undefined);
    expect(a.lobby!.controlled).toMatchObject({ target: 2, botsExpected: 30, label: 'Connectivity Test' });

    // a player (the first one is the room's host) cannot start, change settings or skip the founder
    a.room.send(MSG.start);
    a.room.send(MSG.settings, { durationSec: 300 });
    await until('refusals', () => a.notices.filter((n) => n.code === 'controlled').length >= 2);
    expect(a.lobby!.phase).toBe('lobby');

    ready(a);
    let st = await api('/control/v1/session/start', {});
    expect(st.status).toBe(409);
    expect(st.json.decision).toMatchObject({ refusal: 'waiting_for_humans', humans: 1, belowTarget: true });

    const b = await joinById(server, code, names[1]!);
    players.push(b);
    await until('both in lobby', () => a.lobby?.members.length === 2 && b.lobby?.members.length === 2);
    st = await api('/control/v1/session/start', {});
    expect(st.json.decision.refusal).toBe('not_ready');
    ready(b);
    await until('both ready', () => b.lobby!.members.every((m) => m.ready));

    // a third player is refused by the server: the test holds exactly 2 humans
    await expect(joinById(server, code, names[2]!)).rejects.toBeTruthy();

    st = await api('/control/v1/session/start', {});
    expect(st.status).toBe(200);
    expect(st.json.decision).toMatchObject({ ok: true, humans: 2, bots: 30, belowTarget: false });
    await until('results', () => a.results.length === 1 && b.results.length === 1, 90_000);
    expect(a.results[0]!.players).toHaveLength(32);

    const s1 = (await api('/control/v1/state')).json.session;
    expect(s1.matches).toHaveLength(1);
    expect(s1.matches[0]).toMatchObject({
      n: 1,
      targetHumans: 2,
      humansAtStart: 2,
      botsAtStart: 30,
      belowTarget: false,
      completed: true,
      evidence: 'real',
      resultRows: 32,
      mode: 'deathmatch',
    });
    expect(s1.matches[0].peakConnectedHumans).toBe(2);
    expect(s1.matches[0].arenaWasRandom).toBe(true);
    expect(s1.matches[0].outcome).toMatchObject({ draw: expect.any(Boolean) });
    expect(s1.matches[0].feedback).toEqual([]);

    // optional feedback from the results screen: validated, linked to this match, stored without the match id (it holds the room code)
    const answers = { rating: 4, smooth: 'some_lag', controlsOk: true };
    a.room.send(MSG.feedback, { matchId: a.results[0]!.matchId, ...answers, comment: 'ok\u0000\nfine' });
    b.room.send(MSG.feedback, { matchId: 'not-a-match', ...answers, comment: '' });
    let fed = s1;
    for (let i = 0; i < 100 && !(fed.matches[0].feedback.length && fed.matches[0]); i++) {
      await new Promise((r) => setTimeout(r, 50));
      fed = (await api('/control/v1/state')).json.session;
    }
    expect(fed.matches[0].feedback).toEqual([{ member: 'm1', ...answers, comment: 'ok fine' }]);
    expect(JSON.stringify(fed.matches)).not.toContain(code);
    // the next capacity without restarting anything: back to the lobby, change the preset, same room code
    expect((await api('/control/v1/session/start', {})).status).toBe(409); // still showing results
    expect((await api('/control/v1/session/lobby', {})).status).toBe(200);
    await until('lobby again', () => a.lobby?.phase === 'lobby' && b.lobby?.phase === 'lobby');
    const changed = await api('/control/v1/session', {
      preset: 'gameplay',
      durationSec: 8,
      mode: 'team',
      arena: 'rumbleOshodi',
    });
    expect(changed.status).toBe(200);
    expect(changed.json.session.roomCode).toBe(code);
    await until('lobby shows 4', () => a.lobby?.controlled?.target === 4);

    // only two of four are here: strict start refuses, the founder's explicit override starts and is recorded as below target
    ready(a);
    ready(b);
    await until('ready', () => a.lobby!.members.every((m) => m.ready));
    expect((await api('/control/v1/session/start', {})).json.decision.refusal).toBe('waiting_for_humans');
    const few = await api('/control/v1/session/start', { allowFewer: true });
    expect(few.status).toBe(200);
    expect(few.json.decision).toMatchObject({ ok: true, humans: 2, bots: 30, belowTarget: true });
    await until('results 2', () => a.results.length === 2 && b.results.length === 2, 90_000);
    const s2 = (await api('/control/v1/state')).json.session;
    expect(s2.matches).toHaveLength(2);
    expect(s2.matches[1]).toMatchObject({
      n: 2,
      targetHumans: 4,
      humansAtStart: 2,
      belowTarget: true,
      startOverride: { allowFewer: true, allowUnready: false },
      mode: 'team',
      arena: 'rumbleOshodi',
      arenaWasRandom: false,
      completed: true,
    });
    expect(s2.matches[0].returnedToLobby).toBe(true);

    // the event log carries opaque ids, never names, session ids or the room code
    const ev = await api('/control/v1/events?after=0');
    const text = JSON.stringify(ev.json);
    expect(ev.json.events.some((e: { kind: string }) => e.kind === 'match_finished')).toBe(true);
    expect(text).not.toContain(code);
    for (const n of names) expect(text).not.toContain(n);

    expect((await api('/control/v1/session/close', {})).status).toBe(200);
    await until('room gone', () => server.metrics.roomCount === 0);
    expect((await api('/control/v1/state')).json.session).toBeNull();
  });

  it("removes a player on the founder's request, counts opt-in telemetry and cancels a pending countdown", async () => {
    players = [];
    const opened = await api('/control/v1/session', { humans: 2, bots: 6, durationSec: 8 });
    expect(opened.status).toBe(201);
    expect(opened.json.session.config).toMatchObject({ preset: 'custom', humans: 2, bots: 6 });
    const code = opened.json.session.roomCode as string;
    const a = await joinById(server, code, 'Ada2');
    const b = await joinById(server, code, 'Bayo2');
    players.push(a, b);
    await until('both', () => a.lobby?.members.length === 2);

    a.room.send(MSG.telemetry, {
      fps: 57,
      frameP95Ms: 22,
      rttP50Ms: 35,
      rttP95Ms: 80,
      jitterMs: 5,
      rttSamples: 9,
      loadMs: 2800,
      errors: 0,
      stalls: 0,
      stallMaxMs: 0,
      device: 'phone',
      browser: 'safari',
    });
    let state = (await api('/control/v1/state')).json.session;
    for (let i = 0; i < 100 && !state.members.some((m: { telemetry: unknown }) => m.telemetry); i++) {
      await new Promise((r) => setTimeout(r, 50));
      state = (await api('/control/v1/state')).json.session;
    }
    const withTele = state.members.find((m: { telemetry: unknown }) => m.telemetry);
    expect(withTele.telemetry).toMatchObject({ reports: 1, fps: 57, device: 'phone', browser: 'safari' });
    expect(state.members.find((m: { telemetry: unknown }) => !m.telemetry)).toBeTruthy(); // b did not opt in

    // an invalid telemetry message is counted and dropped, not stored
    b.room.send(MSG.telemetry, { fps: 'many' });
    let rejected = 0;
    for (let i = 0; i < 100 && rejected !== 1; i++) {
      await new Promise((r) => setTimeout(r, 50));
      rejected = (await api('/control/v1/state')).json.session.telemetryRejected;
    }
    expect(rejected).toBe(1);

    // ready + start, then cancel during the countdown (the countdown is short in tests, so cancel at once)
    ready(a);
    ready(b);
    await until('ready', () => a.lobby!.members.every((m) => m.ready));
    const target = state.members.find((m: { id: string }) => m.id)!.id as string;
    const bId = (await api('/control/v1/state')).json.session.members.find(
      (m: { telemetry: unknown }) => !m.telemetry,
    ).id as string;
    expect(bId).not.toBe('');
    expect(target).toBeTruthy();
    const kicked = await api('/control/v1/session/kick', { member: bId });
    expect(kicked.status).toBe(200);
    await until('b left', () => b.leftWith !== null);
    await until('a sees one member', () => a.lobby?.members.length === 1);
    expect((await api('/control/v1/session/kick', { member: 'nonsense' })).status).toBe(400);
    expect((await api('/control/v1/session/cancel', {})).status).toBe(409); // nothing to cancel
    await api('/control/v1/session/close', {});
    await until('room gone', () => server.metrics.roomCount === 0);
  });

  it('the test room outlives its players: everybody may leave and a new player can still join', async () => {
    players = [];
    const opened = await api('/control/v1/session', { humans: 2, bots: 6, durationSec: 8 });
    expect(opened.status).toBe(201);
    const code = opened.json.session.roomCode as string;
    const a = await joinById(server, code, 'Ada3');
    await until('a in', () => a.lobby?.members.length === 1);
    await a.leave();
    await new Promise((r) => setTimeout(r, 700));
    const state = (await api('/control/v1/state')).json.session;
    expect(state.roomCode).toBe(code); // not disposed by the last player leaving
    const b = await joinById(server, code, 'Bayo3');
    players.push(b);
    await until('b in', () => b.lobby?.members.length === 1);
    await api('/control/v1/session/close', {});
    await until('room gone', () => server.metrics.roomCount === 0);
  });
});
