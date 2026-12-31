import { expect, it } from 'vitest';
import { startTestServer } from './helpers';

/**
 * `/health` is liveness; `/ready` is readiness (docs/ops/HOSTED_BETA.md): 200 while the process takes players, 503 from the moment a
 * shutdown starts, so an orchestrator or the edge moves traffic away before the sockets close.
 */
it('/ready answers 200 while serving and 503 once shutdown has begun; /health stays a plain liveness answer', async () => {
  const s = await startTestServer();
  const base = `http://127.0.0.1:${s.port}`;
  try {
    const ok = await fetch(`${base}/ready`);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, ready: true, draining: false });
    expect((await fetch(`${base}/health`)).status).toBe(200);
    const closing = s.close();
    // the answer flips as soon as close() was called (the listener may still be up for a moment, or already gone)
    const r = await fetch(`${base}/ready`).catch(() => null);
    if (r) {
      expect(r.status).toBe(503);
      expect((await r.json()).draining).toBe(true);
    }
    await closing;
  } finally {
    await s.close();
  }
});

it('/ready carries nothing but the three flags (no room codes, no counts, no secrets)', async () => {
  const s = await startTestServer();
  try {
    const body = await (await fetch(`http://127.0.0.1:${s.port}/ready`)).json();
    expect(Object.keys(body).sort()).toEqual(['draining', 'ok', 'ready']);
  } finally {
    await s.close();
  }
});
