#!/usr/bin/env node
/**
 * Builds the one final soundtrack (decisions AU4, RC29) into public/audio/.
 *   node tools/audio/release/build_release.mjs [--wiring | --check]
 * Reads release.config.json and the two pack manifests; writes the WHOLE music manifest (the approved WAHALA! songs are the
 * only music), slots.json, SHA256SUMS and audio-release.json. Idempotent: running it twice changes nothing.
 *  - no flag:   also copies the approved MP3s (standard + Data Saver) and the two result stingers from the packs. The
 *               district pack MP3s are built from the founder's ZIP by tools/audio/production/build_districts.sh and are
 *               git-ignored, so this mode needs the founder's masters;
 *  - --wiring:  changes only where each song plays: the shipped MP3s are read, never written, and must match SHA256SUMS;
 *  - --check:   writes nothing and fails when the committed files differ from what the config asks for (runs from a clean
 *               clone; tests/audio/releaseGate.test.ts runs it).
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, '..', '..', '..');
const AUDIO = join(ROOT, 'public', 'audio');
const MUSIC = join(AUDIO, 'music');
const PACKS = join(here, '..', 'candidates');
const cfg = JSON.parse(readFileSync(join(here, 'release.config.json'), 'utf8'));
const check = process.argv.includes('--check');
const wiring = process.argv.includes('--wiring');
const install = !check && !wiring; // copy the MP3s from the packs

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const rj = (p) => JSON.parse(readFileSync(p, 'utf8'));
const pack = (name) => ({ dir: join(PACKS, name), manifest: rj(join(PACKS, name, 'manifest.json')) });

const dist = pack(cfg.districts.pack);
const lnds = pack(cfg.lnds.pack);
const byId = (m, id) => {
  const t = m.manifest.tracks.find((x) => x.id === id);
  if (!t) throw new Error(`track ${id} is not in pack ${m.dir}`);
  return t;
};

/** files to install: [source, destination] (destinations relative to public/audio) */
const copies = [];
const need = (src) => {
  if (install && !existsSync(src))
    throw new Error(`missing ${src}: build the pack first (tools/audio/production/build_districts.sh)`);
  return src;
};
const add = (srcDir, rel, destRel) => copies.push([need(join(srcDir, rel)), destRel]);

const tracks = [];
const arenas = {};
const suddenDeathFor = {};
const approvedFields = (t, extra) => ({
  id: t.id,
  title: t.title.replace(/, start point [A-D]$/, (m) => m), // keep the pack's title
  artist: cfg.artist,
  source: t.source,
  licence: cfg.licence,
  file: t.file,
  ...(t.lite ? { lite: t.lite } : {}),
  approved: true,
  gain: 1,
  loudnessLufs: t.loudnessLufs,
  ...extra,
});

for (const family of cfg.districts.families) {
  const ids = cfg.districts.shipTracks.map((x) => `dist_${family}_${x}`);
  for (const id of ids) {
    const t = byId(dist, id);
    tracks.push(approvedFields(t, { startAt: t.startAt, grid: t.grid, family }));
  }
  const sd = byId(dist, `dist_${family}_sd`);
  tracks.push(approvedFields(sd, { grid: sd.grid, family }));
  suddenDeathFor[family] = sd.id;
  for (const f of new Set([...ids, sd.id].map((id) => byId(dist, id).file))) {
    add(dist.dir, f, `music/${f}`);
    add(dist.dir, `lite/${f}`, `music/lite/${f}`);
  }
}
for (const [arena, [family, ...starts]] of Object.entries(cfg.arenas)) {
  const ids = starts.map((x) => `dist_${family}_${x}`);
  for (const id of ids)
    if (!tracks.some((t) => t.id === id)) throw new Error(`arena ${arena}: ${id} is not shipped`);
  // the empty fallback list sends an arena whose song cannot load to the default pool (src/audio/playlist.ts)
  arenas[arena] = { tracks: ids, start: ids[0], signature: null, fallback: [] };
}
const defaultPool = cfg.districts.families.map((f) => `dist_${f}_a`);
for (const id of [cfg.lnds.menu, ...cfg.lnds.boss]) {
  const t = byId(lnds, id);
  const boss = cfg.lnds.boss.includes(id);
  tracks.push(
    approvedFields(t, boss ? { syncGroup: cfg.lnds.bossSyncGroup, grid: { bpm: 110, first: 0 } } : {}),
  );
  add(lnds.dir, t.file, `music/${t.file}`);
  add(lnds.dir, `lite/${t.file}`, `music/lite/${t.file}`);
}
const slots = {};
const packSlots = rj(join(lnds.dir, 'slots.json')).slots;
for (const [slot, id] of Object.entries(cfg.lnds.stingers)) {
  const ps = Object.values(packSlots).find((x) => x.file === `${id}.mp3`);
  if (!ps) throw new Error(`stinger ${id} is not in ${cfg.lnds.pack}/slots.json`);
  add(lnds.dir, ps.file, ps.file);
  slots[slot] = {
    file: ps.file,
    license: `${cfg.licence}. Derived from the founder-selected Gemini-generated song "Lagos No Dey Sleep".`,
    source: ps.source,
    gain: ps.gain ?? 1,
  };
}

// ---- manifest: written whole, so nothing but the approved songs can be listed
const mpath = join(MUSIC, 'manifest.json');
const out = {
  _comment:
    "WAHALA!'s soundtrack: the eight founder-approved original songs, AI-generated with Google Gemini (decisions AU4, RC29). Generated by tools/audio/release/build_release.mjs from release.config.json: do not edit by hand. A district song is one seamless loop file with four start points (_a to _d) and its own Sudden Death loop (_sd). See docs/AUDIO_RELEASE.md.",
  version: 2,
  tracks,
  playlists: { default: defaultPool, arenas },
  menu: [cfg.lnds.menu],
  variants: { suddenDeathFor, boss: cfg.lnds.boss },
};

const sums = [];
const files = [];
const files_for = (rel) => {
  const p = join(AUDIO, rel);
  return { rel: `public/audio/${rel}`, bytes: statSync(p).size, sha256: sha(p) };
};

const sumsPath = join(here, 'SHA256SUMS');
const relPath = join(here, 'audio-release.json');
if (install) {
  mkdirSync(join(MUSIC, 'lite'), { recursive: true });
  for (const [src, dest] of copies) copyFileSync(src, join(AUDIO, dest));
}
const shipped = [...new Set(copies.map(([, d]) => d))].sort();
for (const rel of shipped) files.push(files_for(rel));
for (const f of files) sums.push(`${f.sha256}  ${f.rel}`);
const sumsText = `${sums.join('\n')}\n`;
const rel = {
  _comment:
    'Integration manifest of the founder-approved audio release (decisions AU4, RC29). Generated by build_release.mjs; verify with `npm run audio:release-verify`.',
  approvedOn: cfg.approvedOn,
  wiringApprovedOn: cfg.wiringApprovedOn,
  licence: cfg.licence,
  files: files.map((f) => ({
    ...f,
    kind: f.rel.includes('/lite/') ? 'music-lite' : f.rel.includes('/music/') ? 'music' : 'sting',
  })),
  arenaMap: Object.fromEntries(
    Object.entries(arenas).map(([a, v]) => [a, { tracks: v.tracks, start: v.start }]),
  ),
  defaultPool,
  suddenDeathFor,
  boss: cfg.lnds.boss,
  menu: cfg.lnds.menu,
  stingers: Object.fromEntries(Object.entries(slots).map(([k, v]) => [k, v.file])),
  notShipped: cfg.lnds.notShipped,
  totals: {
    music: files
      .filter((f) => f.rel.includes('/music/') && !f.rel.includes('/lite/'))
      .reduce((n, f) => n + f.bytes, 0),
    musicLite: files.filter((f) => f.rel.includes('/lite/')).reduce((n, f) => n + f.bytes, 0),
    stingers: files.filter((f) => !f.rel.includes('/music/')).reduce((n, f) => n + f.bytes, 0),
  },
};
const relText = `${JSON.stringify(rel, null, 2)}\n`;
const slotsPath = join(AUDIO, 'slots.json');
if (wiring && readFileSync(sumsPath, 'utf8') !== sumsText)
  throw new Error('the shipped MP3s are not the approved ones (SHA256SUMS): --wiring never changes audio');
if (check) {
  const bad = [];
  if (readFileSync(sumsPath, 'utf8') !== sumsText) bad.push('SHA256SUMS');
  if (JSON.stringify(rj(slotsPath)) !== JSON.stringify({ slots })) bad.push('public/audio/slots.json');
  if (readFileSync(relPath, 'utf8') !== relText) bad.push('audio-release.json');
  if (JSON.stringify(rj(mpath)) !== JSON.stringify(out)) bad.push('public/audio/music/manifest.json');
  if (bad.length) {
    console.error(`release check FAILED: ${bad.join(', ')} differ from a fresh build`);
    process.exit(1);
  }
  console.log(`release check ok: ${shipped.length} files`);
} else {
  writeFileSync(mpath, `${JSON.stringify(out, null, 2)}\n`);
  writeFileSync(slotsPath, `${JSON.stringify({ slots }, null, 2)}\n`);
  writeFileSync(sumsPath, sumsText);
  writeFileSync(relPath, relText);
  console.log(
    `release built: ${shipped.length} files (${(rel.totals.music / 1e6).toFixed(1)} MB music, ${(rel.totals.musicLite / 1e6).toFixed(1)} MB Data Saver, ${(rel.totals.stingers / 1e3).toFixed(0)} kB stingers)`,
  );
}
