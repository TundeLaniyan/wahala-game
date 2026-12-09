/**
 * The founder's TESTER LIST for the Control Centre (docs/ops/CONTROL_CENTRE.md): pure functions over the data of
 * `ops/beta/tunnel-state/testers.json` (email -> { token, added, n, invite }) and the invite-code list. No I/O here; the Control Centre reads
 * and writes the files. Addresses, links and codes are returned to the founder's own panel only: nothing in this file logs or exports them.
 *
 * Each tester has: a private link token (the access gate), their own invite code (so one code is never shared and can be revoked alone) and a
 * stable number `n` (`t<n>`), the only name the edge log and the status board use for them.
 */
import { newInviteCode, newToken, parseEmails, testerLink } from './lib.mjs';

export const labelOf = (n) => `t${n}`;

/** Gives every tester a number and an invite code; the invite list gains the codes it lacks. Pure: returns new objects. */
export function normalise(testers, invites, bytes) {
  const out = {};
  const codes = [...invites];
  let max = Math.max(0, ...Object.values(testers).map((t) => (Number.isInteger(t.n) ? t.n : 0)));
  let changed = false;
  for (const [email, t] of Object.entries(testers)) {
    const next = { ...t };
    if (!Number.isInteger(next.n)) {
      next.n = ++max;
      changed = true;
    }
    if (!next.invite || !codes.includes(next.invite)) {
      next.invite = newInviteCode(bytes);
      codes.push(next.invite);
      changed = true;
    }
    out[email] = next;
  }
  return { testers: out, invites: codes, changed };
}

/** Adds addresses. Returns the new data and what happened to each input. */
export function addEmails(testers, invites, text, now = new Date(), bytes) {
  const { good, bad } = parseEmails(text);
  const added = [];
  const already = [];
  const next = { ...testers };
  for (const e of good) {
    if (next[e]) already.push(e);
    else {
      next[e] = { token: newToken(bytes), added: now.toISOString() };
      added.push(e);
    }
  }
  const n = normalise(next, invites, bytes);
  return { testers: n.testers, invites: n.invites, added, already, bad };
}

/**
 * Removes one tester by id (`t3`). Their private link and their invite code stop working. An invite-only test must never be left without a
 * valid code (the account service refuses an empty list), so when the removed code was the last one a spare is made.
 */
export function removeById(testers, invites, id, bytes) {
  const entry = Object.entries(testers).find(([, t]) => labelOf(t.n) === id);
  if (!entry) return null;
  const [email, t] = entry;
  const rest = { ...testers };
  delete rest[email];
  let codes = invites.filter((c) => c !== t.invite);
  if (codes.length === 0) codes = [newInviteCode(bytes)];
  return {
    testers: rest,
    invites: codes,
    removedEmail: email,
    inviteChanged: codes.length !== invites.length,
  };
}

/** The furthest step the edge log proves for one tester. */
export function onboardingStatus(row) {
  if (!row) return { status: 'invited', lastSeen: null };
  const status =
    row.connections > 0
      ? 'connected'
      : row.joinedTest > 0
        ? 'joined'
        : row.signedIn > 0
          ? 'signed_in'
          : row.entered > 0
            ? 'entered'
            : 'invited';
  return { status, lastSeen: row.lastAt ?? null };
}

/**
 * The list the panel shows. `cloudflareN` = the numbers that were in Cloudflare's list when the tunnel opened (null when the email check is off);
 * anybody else cannot pass Cloudflare until the next start.
 */
export function listTesters(testers, byTester, cloudflareN) {
  const rows = Object.entries(testers)
    .map(([email, t]) => {
      const s = onboardingStatus(byTester?.[labelOf(t.n)]);
      return {
        id: labelOf(t.n),
        email,
        addedAt: t.added ?? null,
        status: s.status,
        lastSeen: s.lastSeen,
        inCloudflareList: cloudflareN === null ? true : cloudflareN.includes(t.n),
        hasInviteCode: Boolean(t.invite),
      };
    })
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  const counts = { total: rows.length, invited: 0, entered: 0, signed_in: 0, joined: 0, connected: 0 };
  for (const r of rows) counts[r.status]++;
  return { testers: rows, counts, cloudflareListStale: rows.some((r) => !r.inCloudflareList) };
}

/** The message the founder pastes to one person (never written to a file or log). */
export function invitationText({ link, inviteCode, cloudflare }) {
  return [
    'You are invited to a private WAHALA! multiplayer test.',
    '',
    cloudflare
      ? '1. Open this private link. Cloudflare asks for your email: use the address I invited, then type the one-time code it emails you.'
      : '1. Open this private link:',
    `   ${link}`,
    '2. In the game, choose the private test / invite option and type your invite code:',
    `   ${inviteCode}`,
    '3. Pick a nickname, tick "Join the test session", and wait in the lobby until I start the match.',
    '',
    'The link and the code are only for you: please do not share them. The address stops working when the test ends.',
    'Optional: you can tick "share performance details" to send frame-rate and ping numbers (no personal data) to help me judge the test.',
  ].join('\n');
}

export function invitationFor(testers, id, url, emailCheck) {
  const entry = Object.values(testers).find((t) => labelOf(t.n) === id);
  if (!entry || !url) return null;
  const link = testerLink(url, entry.token);
  return {
    link,
    inviteCode: entry.invite,
    text: invitationText({ link, inviteCode: entry.invite, cloudflare: emailCheck }),
  };
}
