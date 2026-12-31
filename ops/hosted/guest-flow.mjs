#!/usr/bin/env node
/**
 * The guest journey of a hosted beta, over the real public address and real TLS (docs/ops/HOSTED_GUEST_ACCESS.md). It plays the browser's part
 * with the SAME client library the game uses, so it proves the server side of "open the site, pick a nickname, join, play":
 *
 *   guest-flow.mjs flow    --url https://host[:port] [--invite CODE] [--expect-open true|false]
 *       guest account (nickname only) -> is a test open -> ticket for it -> WebSocket join over wss:// -> the connection is cut by force
 *       -> a fresh ticket -> join again. (Reconnection of a seat INSIDE a running match is proven by the Control Centre's simulated run, validate-hosted.sh.) Also proves what a guest can NOT do: no ticket of their own, no join without a ticket.
 *   guest-flow.mjs quick   --url https://host[:port] [--invite CODE] [--expect open|paused|off] [--join true|false]
 *       Quick Match (docs/ops/HOSTED_QUICK_MATCH.md): a guest, with NO test room opened by anybody, sees the casual match, gets a ticket for it and joins
 *       it over wss://. --expect paused|off proves the state while an organised test is open (no ticket, 409) / Quick Match is switched off (404).
 *   guest-flow.mjs signup  --url URL --out FILE [--invite CODE]     create a guest and keep its tokens (to prove they survive a restart)
 *   guest-flow.mjs refresh --url URL --in FILE                      use the kept refresh token after a restart
 *
 * Runs in the driver image (wahala-validate-driver:local, which has the SDK): `node /repo/ops/hosted/guest-flow.mjs ...` with
 * NODE_EXTRA_CA_CERTS pointing at the certificate for a rehearsal. Prints PASS / FAIL lines; exit 0 only if nothing failed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import net from 'node:net';

const require = createRequire('/repo/server/package.json');
const a = process.argv.slice(2);
const mode = a[0];
const opt = (k, d) => (a.includes(k) ? a[a.indexOf(k) + 1] : d);
const url = (opt('--url', '') ?? '').replace(/\/+$/, '');
const invite = opt('--invite');
let failed = 0;
const row = (ok, name, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(method, path, { token, body } = {}) {
  const r = await fetch(url + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  let json = null;
  try {
    json = await r.json();
  } catch {
    /* no body */
  }
  return { status: r.status, json };
}
const guest = (nickname) =>
  api('POST', '/v1/auth/guest', { body: { nickname, ...(invite ? { inviteCode: invite } : {}) } });

async function signup() {
  const g = await guest(`Ada${randomBytes(2).toString('hex')}`);
  row(g.status === 201, 'a guest account is created with a nickname only', `status ${g.status}`);
  if (g.status === 201 && opt('--out'))
    writeFileSync(
      opt('--out'),
      JSON.stringify({
        refresh: g.json.tokens.refreshToken,
        id: g.json.profile?.id ?? g.json.player?.id ?? null,
      }),
      { mode: 0o600 },
    );
}

async function refresh() {
  const kept = JSON.parse(readFileSync(opt('--in'), 'utf8'));
  const r = await api('POST', '/v1/auth/refresh', { body: { refreshToken: kept.refresh } });
  row(
    r.status === 200 && !!r.json?.tokens?.accessToken,
    'the guest session created before the restart still refreshes',
    `status ${r.status}`,
  );
  if (r.status === 200) {
    const me = await api('GET', '/v1/me', { token: r.json.tokens.accessToken });
    row(me.status === 200, 'and the account is still there', `status ${me.status}`);
  }
}

async function flow() {
  const { Client } = require('@colyseus/sdk');
  const expectOpen = (opt('--expect-open', 'true') ?? 'true') === 'true';
  const g = await guest(`Tola${randomBytes(2).toString('hex')}`);
  if (g.status !== 201) {
    row(
      false,
      'a guest account is created with a nickname only',
      `status ${g.status} ${g.json?.error?.code ?? ''}`,
    );
    return;
  }
  row(true, 'a guest account is created with a nickname only (no email, no password)');
  const token = g.json.tokens.accessToken;
  const st = await api('GET', '/v1/test-session', { token });
  row(
    st.status === 200 && st.json?.open === expectOpen,
    `the page can tell whether a test is open (expected ${expectOpen})`,
    JSON.stringify(st.json),
  );
  if (!expectOpen) {
    const none = await api('POST', '/v1/test-session/ticket', { token, body: {} });
    row(none.status === 404, 'with no test open there is no ticket (404)', `status ${none.status}`);
    return;
  }
  // what a guest must NOT be able to do on a hosted beta
  const party = await api('POST', '/v1/parties', { token, body: {} });
  if (party.status === 201 || party.status === 200) {
    const own = await api('POST', `/v1/parties/${party.json.party.id}/match/ticket`, { token, body: {} });
    row(
      own.status === 403,
      'a guest cannot get a ticket for a room of their own (only the test room)',
      `status ${own.status}`,
    );
  } else
    row(
      true,
      'a guest cannot get a ticket for a room of their own',
      `party creation answered ${party.status}`,
    );

  const t = await api('POST', '/v1/test-session/ticket', { token, body: {} });
  row(
    t.status === 201 && /^[A-Za-z0-9]{6}$/.test(t.json?.roomCode ?? ''),
    'a ticket for the open test room is issued',
    `status ${t.status}`,
  );
  if (t.status !== 201) return;

  // A browser tab cannot be cut from outside, so the game connection goes through a transparent TCP relay on this machine (TLS passes through it
  // untouched, the certificate still matches the host name); destroying the relay's sockets is a network cut: no close handshake.
  const u = new URL(url);
  const live = new Set();
  const relay = net.createServer((c) => {
    const up = net.connect(Number(u.port || 443), u.hostname);
    live.add(c).add(up);
    c.pipe(up).pipe(c);
    for (const s of [c, up])
      s.on('error', () => {}).on('close', () => (live.delete(c), live.delete(up), c.destroy(), up.destroy()));
  });
  await new Promise((r) => relay.listen(0, '127.0.0.1', r));
  const sdk = new Client(`https://${u.hostname}:${relay.address().port}`);
  let refused = null;
  try {
    const r = await sdk.joinById(t.json.roomCode, {
      name: 'NoTicket',
      characterId: 'streetBaller',
      gid: randomBytes(16).toString('base64url'),
    });
    r.leave();
  } catch (e) {
    refused = e;
  }
  row(refused !== null, 'joining the room WITHOUT a ticket is refused (a leaked room code is useless)');

  let room;
  try {
    room = await sdk.joinById(t.json.roomCode, {
      ticket: t.json.ticket,
      name: 'Tola',
      characterId: 'streetBaller',
      gid: randomBytes(16).toString('base64url'),
    });
    row(
      true,
      'the WebSocket join over wss:// with the ticket works',
      `session ${String(room.sessionId).slice(0, 3)}...`,
    );
  } catch (e) {
    row(false, 'the WebSocket join over wss:// with the ticket works', String(e?.message ?? e).slice(0, 120));
    return;
  }
  room.reconnection.maxRetries = 0; // in the lobby a seat is not held (only a running match holds it 30 s): a cut means "start again"
  let dropped = false;
  room.onDrop(() => (dropped = true));
  room.onLeave(() => (dropped = true));
  await sleep(1500);
  for (const s of live) s.destroy(); // a network cut: no close handshake
  for (let i = 0; i < 50 && !dropped; i++) await sleep(100);
  row(dropped, 'a cut connection is noticed as a drop (no close handshake)');
  // the player taps "play again": a new ticket and the same room
  const t2 = await api('POST', '/v1/test-session/ticket', { token, body: {} });
  row(t2.status === 201, 'the same guest gets a fresh ticket after the cut', `status ${t2.status}`);
  if (t2.status === 201) {
    try {
      const again = await sdk.joinById(t2.json.roomCode, {
        ticket: t2.json.ticket,
        name: 'Tola',
        characterId: 'streetBaller',
        gid: randomBytes(16).toString('base64url'),
      });
      row(true, 'and joins the room again over wss://');
      await sleep(500);
      await again.leave();
    } catch (e) {
      row(false, 'and joins the room again over wss://', String(e?.message ?? e).slice(0, 120));
    }
  }
  relay.close();
  for (const s of live) s.destroy();
}

/** quick: the always-on casual match, as a brand-new guest meets it. */
async function quick() {
  const { Client } = require('@colyseus/sdk');
  const expect = opt('--expect', 'open');
  const g = await guest(`Quick${randomBytes(2).toString('hex')}`);
  if (g.status !== 201)
    return row(false, 'a guest account is created with a nickname only', `status ${g.status}`);
  const token = g.json.tokens.accessToken;
  // the match server announces its lobby every few seconds: give a fresh stack up to 40 s
  let st = null;
  for (let i = 0; i < 40; i++) {
    st = await api('GET', '/v1/quick-match', { token });
    if (st.status === 200 && st.json?.state === expect) break;
    await sleep(1000);
  }
  row(
    st?.status === 200 ? st.json?.state === expect : expect === 'off' && st?.status === 404,
    `Quick Match reports "${expect}" without anybody opening a test`,
    JSON.stringify(st?.json),
  );
  row(
    typeof st?.json?.xpAwarded === 'boolean' && !('roomCode' in (st?.json ?? {})) && !('code' in (st?.json ?? {})),
    'the status never carries a room code and says whether this server pays Career XP',
  );
  const t = await api('POST', '/v1/quick-match/ticket', { token, body: {} });
  if (expect !== 'open') {
    row(
      t.status === (expect === 'off' ? 404 : 409),
      `no ticket while Quick Match is ${expect}`,
      `status ${t.status}`,
    );
    return;
  }
  row(
    t.status === 201 && /^[A-Za-z0-9]{6}$/.test(t.json?.roomCode ?? ''),
    'a ticket for the casual room is issued',
    `status ${t.status}`,
  );
  const again = await api('POST', '/v1/quick-match/ticket', { token, body: {} });
  row(again.status === 429, 'asking again at once is rate limited (429)', `status ${again.status}`);
  const party = await api('POST', '/v1/parties', { token, body: {} });
  if (party.status === 201 || party.status === 200) {
    const own = await api('POST', `/v1/parties/${party.json.party.id}/match/ticket`, { token, body: {} });
    row(
      own.status === 403,
      'a guest still cannot get a ticket for a room of their own',
      `status ${own.status}`,
    );
  }
  if (t.status !== 201 || opt('--join', 'true') !== 'true') return;
  const sdk = new Client(url);
  let refused = null;
  try {
    (
      await sdk.joinById(t.json.roomCode, {
        name: 'NoTicket',
        characterId: 'streetBaller',
        gid: randomBytes(16).toString('base64url'),
      })
    ).leave();
  } catch (e) {
    refused = e;
  }
  row(refused !== null, 'joining the casual room WITHOUT a ticket is refused');
  try {
    const room = await sdk.joinById(t.json.roomCode, {
      ticket: t.json.ticket,
      name: 'Quick',
      characterId: 'streetBaller',
      gid: randomBytes(16).toString('base64url'),
    });
    row(true, 'the WebSocket join over wss:// with the Quick Match ticket works');
    await sleep(1000);
    await room.leave();
  } catch (e) {
    row(
      false,
      'the WebSocket join over wss:// with the Quick Match ticket works',
      String(e?.message ?? e).slice(0, 120),
    );
  }
}

/** admit --expect open|code --invite GOOD: who can create a guest account right now. */
async function admit() {
  const expect = opt('--expect', 'code');
  const noCode = await api('POST', '/v1/auth/guest', {
    body: { nickname: `Walk${randomBytes(2).toString('hex')}` },
  });
  const wrong = await api('POST', '/v1/auth/guest', {
    body: { nickname: `Wrong${randomBytes(2).toString('hex')}`, inviteCode: 'wb-0000000000000000' },
  });
  if (expect === 'open') {
    row(noCode.status === 201, 'OPEN: a nickname alone creates a guest', `status ${noCode.status}`);
  } else {
    row(noCode.status === 403, 'CODE: no code means no account (403)', `status ${noCode.status}`);
    row(wrong.status === 403, 'CODE: a wrong code means no account (403)', `status ${wrong.status}`);
    const good = invite ? await guest(`Good${randomBytes(2).toString('hex')}`) : null;
    if (good) row(good.status === 201, 'CODE: the right code creates a guest', `status ${good.status}`);
  }
}

if (!/^https:\/\/[^/]+$/.test(url) || !['flow', 'quick', 'signup', 'refresh', 'admit'].includes(mode ?? '')) {
  console.error('usage: guest-flow.mjs flow|quick|signup|refresh|admit --url https://host[:port] ...');
  process.exit(2);
}
await { flow, quick, signup, refresh, admit }[mode]();
console.log(failed === 0 ? 'GUEST FLOW: all passed' : `GUEST FLOW: ${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
