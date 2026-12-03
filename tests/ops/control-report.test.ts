import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without types
import * as R from '../../scripts/beta-tunnel/report.mjs';

const base = JSON.parse(readFileSync('ops/beta/test-thresholds.json', 'utf8'));
const TH = R.mergeThresholds(base, null);

const T0 = Date.parse('2026-12-03T10:00:00.000Z') / 1000;
function samples(
  opts: { secs?: number; cpu?: number; hz?: number; step?: number; rss?: number; uptimeReset?: boolean } = {},
) {
  const secs = opts.secs ?? 120;
  const out = [];
  let ticks = 0;
  let bytes = 0;
  let msgs = 0;
  for (let i = 0; i < secs; i++) {
    ticks += opts.hz ?? 60;
    bytes += 150_000;
    msgs += 40;
    out.push({
      t: T0 + i,
      phase: 'playing',
      connected: 4,
      cpu: opts.cpu ?? 30,
      rssMb: opts.rss ?? 300,
      uptimeSec: opts.uptimeReset && i === 60 ? 3 : 1000 + i,
      ticksRun: ticks,
      ticksDropped: 0,
      stepP99: opts.step ?? 3,
      latenessP99: 4,
      loopP99: 2,
      bytesOut: bytes,
      msgsIn: msgs,
      inputsAccepted: i * 40,
      inputsStale: Math.floor(i / 20),
      invalid: 0,
      kicks: 0,
    });
  }
  return out;
}

const session = { preset: 'gameplay', label: 'Gameplay Test', humans: 4, bots: 28 };
const match = (o: Record<string, unknown> = {}) => ({
  n: 1,
  startedAt: '2026-12-03T10:00:00.000Z',
  endedAt: '2026-12-03T10:02:00.000Z',
  targetHumans: 4,
  humansAtStart: 4,
  botsAtStart: 28,
  belowTarget: false,
  startOverride: { allowFewer: false, allowUnready: false },
  mode: 'deathmatch',
  arena: 'rumbleOshodi',
  arenaWasRandom: true,
  durationSec: 180,
  difficulty: 'standard',
  evidence: 'real',
  peakConnectedHumans: 4,
  connectedAtEnd: 4,
  drops: 0,
  reconnects: 0,
  botTakeovers: 0,
  completed: true,
  endTick: 7200,
  resultRows: 32,
  returnedToLobby: true,
  failure: null,
  ...o,
});
const build = (m: Record<string, unknown> = {}, extra: Record<string, unknown> = {}, s = samples()) =>
  R.buildReport(
    {
      id: 'x',
      session,
      match: match(m),
      samples: s,
      members: [],
      build: { commit: 'abc1234' },
      final: true,
      generatedAt: 'now',
      ...extra,
    },
    TH,
  );

describe('verdicts', () => {
  it('PASS only when the intended humans were connected, the match completed, the room returned to the lobby and nothing crossed a limit', () => {
    const r = build();
    expect(r.verdict).toBe('PASS');
    expect(r.realHumanAcceptance).toBe(true);
    expect(r.server.tick.meanHz).toBe(60);
    expect(r.recommendedNext.preset).toBe('stability'); // advice, never an automatic step
  });

  it('fewer humans than the target is INCOMPLETE even when everything else is perfect', () => {
    const r = build({ humansAtStart: 2, botsAtStart: 30, belowTarget: true, peakConnectedHumans: 2 });
    expect(r.verdict).toBe('INCOMPLETE');
    expect(r.realHumanAcceptance).toBe(false);
    expect(r.reasons.some((x: { code: string }) => x.code === 'fewer_humans')).toBe(true);
    expect(r.recommendedNext.preset).toBe('gameplay');
  });

  it('fewer humans is INCOMPLETE even when a limit was also crossed; the measured level is kept, nothing is hidden (found by the real-stack run)', () => {
    const r = build(
      { humansAtStart: 2, botsAtStart: 30, belowTarget: true, peakConnectedHumans: 2 },
      {},
      samples({ step: 40 }),
    );
    expect(r.verdict).toBe('INCOMPLETE');
    expect(r.measured).toBe('FAIL');
    expect(
      r.reasons.some((x: { level: string; code: string }) => x.level === 'FAIL' && x.code === 'step_time'),
    ).toBe(true);
    expect(R.renderMarkdown(r)).toContain('measurements alone say **FAIL**');
    // with the intended humans present the same measurements are a FAIL
    expect(build({}, {}, samples({ step: 40 })).verdict).toBe('FAIL');
  });

  it('the humans must be connected at the same time, not one after the other', () => {
    expect(build({ peakConnectedHumans: 3 }).verdict).toBe('INCOMPLETE');
  });

  it('a match that did not finish, or a room that was not returned to the lobby, is INCOMPLETE; a provisional report says so', () => {
    expect(build({ completed: false, endedAt: null }).verdict).toBe('INCOMPLETE');
    expect(build({ returnedToLobby: false }).verdict).toBe('INCOMPLETE');
    const prov = build({ returnedToLobby: false }, { final: false });
    expect(prov.final).toBe(false);
    expect(prov.reasons.some((x: { code: string }) => x.code === 'pending_lobby_return')).toBe(true);
  });

  it('a server restart, sustained tick overload, a failed match or an inconsistent result table FAIL', () => {
    expect(build({}, {}, samples({ uptimeReset: true })).verdict).toBe('FAIL');
    expect(build({}, {}, samples({ hz: 45 })).verdict).toBe('FAIL');
    expect(build({ failure: 'build', completed: false }).verdict).toBe('FAIL');
    expect(build({ resultRows: 31 }).verdict).toBe('FAIL');
    expect(build({}, { containerRestarts: 1 }).verdict).toBe('FAIL');
  });

  it('measurable thresholds give WARNING then FAIL; the founder can change them', () => {
    expect(build({}, {}, samples({ cpu: 75 })).verdict).toBe('WARNING');
    expect(build({}, {}, samples({ cpu: 95 })).verdict).toBe('FAIL');
    expect(build({}, {}, samples({ step: 13 })).verdict).toBe('WARNING');
    const loose = R.mergeThresholds(base, { server: { cpuWarnPercent: 80, nonsense: 1 }, bogus: { a: 1 } });
    expect(loose.server.cpuWarnPercent).toBe(80);
    expect(loose.server.nonsense).toBeUndefined();
    const r = R.buildReport(
      {
        id: 'x',
        session,
        match: match(),
        samples: samples({ cpu: 75 }),
        members: [],
        final: true,
        generatedAt: 'now',
      },
      loose,
    );
    expect(r.verdict).toBe('PASS');
  });

  it('drops: all came back = warning; a bot had to play = warning; most never came back = fail', () => {
    expect(build({ drops: 1, reconnects: 1 }).verdict).toBe('WARNING');
    expect(build({ drops: 2, reconnects: 1, botTakeovers: 1 }).verdict).toBe('WARNING');
    expect(build({ drops: 4, reconnects: 1, botTakeovers: 3 }).verdict).toBe('FAIL');
  });

  it('client telemetry feeds verdicts; without it the metric is listed as not measured, never invented', () => {
    const without = build();
    expect(without.clients.available).toBe(false);
    expect(without.unavailable.join(' ')).toContain('opt-in');
    const members = [
      {
        telemetry: {
          reports: 3,
          fps: 12,
          fpsMin: 8,
          frameP95Ms: 80,
          rttP50Ms: 40,
          rttP95Ms: 120,
          jitterMs: 10,
          loadMs: 3000,
          errors: 0,
          device: 'phone',
          browser: 'safari',
        },
      },
    ];
    const r = R.buildReport(
      { id: 'x', session, match: match(), samples: samples(), members, final: true, generatedAt: 'now' },
      TH,
    );
    expect(r.verdict).toBe('FAIL');
    expect(r.clients).toMatchObject({ available: true, reporting: 1, of: 4 });
  });

  it('SIMULATED evidence is labelled everywhere and never counts as real-human acceptance', () => {
    const r = build({ evidence: 'simulated' });
    expect(r.evidence).toBe('simulated');
    expect(r.realHumanAcceptance).toBe(false);
    expect(R.renderMarkdown(r)).toContain('SIMULATED');
    expect(r.recommendedNext.preset).toBe('gameplay');
    expect(r.knownLimitations.join(' ')).toContain('not real-human');
  });

  it('simulated clients draw no frames: their 0 fps is "not measured", never a FAIL (found by the real-stack run)', () => {
    const members = [
      {
        id: 'm1',
        telemetry: {
          fps: 0,
          fpsMin: 0,
          frameP95Ms: 0,
          loadMs: 0,
          rttP50Ms: 10,
          rttP95Ms: 20,
          jitterMs: 2,
          errors: 0,
        },
      },
    ];
    const sim = build({ evidence: 'simulated' }, { members });
    expect(sim.reasons.map((x: { code: string }) => x.code)).not.toContain('client_fps');
    expect(sim.clients.fps.worstMean).toBeNull();
    // a REAL player who reports 0 frames per second is still a failure
    const real = build({ evidence: 'real' }, { members });
    expect(real.reasons.map((x: { code: string }) => x.code)).toContain('client_fps');
  });
});

describe('what a report may contain', () => {
  it('has no e-mail address, link, invite code, room code or player name', () => {
    const members = [{ id: 'm1', name: 'Ada Lovelace', telemetry: null }];
    const r = R.buildReport(
      { id: 'x', session, match: match(), samples: samples(), members, final: true, generatedAt: 'now' },
      TH,
    );
    const text = JSON.stringify(r) + R.renderMarkdown(r) + R.renderCsv([R.summaryRow(r)]);
    expect(text).not.toMatch(/@[a-z0-9-]+\.[a-z]{2,}/i);
    expect(text).not.toContain('__enter');
    expect(text).not.toMatch(/wb-[0-9a-f]{16}/);
    expect(text).not.toContain('Ada');
  });

  it('renders readable Markdown and a one-row-per-test CSV with a header', () => {
    const r = build();
    const md = R.renderMarkdown(r);
    expect(md).toContain('# Gameplay Test: PASS');
    expect(md).toContain('4 humans + 28 bots');
    expect(md).toContain('Not measured');
    const csv = R.renderCsv([
      R.summaryRow(r),
      R.summaryRow(build({ humansAtStart: 2, botsAtStart: 30, peakConnectedHumans: 2 })),
    ]);
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(R.CSV_COLUMNS.join(','));
    expect(lines[2]).toContain('INCOMPLETE');
  });

  it('test ids are safe folder names', () => {
    const id = R.testId('2026-12-03T10:15:30.123Z', 'gameplay', 2);
    expect(id).toBe('20261203-101530-gameplay-m2');
    expect(R.isTestId(id)).toBe(true);
    for (const bad of ['../x', '20261203-101530-gameplay-m2/../..', 'a b', ''])
      expect(R.isTestId(bad)).toBe(false);
  });
});
