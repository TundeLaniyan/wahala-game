/**
 * One test's REPORT (docs/ops/CONTROL_CENTRE.md). Pure: measurements in, a verdict and three renderings out. No I/O, no clock, no process.
 *
 * What it never does: call a test a success because the server stayed up; call fewer humans than the target a success; count simulated
 * network clients as real people; invent a number it did not measure (such a metric is listed under `unavailable`); write an e-mail
 * address, an invitation link, an invite code, a room code or a nickname (players are P1, P2 ... with device facts only).
 */

export const VERDICTS = ['PASS', 'WARNING', 'FAIL', 'INCOMPLETE'];
/** The capacity ladder, in the order the founder climbs it. */
export const LADDER = ['connectivity', 'gameplay', 'stability', 'performance', 'capacity'];
export const REPORT_SCHEMA = 1;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;

export function percentile(values, p) {
  const v = values.filter(isNum).sort((a, b) => a - b);
  if (!v.length) return null;
  return v[Math.min(v.length - 1, Math.max(0, Math.ceil(v.length * p) - 1))];
}
const mean = (v) => {
  const a = v.filter(isNum);
  return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
};
const max = (v) => {
  const a = v.filter(isNum);
  return a.length ? Math.max(...a) : null;
};
const min = (v) => {
  const a = v.filter(isNum);
  return a.length ? Math.min(...a) : null;
};
const stat = (v) => ({
  mean: mean(v) === null ? null : r1(mean(v)),
  p95: percentile(v, 0.95) === null ? null : r1(percentile(v, 0.95)),
  max: max(v) === null ? null : r1(max(v)),
});

/** Founder overrides may set any subset of keys: merged one level deep. */
export function mergeThresholds(base, override) {
  const out = JSON.parse(JSON.stringify(base));
  if (override && typeof override === 'object')
    for (const [group, vals] of Object.entries(override)) {
      if (group === 'version' || group === 'about') continue;
      if (vals && typeof vals === 'object' && out[group]) {
        for (const [k, v] of Object.entries(vals)) if (k in out[group] && isNum(v)) out[group][k] = v;
      }
    }
  return out;
}

/**
 * Per-second samples -> the server numbers of the match window. A sample is
 * `{ t (epoch seconds), phase, connected, cpu, rssMb, uptimeSec, ticksRun, ticksDropped, stepP99, stepMax, latenessP99, loopP99, loopMax,
 *    bytesOut, msgsIn, inputsAccepted, inputsStale, drops, reconnects, kicks, invalid }` (counters are cumulative for the room / process).
 */
export function summariseServer(window, th) {
  const playing = window.filter((s) => s.phase === 'playing');
  const out = {
    samples: playing.length,
    cpuPercent: stat(playing.map((s) => s.cpu)),
    rssMb: stat(playing.map((s) => s.rssMb)),
    stepP99Ms: stat(playing.map((s) => s.stepP99)),
    latenessP99Ms: stat(playing.map((s) => s.latenessP99)),
    loopP99Ms: stat(playing.map((s) => s.loopP99)),
    tick: {
      targetHz: 60,
      meanHz: null,
      minHz: null,
      secondsBelowWarn: 0,
      longestBelowWarnSec: 0,
      droppedTicks: null,
    },
    restartDetected: false,
  };
  const withTicks = playing.filter((s) => isNum(s.ticksRun));
  const hz = [];
  for (let i = 1; i < withTicks.length; i++) {
    const dt = withTicks[i].t - withTicks[i - 1].t;
    const dTicks = withTicks[i].ticksRun - withTicks[i - 1].ticksRun;
    if (dt > 0 && dTicks >= 0) hz.push({ t: withTicks[i].t, hz: dTicks / dt });
  }
  if (hz.length) {
    out.tick.meanHz = r1(mean(hz.map((h) => h.hz)));
    out.tick.minHz = r1(min(hz.map((h) => h.hz)));
    let run = 0;
    let longest = 0;
    for (const h of hz) {
      if (h.hz < th.server.tickHzWarn) {
        out.tick.secondsBelowWarn++;
        run++;
        longest = Math.max(longest, run);
      } else run = 0;
    }
    out.tick.longestBelowWarnSec = longest;
  }
  if (withTicks.length >= 2)
    out.tick.droppedTicks = Math.max(
      0,
      withTicks[withTicks.length - 1].ticksDropped - withTicks[0].ticksDropped,
    );
  for (let i = 1; i < window.length; i++)
    if (
      isNum(window[i].uptimeSec) &&
      isNum(window[i - 1].uptimeSec) &&
      window[i].uptimeSec < window[i - 1].uptimeSec
    )
      out.restartDetected = true;
  return out;
}

/** Application traffic only (what the game itself sent and received), never the household's internet use. */
export function summariseTraffic(window) {
  const playing = window.filter((s) => s.phase === 'playing' && isNum(s.bytesOut));
  if (playing.length < 2) return { available: false };
  const first = playing[0];
  const last = playing[playing.length - 1];
  const secs = Math.max(1, last.t - first.t);
  const accepted = isNum(last.inputsAccepted) ? last.inputsAccepted - first.inputsAccepted : null;
  const stale = isNum(last.inputsStale) ? last.inputsStale - first.inputsStale : null;
  return {
    available: true,
    seconds: secs,
    outKBps: r1((last.bytesOut - first.bytesOut) / 1024 / secs),
    outMbit: r2(((last.bytesOut - first.bytesOut) * 8) / 1e6 / secs),
    inMsgsPerSec: isNum(last.msgsIn) ? r1((last.msgsIn - first.msgsIn) / secs) : null,
    inputsAccepted: accepted,
    inputsStale: stale,
    staleRatio:
      accepted !== null && stale !== null && accepted + stale > 0 ? r2(stale / (accepted + stale)) : null,
    invalidMessages: isNum(last.invalid) ? last.invalid - first.invalid : null,
    kicks: isNum(last.kicks) ? last.kicks - first.kicks : null,
  };
}

/** Client telemetry of the members (already summarised by the match server). Opt-in: absence is "not measured", never zero. */
export function summariseClients(members, humansAtStart, evidence = 'real') {
  const rep = members.filter((m) => m.telemetry);
  if (!rep.length) return { reporting: 0, of: humansAtStart, available: false };
  const t = rep.map((m) => m.telemetry);
  const count = (key) => {
    const o = {};
    for (const x of t) o[x[key] ?? 'unknown'] = (o[x[key] ?? 'unknown'] ?? 0) + 1;
    return o;
  };
  // simulated network clients draw no frames and load no page: their frame rate and load time are "not measured", never 0
  const frames = evidence !== 'simulated';
  return {
    available: true,
    reporting: rep.length,
    of: humansAtStart,
    fps: {
      mean: frames ? stat(t.map((x) => x.fps)).mean : null,
      worstMean: frames ? min(t.map((x) => x.fps)) : null,
      worstMin: frames ? min(t.map((x) => x.fpsMin)) : null,
    },
    frameP95Ms: { worst: frames ? max(t.map((x) => x.frameP95Ms)) : null },
    rtt: {
      p50Ms: stat(t.map((x) => x.rttP50Ms)).mean,
      p95Ms: max(t.map((x) => x.rttP95Ms)),
      jitterMs: max(t.map((x) => x.jitterMs)),
    },
    loadMs: {
      mean: frames ? stat(t.map((x) => x.loadMs)).mean : null,
      worst: frames ? max(t.map((x) => x.loadMs)) : null,
    },
    errors: t.reduce((s, x) => s + (x.errors ?? 0), 0),
    devices: count('device'),
    browsers: count('browser'),
  };
}

/** All the verdict reasons of one test. */
export function judge(input, th) {
  const { match, server, traffic, clients, harness } = input;
  const reasons = [];
  const add = (level, code, message) => reasons.push({ level, code, message });
  const target = match.targetHumans;

  // ---- hard failures first: the server itself
  if (match.failure) add('FAIL', 'match_failed', `The match could not be run (${match.failure}).`);
  if (server.restartDetected) add('FAIL', 'server_restarted', 'The match server restarted during the test.');
  if (input.containerRestarts > 0)
    add('FAIL', 'container_restarted', 'A service container restarted during the test.');
  if (isNum(server.tick.droppedTicks) && server.tick.droppedTicks >= th.server.droppedTicksFail)
    add(
      'FAIL',
      'dropped_ticks',
      `${server.tick.droppedTicks} simulation ticks were dropped (limit ${th.server.droppedTicksFail}).`,
    );
  if (server.tick.longestBelowWarnSec >= th.server.sustainedOverloadSeconds)
    add(
      'FAIL',
      'sustained_tick_overload',
      `The tick rate stayed below ${th.server.tickHzWarn} Hz for ${server.tick.longestBelowWarnSec} s in a row.`,
    );
  if (isNum(server.tick.minHz) && server.tick.minHz < th.server.tickHzFail)
    add(
      'FAIL',
      'tick_rate',
      `The tick rate fell to ${server.tick.minHz} Hz (limit ${th.server.tickHzFail}).`,
    );
  const failIf = (value, limit, code, what, unit) => {
    if (isNum(value) && value >= limit)
      add('FAIL', code, `${what} reached ${value}${unit} (fail at ${limit}${unit}).`);
  };
  const warnIf = (value, limit, code, what, unit) => {
    if (isNum(value) && value >= limit)
      add('WARNING', code, `${what} reached ${value}${unit} (warning at ${limit}${unit}).`);
  };
  failIf(
    server.cpuPercent.p95,
    th.server.cpuFailPercent,
    'cpu',
    'Server CPU (95th percentile, of one core)',
    ' %',
  );
  warnIf(
    server.cpuPercent.p95,
    th.server.cpuWarnPercent,
    'cpu',
    'Server CPU (95th percentile, of one core)',
    ' %',
  );
  failIf(server.rssMb.max, th.server.rssFailMb, 'memory', 'Server memory', ' MB');
  warnIf(server.rssMb.max, th.server.rssWarnMb, 'memory', 'Server memory', ' MB');
  failIf(server.stepP99Ms.max, th.server.stepP99FailMs, 'step_time', 'Simulation step time (p99)', ' ms');
  warnIf(server.stepP99Ms.max, th.server.stepP99WarnMs, 'step_time', 'Simulation step time (p99)', ' ms');
  failIf(
    server.latenessP99Ms.max,
    th.server.latenessP99FailMs,
    'timer_lateness',
    'Tick timer lateness (p99)',
    ' ms',
  );
  warnIf(
    server.latenessP99Ms.max,
    th.server.latenessP99WarnMs,
    'timer_lateness',
    'Tick timer lateness (p99)',
    ' ms',
  );
  failIf(server.loopP99Ms.max, th.server.loopP99FailMs, 'event_loop', 'Event-loop delay (p99)', ' ms');
  warnIf(server.loopP99Ms.max, th.server.loopP99WarnMs, 'event_loop', 'Event-loop delay (p99)', ' ms');
  if (
    isNum(server.tick.droppedTicks) &&
    server.tick.droppedTicks >= th.server.droppedTicksWarn &&
    server.tick.droppedTicks < th.server.droppedTicksFail
  )
    add('WARNING', 'dropped_ticks', `${server.tick.droppedTicks} simulation tick(s) were dropped.`);
  if (
    isNum(server.tick.minHz) &&
    server.tick.minHz < th.server.tickHzWarn &&
    server.tick.minHz >= th.server.tickHzFail
  )
    add(
      'WARNING',
      'tick_rate',
      `The tick rate dipped to ${server.tick.minHz} Hz (warning below ${th.server.tickHzWarn}).`,
    );

  // ---- network and responsiveness
  if (traffic.available && isNum(traffic.staleRatio)) {
    if (traffic.staleRatio >= th.network.staleInputRatioFail)
      add(
        'FAIL',
        'stale_inputs',
        `${Math.round(traffic.staleRatio * 100)} % of the controls reached the server too late to count.`,
      );
    else if (traffic.staleRatio >= th.network.staleInputRatioWarn)
      add(
        'WARNING',
        'stale_inputs',
        `${Math.round(traffic.staleRatio * 100)} % of the controls reached the server late.`,
      );
  }
  if (clients.available) {
    warnIf(
      clients.rtt.p95Ms,
      th.network.rttP95WarnMs,
      'rtt',
      "A player's round-trip time (95th percentile)",
      ' ms',
    );
    failIf(
      clients.rtt.p95Ms,
      th.network.rttP95FailMs,
      'rtt',
      "A player's round-trip time (95th percentile)",
      ' ms',
    );
    warnIf(clients.rtt.jitterMs, th.network.jitterWarnMs, 'jitter', "A player's jitter", ' ms');
    if (isNum(clients.fps.worstMean) && clients.fps.worstMean < th.client.fpsFailBelow)
      add(
        'FAIL',
        'client_fps',
        `A device averaged ${clients.fps.worstMean} frames per second (fail below ${th.client.fpsFailBelow}).`,
      );
    else if (isNum(clients.fps.worstMean) && clients.fps.worstMean < th.client.fpsWarnBelow)
      add(
        'WARNING',
        'client_fps',
        `A device averaged ${clients.fps.worstMean} frames per second (warning below ${th.client.fpsWarnBelow}).`,
      );
    if (clients.errors >= th.client.errorsWarnAtLeast)
      add('WARNING', 'client_errors', `${clients.errors} error(s) were caught in the players' pages.`);
  }

  // ---- disconnections and reconnection
  if (match.drops > 0) {
    const ratio = match.reconnects / match.drops;
    if (ratio < th.network.reconnectSuccessFailBelow)
      add(
        'FAIL',
        'reconnection',
        `Only ${match.reconnects} of ${match.drops} dropped connections came back.`,
      );
    else if (match.reconnects < match.drops)
      add(
        'WARNING',
        'reconnection',
        `${match.drops - match.reconnects} of ${match.drops} dropped connections did not come back (a bot played the seat).`,
      );
    else add('WARNING', 'disconnections', `${match.drops} connection(s) dropped and all came back.`);
  }
  if (match.botTakeovers > 0)
    add(
      'WARNING',
      'bot_takeover',
      `A replacement bot played ${match.botTakeovers} seat(s) after a player's connection was lost.`,
    );

  // ---- consistency of the outcome
  const total = match.humansAtStart + match.botsAtStart;
  if (match.completed && isNum(match.resultRows) && match.resultRows !== total)
    add(
      'FAIL',
      'inconsistent_results',
      `The results table has ${match.resultRows} rows for ${total} fighters.`,
    );
  if (harness && harness.resultsIdentical === false)
    add('FAIL', 'inconsistent_results', 'The simulated clients did not all receive the same results.');
  if (harness && harness.joinFailures > 0)
    add('FAIL', 'harness_join_failures', `${harness.joinFailures} simulated client(s) could not join.`);

  // ---- incomplete: not what was asked for
  const incomplete = [];
  if (match.humansAtStart < target)
    incomplete.push({
      code: 'fewer_humans',
      message: `Only ${match.humansAtStart} humans were in the match; this test was for ${target}.`,
    });
  else if (match.peakConnectedHumans < target)
    incomplete.push({
      code: 'not_simultaneous',
      message: `At most ${match.peakConnectedHumans} humans were connected at the same time; this test was for ${target}.`,
    });
  if (!match.completed && !match.failure)
    incomplete.push({ code: 'not_completed', message: 'The match did not reach its end.' });
  if (match.completed && input.final && !match.returnedToLobby)
    incomplete.push({
      code: 'no_return_to_lobby',
      message: 'The room was not returned to the lobby after the match.',
    });
  if (match.completed && !input.final)
    incomplete.push({
      code: 'pending_lobby_return',
      message: 'Provisional: the room has not been returned to the lobby yet.',
    });
  if (server.samples === 0)
    incomplete.push({
      code: 'no_measurements',
      message: 'No server measurements were recorded during the match.',
    });

  // what the measurements say on their own
  const measured = reasons.some((r) => r.level === 'FAIL')
    ? 'FAIL'
    : reasons.some((r) => r.level === 'WARNING')
      ? 'WARNING'
      : 'PASS';
  // Fewer humans than the target: the capacity that was asked for was NOT tested, whatever else happened (the founder's rule). The verdict is
  // INCOMPLETE and every measured problem stays in the reasons and in `measured`, so nothing is hidden.
  const belowTarget = incomplete.some((i) => i.code === 'fewer_humans' || i.code === 'not_simultaneous');
  let verdict;
  if (belowTarget) verdict = 'INCOMPLETE';
  else if (measured === 'FAIL') verdict = 'FAIL';
  else if (incomplete.length) verdict = 'INCOMPLETE';
  else verdict = measured === 'WARNING' ? 'WARNING' : 'PASS';
  for (const i of incomplete) reasons.push({ level: 'INCOMPLETE', ...i });
  return { verdict, measured, reasons };
}

/** Advisory only: the founder picks the next stage; nothing escalates by itself. */
export function recommend({ verdict, preset, evidence, history }) {
  const i = LADDER.indexOf(preset);
  const same = i >= 0 ? preset : null;
  if (evidence === 'simulated')
    return {
      preset: same,
      reason:
        'Simulated clients cannot clear a real-human stage. Repeat this stage with real people before moving up.',
    };
  if (verdict === 'PASS') {
    if (i < 0)
      return {
        preset: null,
        reason: 'A custom test is not a step on the ladder; choose the next preset yourself.',
      };
    if (i === LADDER.length - 1)
      return {
        preset: null,
        reason:
          'The top of the ladder passed. Capacity beyond your laptop is a hosting decision, not a test.',
      };
    return {
      preset: LADDER[i + 1],
      reason: `${preset} passed with real people. The next stage is ${LADDER[i + 1]} (your choice; nothing starts by itself).`,
    };
  }
  if (verdict === 'WARNING')
    return {
      preset: same,
      reason: 'Passed with warnings. Read them, then repeat this stage or fix the cause before going up.',
    };
  if (verdict === 'FAIL')
    return { preset: same, reason: 'Failed. Do not go up: fix the cause and repeat this stage.' };
  const seen = (history ?? []).some(
    (h) => h.preset === preset && h.evidence === 'real' && h.verdict === 'PASS',
  );
  return {
    preset: same,
    reason: `Incomplete for this capacity. Repeat it with all ${seen ? '' : 'the '}intended humans connected and ready.`,
  };
}

export const UNAVAILABLE_NOTES = {
  rtt: 'Round-trip time, jitter, frame rate and device facts exist only for players who ticked "share performance details" (opt-in).',
  wan: "Your household internet bandwidth is not measured: the traffic shown is the game's own application traffic from the match server.",
  proof:
    "The server cannot see a phone's screen: responsiveness is judged from the server-side input counters and the optional telemetry.",
};

/** The report object. `input.members` are the session members (opaque ids; telemetry summaries). */
export function buildReport(input, thresholds) {
  const { id, session, match, samples, harness } = input;
  const th = thresholds;
  const t0 = Date.parse(match.startedAt) / 1000;
  const t1 = (match.endedAt ? Date.parse(match.endedAt) : Date.now()) / 1000;
  const window = samples.filter((s) => s.t >= t0 - 2 && s.t <= t1 + 2);
  const server = summariseServer(window, th);
  const traffic = summariseTraffic(window);
  const clients = summariseClients(input.members ?? [], match.humansAtStart, match.evidence);
  const evidence = match.evidence;
  const j = judge({ ...input, server, traffic, clients, match, session }, th);
  const unavailable = [];
  if (!clients.available) unavailable.push(UNAVAILABLE_NOTES.rtt);
  else if (clients.reporting < match.humansAtStart)
    unavailable.push(
      `Only ${clients.reporting} of ${match.humansAtStart} players shared performance details.`,
    );
  unavailable.push(UNAVAILABLE_NOTES.wan, UNAVAILABLE_NOTES.proof);
  if (!traffic.available) unavailable.push('Server traffic counters were not recorded for this match.');
  if (!input.docker || !input.docker.length)
    unavailable.push('Container CPU and memory (docker stats) were not recorded.');
  const limitations = [];
  if (evidence === 'simulated')
    limitations.push(
      'SIMULATED: the humans were headless network clients written for load testing, not people on phones. This is not real-human or physical-device acceptance.',
    );
  limitations.push(
    input.hosting === 'hosted'
      ? 'One hosted machine: this measures that server and the network path the clients used. A different place, provider size or crowd of phones can behave differently.'
      : 'One laptop, one home connection, one Cloudflare quick tunnel: this measures this setup, not a hosted server.',
  );
  const docker = summariseDocker(input.docker ?? []);
  const rec = recommend({ verdict: j.verdict, preset: session.preset, evidence, history: input.history });
  return {
    schema: REPORT_SCHEMA,
    id,
    generatedAt: input.generatedAt,
    final: input.final === true,
    evidence,
    realHumanAcceptance: evidence === 'real' && j.verdict === 'PASS',
    verdict: j.verdict,
    measured: j.measured,
    reasons: j.reasons,
    build: input.build ?? { commit: null, version: null },
    capacity: {
      preset: session.preset,
      label: session.label,
      targetHumans: match.targetHumans,
      targetBots: session.bots,
      totalSeats: match.targetHumans + session.bots,
    },
    actual: {
      humansAtStart: match.humansAtStart,
      botsAtStart: match.botsAtStart,
      peakSimultaneousHumans: match.peakConnectedHumans,
      connectedAtEnd: match.connectedAtEnd,
      belowTarget: match.belowTarget,
      startedWithOverride: match.startOverride,
    },
    match: {
      n: match.n,
      startedAt: match.startedAt,
      endedAt: match.endedAt,
      wallSeconds: match.endedAt
        ? Math.round((Date.parse(match.endedAt) - Date.parse(match.startedAt)) / 1000)
        : null,
      simulatedSeconds: isNum(match.endTick) ? r1(match.endTick / 60) : null,
      mode: match.mode,
      arena: match.arena,
      arenaWasRandom: match.arenaWasRandom,
      configuredDurationSec: match.durationSec,
      difficulty: match.difficulty,
      completed: match.completed,
      resultRows: match.resultRows,
      returnedToLobby: match.returnedToLobby,
      failure: match.failure,
    },
    server,
    docker,
    network: {
      traffic,
      disconnections: {
        drops: match.drops,
        reconnects: match.reconnects,
        reconnectSuccess: match.drops > 0 ? r2(match.reconnects / match.drops) : null,
        botTakeovers: match.botTakeovers,
      },
      clientMeasured: clients.available ? { rtt: clients.rtt } : null,
    },
    clients,
    errors: {
      matchServerFailures: match.failure ? 1 : 0,
      containerRestarts: input.containerRestarts ?? 0,
      edgeServerErrors: input.edge?.serverErrors ?? null,
      edgeRefused: input.edge?.refused ?? null,
    },
    harness: harness ?? null,
    unavailable,
    knownLimitations: limitations,
    recommendedNext: rec,
    thresholds: th,
  };
}

function summariseDocker(rows) {
  if (!rows.length) return null;
  const out = {};
  for (const name of ['rumble', 'platform', 'db', 'edge']) {
    const v = rows.map((r) => r[name]).filter(Boolean);
    if (!v.length) continue;
    out[name] = {
      cpuPercent: stat(v.map((x) => x.cpuPercent)),
      memMb: stat(v.map((x) => x.memMb)),
      memLimitMb: v[v.length - 1].memLimitMb ?? null,
    };
  }
  return out;
}

const n = (v, unit = '') => (isNum(v) ? `${v}${unit}` : 'not available');

export function renderMarkdown(r) {
  const L = [];
  L.push(`# ${r.capacity.label}: ${r.verdict}${r.evidence === 'simulated' ? ' (SIMULATED)' : ''}`);
  if (r.verdict === 'INCOMPLETE' && r.measured && r.measured !== 'PASS')
    L.push(
      '',
      `> The measurements alone say **${r.measured}** (see the reasons), but fewer humans than the target took part, so this capacity was not tested.`,
    );
  L.push('');
  L.push(`- Test id: \`${r.id}\`${r.final ? '' : ' (provisional: not final)'}`);
  L.push(`- Date: ${r.match.startedAt} · match ${r.match.n} · ${r.match.wallSeconds ?? '?'} s of play`);
  L.push(
    `- Build: commit ${r.build.commit ?? 'unknown'}${r.build.dirty ? ' (uncommitted changes)' : ''}, ${r.build.version ?? 'version unknown'}`,
  );
  L.push(
    `- Evidence: **${r.evidence === 'real' ? 'real people on their own devices (as declared by the test host)' : 'SIMULATED network clients: not real-human acceptance'}**`,
  );
  L.push('');
  L.push('## Capacity');
  L.push(
    `- Selected: ${r.capacity.targetHumans} humans + ${r.capacity.targetBots} bots (${r.capacity.totalSeats} fighters)`,
  );
  L.push(
    `- Actually started with: **${r.actual.humansAtStart} humans + ${r.actual.botsAtStart} bots**${r.actual.belowTarget ? ' (BELOW the target)' : ''}`,
  );
  L.push(
    `- Most humans connected at once: ${r.actual.peakSimultaneousHumans}; connected at the end: ${n(r.actual.connectedAtEnd)}`,
  );
  L.push(
    `- Mode ${r.match.mode}, stage ${r.match.arena}${r.match.arenaWasRandom ? ' (drawn at random)' : ''}, ${r.match.configuredDurationSec} s, bots ${r.match.difficulty}`,
  );
  L.push('');
  L.push('## Why this verdict');
  if (!r.reasons.length)
    L.push(
      '- Every measured value stayed inside its limit; the match completed and the room returned to the lobby.',
    );
  for (const x of r.reasons) L.push(`- **${x.level}**: ${x.message}`);
  L.push('');
  L.push('## Server');
  const s = r.server;
  L.push(
    `- CPU (one core): mean ${n(s.cpuPercent.mean, ' %')}, p95 ${n(s.cpuPercent.p95, ' %')}, max ${n(s.cpuPercent.max, ' %')}`,
  );
  L.push(`- Memory: mean ${n(s.rssMb.mean, ' MB')}, max ${n(s.rssMb.max, ' MB')}`);
  L.push(
    `- Tick rate (target 60 Hz): mean ${n(s.tick.meanHz, ' Hz')}, lowest ${n(s.tick.minHz, ' Hz')}; dropped ticks ${n(s.tick.droppedTicks)}; longest stretch below ${r.thresholds.server.tickHzWarn} Hz: ${s.tick.longestBelowWarnSec} s`,
  );
  L.push(
    `- Simulation step p99: max ${n(s.stepP99Ms.max, ' ms')} (budget 16.7 ms) · timer lateness p99 max ${n(s.latenessP99Ms.max, ' ms')} · event-loop p99 max ${n(s.loopP99Ms.max, ' ms')}`,
  );
  if (r.docker)
    for (const [name, d] of Object.entries(r.docker))
      L.push(
        `- Container ${name}: CPU mean ${n(d.cpuPercent.mean, ' %')}, max ${n(d.cpuPercent.max, ' %')}; memory max ${n(d.memMb.max, ' MB')}${d.memLimitMb ? ` of ${d.memLimitMb} MB` : ''}`,
      );
  L.push('');
  L.push('## Network (application traffic from the match server)');
  const t = r.network.traffic;
  if (t.available) {
    L.push(`- Out: ${t.outKBps} KB/s (${t.outMbit} Mbit/s) · in: ${n(t.inMsgsPerSec, ' messages/s')}`);
    L.push(
      `- Controls: ${n(t.inputsAccepted)} accepted, ${n(t.inputsStale)} late (${isNum(t.staleRatio) ? Math.round(t.staleRatio * 100) : 'n/a'} %); invalid messages ${n(t.invalidMessages)}`,
    );
  } else L.push('- Traffic counters not available.');
  const d = r.network.disconnections;
  L.push(
    `- Disconnections: ${d.drops}; reconnected: ${d.reconnects}${d.reconnectSuccess === null ? '' : ` (${Math.round(d.reconnectSuccess * 100)} %)`}; replacement bots took over ${d.botTakeovers} time(s)`,
  );
  if (r.clients.available) {
    L.push(
      `- Round trip (players who shared details): median ${n(r.clients.rtt.p50Ms, ' ms')}, worst 95th percentile ${n(r.clients.rtt.p95Ms, ' ms')}, worst jitter ${n(r.clients.rtt.jitterMs, ' ms')}`,
    );
    L.push(
      `- Devices (${r.clients.reporting} of ${r.clients.of} reporting): average frame rate ${n(r.clients.fps.mean, ' fps')}, lowest device ${n(r.clients.fps.worstMean, ' fps')}; page errors ${r.clients.errors}; load time worst ${n(r.clients.loadMs.worst, ' ms')}; ${JSON.stringify(r.clients.devices)} ${JSON.stringify(r.clients.browsers)}`,
    );
  } else L.push('- Round trip, jitter, frame rate: not available (no player shared performance details).');
  L.push('');
  L.push('## Completion');
  L.push(
    `- Match completed: ${r.match.completed ? 'yes' : 'no'}${r.match.failure ? ` (failure: ${r.match.failure})` : ''}; results rows ${n(r.match.resultRows)}; returned to the lobby: ${r.match.returnedToLobby ? 'yes' : 'no'}`,
  );
  L.push(
    `- Errors: containers restarted ${r.errors.containerRestarts}; edge server errors ${n(r.errors.edgeServerErrors)}`,
  );
  if (r.harness)
    L.push(
      `- Harness: ${r.harness.clients ?? '?'} simulated clients, joined ${r.harness.joined ?? '?'}, results identical ${r.harness.resultsIdentical}`,
    );
  L.push('');
  L.push('## Known limitations');
  for (const x of r.knownLimitations) L.push(`- ${x}`);
  L.push('');
  L.push('## Not measured');
  for (const x of r.unavailable) L.push(`- ${x}`);
  L.push('');
  L.push('## Recommended next stage (advice only; you choose)');
  L.push(`- ${r.recommendedNext.preset ? `${r.recommendedNext.preset}: ` : ''}${r.recommendedNext.reason}`);
  L.push('');
  return L.join('\n');
}

export const CSV_COLUMNS = [
  'id',
  'date',
  'evidence',
  'verdict',
  'final',
  'preset',
  'targetHumans',
  'humansAtStart',
  'peakHumans',
  'botsAtStart',
  'mode',
  'arena',
  'cpuMean',
  'cpuP95',
  'rssMaxMb',
  'tickHzMean',
  'tickHzMin',
  'droppedTicks',
  'stepP99MaxMs',
  'outKBps',
  'staleRatio',
  'drops',
  'reconnects',
  'rttP50',
  'rttP95',
  'fpsMean',
  'completed',
  'returnedToLobby',
  'commit',
];

const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The one row a report contributes to the comparison table (also the summary the panel lists). */
export function summaryRow(r) {
  return {
    id: r.id,
    date: r.match.startedAt,
    evidence: r.evidence,
    verdict: r.verdict,
    final: r.final,
    preset: r.capacity.preset,
    label: r.capacity.label,
    targetHumans: r.capacity.targetHumans,
    humansAtStart: r.actual.humansAtStart,
    peakHumans: r.actual.peakSimultaneousHumans,
    botsAtStart: r.actual.botsAtStart,
    mode: r.match.mode,
    arena: r.match.arena,
    cpuMean: r.server.cpuPercent.mean,
    cpuP95: r.server.cpuPercent.p95,
    rssMaxMb: r.server.rssMb.max,
    tickHzMean: r.server.tick.meanHz,
    tickHzMin: r.server.tick.minHz,
    droppedTicks: r.server.tick.droppedTicks,
    stepP99MaxMs: r.server.stepP99Ms.max,
    outKBps: r.network.traffic.available ? r.network.traffic.outKBps : null,
    staleRatio: r.network.traffic.available ? r.network.traffic.staleRatio : null,
    drops: r.network.disconnections.drops,
    reconnects: r.network.disconnections.reconnects,
    rttP50: r.clients.available ? r.clients.rtt.p50Ms : null,
    rttP95: r.clients.available ? r.clients.rtt.p95Ms : null,
    fpsMean: r.clients.available ? r.clients.fps.mean : null,
    completed: r.match.completed,
    returnedToLobby: r.match.returnedToLobby,
    commit: r.build.commit,
  };
}

export function renderCsv(rows) {
  const lines = [CSV_COLUMNS.join(',')];
  for (const r of rows) lines.push(CSV_COLUMNS.map((c) => csvCell(r[c])).join(','));
  return `${lines.join('\n')}\n`;
}

/** Test ids are folder names: date-time-preset-m<n>, letters, digits and hyphens only. */
export function testId(startedAtIso, preset, n) {
  const d = startedAtIso
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')
    .replace('T', '-')
    .replace('Z', '');
  return `${d}-${
    String(preset)
      .replace(/[^a-z0-9]/gi, '')
      .toLowerCase() || 'test'
  }-m${n}`;
}
export const isTestId = (s) =>
  typeof s === 'string' && /^[0-9]{8}-[0-9]{6}-[a-z0-9]{1,24}-m[0-9]{1,4}$/.test(s);
