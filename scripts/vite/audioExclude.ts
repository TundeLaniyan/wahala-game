/**
 * Build-time removal of audio after a rights complaint or a withdrawal (docs/AUDIO_CLEARANCE.md). Off by default: the one
 * approved soundtrack ships whole, and with the variable unset this plugin does nothing.
 * `WAHALA_AUDIO_EXCLUDE=dist_lekki,voices` removes those files AND the manifest entries that name them from the built
 * `audio/` folder, so the game asks for nothing that is not there. It takes `originals` (all eight songs), `voices`, or
 * one song: `dist_<family>` or `lnds`. An arena that loses its song plays the default pool of the remaining songs.
 * `public/` is never touched.
 */
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

export const AUDIO_GROUPS = ['originals', 'voices'] as const;
export type AudioGroup = (typeof AUDIO_GROUPS)[number];

/** One original song (its arena edit, Sudden Death loop, stingers and Data Saver copies). */
export type SongId = `dist_${string}` | 'lnds';
export type AudioExclusion = AudioGroup | SongId;
const isSong = (s: string): s is SongId => /^(dist_[a-z]+|lnds)$/.test(s);

/** Parses the variable. An unknown name fails the build: a typo must never silently ship the audio. */
export function parseAudioExclude(value: string | undefined): AudioExclusion[] {
  const names = (value ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s !== '');
  for (const n of names)
    if (!(AUDIO_GROUPS as readonly string[]).includes(n) && !isSong(n))
      throw new Error(
        `WAHALA_AUDIO_EXCLUDE: unknown group "${n}" (known: ${AUDIO_GROUPS.join(', ')}, or one song: lnds, dist_lekki, ...)`,
      );
  return [...AUDIO_GROUPS.filter((g) => names.includes(g)), ...new Set(names.filter(isSong))];
}

/** True when a track id or a music / stinger file name belongs to something left out. */
const leftOut = (name: string, groups: readonly AudioExclusion[]): boolean =>
  groups.some((g) =>
    g === 'originals'
      ? /^(dist|lnds)_/.test(name)
      : isSong(g) && (name.startsWith(`${g}_`) || name === `${g}.mp3`),
  );

interface Track {
  id: string;
}
interface Arena {
  tracks?: string[];
  signature?: string | null;
  start?: string | null;
  fallback?: string[];
}
interface Manifest {
  tracks: Track[];
  playlists: { default: string[]; arenas: Record<string, Arena> };
  menu: string[];
  variants?: { suddenDeath?: string; boss?: string[]; suddenDeathFor?: Record<string, string> };
}

/**
 * The music manifest without the excluded tracks. No arena is remapped: an arena that loses its own song gets its
 * declared fallback, then the default pool, exactly as the player does when those files are missing.
 */
export function pruneMusicManifest<T extends Manifest>(manifest: T, groups: readonly AudioExclusion[]): T {
  const gone = (id: string): boolean => leftOut(id, groups);
  const keep = (ids: readonly string[]): string[] => ids.filter((id) => !gone(id));
  const one = (id: string | null | undefined): string | null => (id && !gone(id) ? id : null);
  const out = structuredClone(manifest);
  out.tracks = out.tracks.filter((t) => !gone(t.id));
  out.playlists.default = keep(out.playlists.default);
  out.menu = keep(out.menu);
  for (const a of Object.values(out.playlists.arenas)) {
    const fallback = a.fallback ? keep(a.fallback) : undefined;
    if (a.tracks) {
      const own = keep(a.tracks);
      // an emptied list would read as "use the default pool" and jump over the arena's fallback song
      a.tracks = own.length === 0 && fallback ? fallback : own;
    }
    if (fallback) a.fallback = fallback;
    if (a.signature !== undefined) a.signature = one(a.signature);
    if (a.start !== undefined) a.start = one(a.start);
  }
  const v = out.variants;
  if (v) {
    if (v.suddenDeath && gone(v.suddenDeath)) delete v.suddenDeath;
    if (v.boss?.some(gone)) delete v.boss; // the three levels are positional
    if (v.suddenDeathFor)
      v.suddenDeathFor = Object.fromEntries(Object.entries(v.suddenDeathFor).filter(([, id]) => !gone(id)));
  }
  return out;
}

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const writeJson = (path: string, data: unknown): void =>
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n');

/** Applies the exclusion to a built `audio/` folder (a copy of `public/audio`). */
export function excludeAudio(audioDir: string, groups: readonly AudioExclusion[]): void {
  if (groups.length === 0 || !existsSync(audioDir)) return;
  const manifestPath = join(audioDir, 'music/manifest.json');
  const manifest = readJson<Manifest>(manifestPath);
  for (const song of groups.filter(isSong))
    if (!manifest.tracks.some((t) => leftOut(t.id, [song])))
      throw new Error(`WAHALA_AUDIO_EXCLUDE: no song "${song}" in the music manifest`);
  writeJson(manifestPath, pruneMusicManifest(manifest, groups));
  for (const d of ['music', 'music/lite', '.']) {
    const dir = join(audioDir, d);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (/\.mp3$/.test(f) && leftOut(f, groups)) rmSync(join(dir, f));
  }
  const slotsPath = join(audioDir, 'slots.json'); // a missing result stinger is synthesised instead
  const slots = readJson<{ slots: Record<string, { file?: string }> }>(slotsPath);
  slots.slots = Object.fromEntries(
    Object.entries(slots.slots).filter(([, e]) => !leftOut(e.file ?? '', groups)),
  );
  writeJson(slotsPath, slots);
  if (groups.includes('voices')) {
    rmSync(join(audioDir, 'voices/recorded'), { recursive: true, force: true });
    const recordedPath = join(audioDir, 'voices/recorded.json');
    writeJson(recordedPath, { ...readJson<object>(recordedPath), clips: [] });
  }
}

export function audioExclude(value: string | undefined): Plugin {
  const groups = parseAudioExclude(value);
  let audioDir = '';
  return {
    name: 'wahala-audio-exclude',
    apply: 'build',
    configResolved(config) {
      audioDir = resolve(config.root, config.build.outDir, 'audio');
    },
    // after Vite has copied public/ into the output
    closeBundle() {
      if (groups.length === 0) return;
      excludeAudio(audioDir, groups);
      this.info(`audio left out of this build: ${groups.join(', ')}`);
    },
  };
}
