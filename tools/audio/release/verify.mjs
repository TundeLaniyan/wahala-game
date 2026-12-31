#!/usr/bin/env node
/**
 * Verifies the shipped audio against SHA256SUMS and the music manifest (works from a clean clone: needs no pack).
 *   node tools/audio/release/verify.mjs
 * Fails on: a missing or altered file, an MP3 that is not audio, a listed track whose file (or Data Saver file) is
 * missing, a Data Saver file that is not smaller, a manifest entry without a licence, any music file or track that is
 * not one of the approved originals (decision RC29), or an arena without music.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, '..', '..', '..');
const errors = [];
const err = (m) => errors.push(m);
const lines = readFileSync(join(here, 'SHA256SUMS'), 'utf8').trim().split('\n');
for (const l of lines) {
  const [hash, path] = l.split(/\s{2}/);
  const p = join(ROOT, path);
  if (!existsSync(p)) {
    err(`missing ${path}`);
    continue;
  }
  const b = readFileSync(p);
  if (createHash('sha256').update(b).digest('hex') !== hash) err(`checksum mismatch ${path}`);
  const mpeg = b[0] === 0xff && (b[1] & 0xe0) === 0xe0;
  const id3 = b.subarray(0, 3).toString('latin1') === 'ID3';
  if (!mpeg && !id3) err(`not MP3 audio ${path}`);
}
const music = join(ROOT, 'public/audio/music');
const approved = new Set(lines.map((l) => l.split(/\s{2}/)[1]));
for (const d of ['public/audio/music', 'public/audio/music/lite'])
  for (const f of readdirSync(join(ROOT, d)))
    if (/\.(mp3|ogg|m4a|wav|opus|aac|flac)$/i.test(f) && !approved.has(`${d}/${f}`))
      err(`unapproved music file ${d}/${f}`);
const m = JSON.parse(readFileSync(join(music, 'manifest.json'), 'utf8'));
const ids = new Set(m.tracks.map((t) => t.id));
for (const t of m.tracks) {
  if (!t.licence) err(`no licence: ${t.id}`);
  if (!approved.has(`public/audio/music/${t.file}`)) err(`track ${t.id}: ${t.file} is not approved`);
  const f = join(music, t.file);
  if (!existsSync(f)) err(`track ${t.id}: ${t.file} missing`);
  if (t.lite) {
    const l = join(music, t.lite);
    if (!existsSync(l)) err(`track ${t.id}: ${t.lite} missing`);
    else if (existsSync(f) && statSync(l).size >= statSync(f).size)
      err(`track ${t.id}: Data Saver file is not smaller`);
  } else err(`track ${t.id}: no Data Saver file`);
}
if (m.playlists.default.length === 0) err('the default pool is empty: unlisted boards would be silent');
if ((m.menu ?? []).length === 0) err('the menu has no music');
for (const [a, p] of Object.entries(m.playlists.arenas)) {
  if ((p.tracks ?? []).length === 0) err(`arena ${a} lists no track`);
  for (const id of [...(p.tracks ?? []), ...(p.fallback ?? []), p.signature, p.start].filter(Boolean))
    if (!ids.has(id)) err(`arena ${a} names unknown track ${id}`);
}
for (const id of [
  ...m.playlists.default,
  ...(m.menu ?? []),
  ...Object.values(m.variants?.suddenDeathFor ?? {}),
  ...(m.variants?.boss ?? []),
])
  if (!ids.has(id)) err(`manifest names unknown track ${id}`);
if (errors.length) {
  console.error(`audio release verify FAILED (${errors.length}):\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`audio release verify ok: ${lines.length} files match SHA256SUMS; manifest consistent`);
