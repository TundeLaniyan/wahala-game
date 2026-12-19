/**
 * Authentication building blocks of the hosted Control Centre's HTTPS entry (docs/ops/HOSTED_ADMIN_ACCESS.md). Pure and dependency-free
 * (Node's own crypto only), so each piece is unit-tested (tests/ops/admin-gate.test.ts):
 *
 *   * passwords: ALWAYS generated here (100 bits, never chosen by a person, never a shared or default one) and stored only as an scrypt hash;
 *   * TOTP (RFC 6238, SHA-1, 6 digits, 30 s, one step of clock drift either way) with replay protection: a code works once;
 *   * a user file (0600, atomically replaced) with two roles, `owner` (everything the panel offers over HTTPS) and `viewer` (read-only monitoring);
 *   * attempt limiters (per address, per user, everyone together) and in-memory sessions with an idle and an absolute lifetime.
 */
import { createHash, createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// ------------------------------------------------------------------------------------------------ base32 / TOTP
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text) {
  const clean = String(text)
    .toUpperCase()
    .replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('not base32');
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const TOTP_PERIOD_S = 30;
export const stepOf = (nowMs) => Math.floor(nowMs / 1000 / TOTP_PERIOD_S);

/** The 6-digit code of one 30-second step (RFC 4226 truncation of RFC 6238's counter). */
export function totpAt(secretB32, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', base32Decode(secretB32)).update(counter).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

const eq = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * The step a typed code matches (this one or one either side), or null. A step at or below `lastStep` is refused: a code that was already
 * accepted (or an older one) never works again, which stops a shoulder-surfed or intercepted code from being replayed.
 */
export function checkTotp(secretB32, code, nowMs, lastStep = -1) {
  const typed = String(code ?? '').replace(/\s+/g, '');
  const valid = /^\d{6}$/.test(typed);
  const now = stepOf(nowMs);
  let hit = null;
  for (const d of [-1, 0, 1]) {
    const step = now + d;
    // every candidate is compared whatever the earlier ones did: the time taken does not say which one matched
    const same = eq(totpAt(secretB32, step), valid ? typed : '------');
    if (same && step > lastStep && hit === null) hit = step;
  }
  return hit;
}

export const newTotpSecret = () => base32Encode(randomBytes(20));

export function otpauthUri(user, issuer, secret) {
  const label = encodeURIComponent(`${issuer}:${user}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${TOTP_PERIOD_S}`;
}

// ------------------------------------------------------------------------------------------------ passwords
const PW_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 symbols, no 0/O/1/I: 5 bits each
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

/** 20 random symbols shown as XXXX-XXXX-XXXX-XXXX-XXXX (100 bits). The only way a password comes to exist. */
export function generatePassword() {
  const sym = Array.from({ length: 20 }, () => PW_ALPHABET[randomInt(PW_ALPHABET.length)]).join('');
  return sym.match(/.{4}/g).join('-');
}

/** What a person typed (phones capitalise, add spaces, drop dashes) reduced to the 20 symbols. */
export const normalisePassword = (typed) =>
  String(typed ?? '')
    .toUpperCase()
    .replace(/[\s-]/g, '');

export function hashPassword(password) {
  const salt = randomBytes(16);
  const key = scryptSync(normalisePassword(password), salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

/** A hash nobody can match, used so an unknown user costs exactly as much time as a known one. */
export const DUMMY_HASH = hashPassword(generatePassword());
export const DUMMY_TOTP_SECRET = newTotpSecret();

export function verifyPassword(password, stored) {
  const parts = String(stored ?? '').split('$');
  const ok = parts.length === 6 && parts[0] === 'scrypt' && Number(parts[1]) === SCRYPT.N;
  const use = ok ? parts : DUMMY_HASH.split('$');
  const key = scryptSync(normalisePassword(password), Buffer.from(use[4], 'base64url'), 32, {
    ...SCRYPT,
    N: Number(use[1]),
    r: Number(use[2]),
    p: Number(use[3]),
  });
  const want = Buffer.from(use[5], 'base64url');
  return ok && key.length === want.length && timingSafeEqual(key, want);
}

// ------------------------------------------------------------------------------------------------ the user file
export const ROLES = ['owner', 'viewer'];
export const USERNAME_RE = /^[a-z][a-z0-9_-]{2,23}$/;

export class AdminStore {
  constructor(file) {
    this.file = file;
    this.cache = null;
  }

  read() {
    if (!existsSync(this.file)) return { version: 1, users: {} };
    const data = JSON.parse(readFileSync(this.file, 'utf8'));
    if (data?.version !== 1 || typeof data.users !== 'object' || data.users === null)
      throw new Error(`${this.file} is not a valid admin file`);
    return data;
  }

  /** The user's record or null. Re-read from disk when the file changed, so `remove` takes effect without a restart. */
  get(name) {
    const stat = existsSync(this.file) ? readFileSync(this.file, 'utf8') : '';
    if (!this.cache || this.cache.raw !== stat) {
      let users;
      try {
        users = stat ? this.read().users : {};
      } catch {
        users = {}; // a damaged file locks everybody out rather than letting anybody in
      }
      this.cache = { raw: stat, users };
    }
    const u = Object.hasOwn(this.cache.users, name) ? this.cache.users[name] : null;
    return u ? { name, ...u } : null;
  }

  count() {
    this.get('');
    return Object.keys(this.cache.users).length;
  }

  list() {
    const d = this.read();
    return Object.entries(d.users).map(([name, u]) => ({ name, role: u.role, createdAt: u.createdAt }));
  }

  write(data) {
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, this.file);
    this.cache = null;
  }

  /** Creates (or, with `reset`, re-keys) a user. The password and TOTP secret are returned ONCE; only hashes and the secret live on disk. */
  add(name, role = 'owner', { reset = false, issuer = 'WAHALA hosted beta' } = {}) {
    if (!USERNAME_RE.test(name))
      throw new Error('user names are 3-24 characters: a-z, 0-9, - and _, starting with a letter');
    if (!ROLES.includes(role)) throw new Error(`role must be one of ${ROLES.join(', ')}`);
    const d = this.read();
    if (Object.hasOwn(d.users, name) && !reset)
      throw new Error(`${name} already exists (use reset to give them new credentials)`);
    const password = generatePassword();
    const totpSecret = newTotpSecret();
    const prev = Object.hasOwn(d.users, name) ? d.users[name] : null;
    d.users[name] = {
      role: prev && reset ? prev.role : role,
      pwHash: hashPassword(password),
      totpSecret,
      createdAt: new Date().toISOString(),
    };
    this.write(d);
    return {
      name,
      role: d.users[name].role,
      password,
      totpSecret,
      otpauth: otpauthUri(name, issuer, totpSecret),
    };
  }

  remove(name) {
    const d = this.read();
    if (!Object.hasOwn(d.users, name)) throw new Error(`no such user: ${name}`);
    delete d.users[name];
    this.write(d);
  }
}

// ------------------------------------------------------------------------------------------------ limits and sessions
/** `max` failures inside `windowMs` block the key for `blockMs`. */
export class AttemptLimiter {
  constructor({ max, windowMs, blockMs }) {
    Object.assign(this, { max, windowMs, blockMs });
    this.map = new Map();
  }

  /** Milliseconds left of a block, 0 when the key may try. */
  blockedFor(key, now) {
    const e = this.map.get(key);
    return e?.until && e.until > now ? e.until - now : 0;
  }

  fail(key, now) {
    if (this.map.size > 10_000) this.sweep(now);
    const e = this.map.get(key) ?? { hits: [], until: 0 };
    e.hits = e.hits.filter((t) => now - t < this.windowMs);
    e.hits.push(now);
    if (e.hits.length >= this.max) {
      e.until = now + this.blockMs;
      e.hits = [];
    }
    this.map.set(key, e);
  }

  clear(key) {
    this.map.delete(key);
  }

  sweep(now) {
    for (const [k, e] of this.map)
      if ((e.until ?? 0) <= now && e.hits.every((t) => now - t >= this.windowMs)) this.map.delete(k);
  }
}

const sha = (s) => createHash('sha256').update(s).digest('hex');

export class SessionStore {
  constructor({ idleMs, absoluteMs, perUser = 5 }) {
    Object.assign(this, { idleMs, absoluteMs, perUser });
    this.map = new Map();
  }

  create(user, role, now) {
    const token = randomBytes(32).toString('base64url');
    const mine = [...this.map.entries()]
      .filter(([, s]) => s.user === user)
      .sort((a, b) => a[1].created - b[1].created);
    while (mine.length >= this.perUser) this.map.delete(mine.shift()[0]);
    this.map.set(sha(token), { user, role, created: now, last: now });
    return token;
  }

  /** The live session (and slides its idle timer), or null. */
  lookup(token, now) {
    if (!token) return null;
    const key = sha(token);
    const s = this.map.get(key);
    if (!s) return null;
    if (now - s.last > this.idleMs || now - s.created > this.absoluteMs) {
      this.map.delete(key);
      return null;
    }
    s.last = now;
    return s;
  }

  destroy(token) {
    if (token) this.map.delete(sha(token));
  }

  destroyUser(user) {
    for (const [k, s] of this.map) if (s.user === user) this.map.delete(k);
  }
}
