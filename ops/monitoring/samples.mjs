// One flat, persistent sample from the two /metrics snapshots (docs/ops/HOSTED_MONITORING.md). Pure: unit-tested in tests/ops/hosted.test.ts.
// No player name, room code, address or token exists in the snapshots, so none can be in a sample.
export function sampleOf(at, rumble, platform) {
  const rooms = rumble?.rooms ?? [];
  const sum = (f) => rooms.reduce((n, r) => n + (f(r) || 0), 0);
  const limits = rumble?.limits ?? {};
  return {
    at,
    uptimeSec: rumble?.process?.uptimeSec ?? null,
    cpuPct: rumble?.process?.cpuPercentSinceLastRead ?? null,
    rssMb: rumble ? Math.round(rumble.process.memoryUsage.rss / 1e6) : null,
    loopP99Ms: rumble?.process?.eventLoopDelayMs?.p99 ?? null,
    rooms: rooms.length,
    playingRooms: rooms.filter((r) => r.phase === 'playing').length,
    humans: sum((r) => r.humans),
    connectedHumans: sum((r) => r.connectedHumans),
    stepP99MsMax: Math.max(0, ...rooms.map((r) => r.ticks?.stepMs?.p99 ?? 0)),
    latenessP99MsMax: Math.max(0, ...rooms.map((r) => r.ticks?.timerLatenessMs?.p99 ?? 0)),
    droppedTicks: sum((r) => r.ticks?.dropped),
    drops: sum((r) => r.net?.drops),
    reconnections: sum((r) => r.net?.reconnections),
    botTakeovers: sum((r) => r.net?.botTakeovers),
    kicks: sum((r) => r.net?.kicks),
    invalidMessages: sum((r) => r.net?.invalidMessages),
    matchesStarted: sum((r) => r.matches?.started),
    matchesFinished: sum((r) => r.matches?.finished),
    refused: limits.refused ?? null,
    platform: platform
      ? {
          rssMb: platform.process?.rssMb ?? null,
          requests: platform.requests?.total ?? null,
          errors5xx: platform.requests?.errors5xx ?? null,
          rateLimited: platform.requests?.rateLimited ?? null,
          p95Ms: platform.latencyMs?.p95 ?? null,
          dbWaiting: platform.db?.waiting ?? null,
        }
      : null,
  };
}
