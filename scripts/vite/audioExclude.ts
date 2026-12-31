/**
 * Build-time exclusion of audio groups whose rights a release owner does not want to ship (docs/AUDIO_CLEARANCE.md):
 * `WAHALA_AUDIO_EXCLUDE=originals,pixabay,voices` removes those files AND the manifest entries that name them from the
 * built `audio/` folder, so the game asks for nothing that is not there. A single Pixabay track can be named by its id
 * (`pixabay_455231`). `CONSERVATIVE_EXCLUDE` is release selection B of that document. Off by default: with the variable unset this
 * plugin does nothing and the build output is unchanged. `public/` is never touched.
 */
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

export const AUDIO_GROUPS = ['originals', 'pixabay', 'voices'] as const;
export type AudioGroup = (typeof AUDIO_GROUPS)[number];

/** One Pixabay track, by its manifest id. The originals and the voices are left out only as whole groups. */
export type AudioTrackId = `pixabay_${number}`;
export type AudioExclusion = AudioGroup | AudioTrackId;
const isTrackId = (s: string): s is AudioTrackId => /^pixabay_\d+$/.test(s);

/**
 * Release selection B (docs/AUDIO_CLEARANCE.md): without the Gemini-app originals, the Pixabay track no arena plays and
 * the listed track that was never supplied. NOT used by any pipeline: the founder chooses the selection.
 */
export const CONSERVATIVE_EXCLUDE = 'originals,pixabay_455231,pixabay_496406';

/** Parses the variable. An unknown name fails the build: a typo must never silently ship the audio. */
export function parseAudioExclude(value: string | undefined): AudioExclusion[] {
  const names = (value ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s !== '');
  for (const n of names)
    if (!(AUDIO_GROUPS as readonly string[]).includes(n) && !isTrackId(n))
      throw new Error(
        `WAHALA_AUDIO_EXCLUDE: unknown group "${n}" (known: ${AUDIO_GROUPS.join(', ')}, or a track id like pixabay_455231)`,
      );
  return [...AUDIO_GROUPS.filter((g) => names.includes(g)), ...new Set(names.filter(isTrackId))];
}

/** Track ids of the two music groups (the originals rule is the deploy workflow's own). */
const TRACK_ID: Record<'originals' | 'pixabay', RegExp> = {
  originals: /^(dist|lnds)_/,
  pixabay: /^pixabay_/,
};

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
 * The music manifest without the excluded tracks. No arena is remapped: an arena that loses its own songs gets its
 * declared fallback, then whatever the player already does when those files are missing.
 */
export function pruneMusicManifest<T extends Manifest>(manifest: T, groups: readonly AudioExclusion[]): T {
  const gone = (id: string): boolean =>
    groups.some((g) => g === id || ((g === 'originals' || g === 'pixabay') && TRACK_ID[g].test(id)));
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

function removeMatching(dir: string, pattern: RegExp): void {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) if (pattern.test(f)) rmSync(join(dir, f));
}

/** Applies the exclusion to a built `audio/` folder (a copy of `public/audio`). */
export function excludeAudio(audioDir: string, groups: readonly AudioExclusion[]): void {
  if (groups.length === 0 || !existsSync(audioDir)) return;
  const manifestPath = join(audioDir, 'music/manifest.json');
  const trackIds = groups.filter(isTrackId);
  if (groups.includes('originals') || groups.includes('pixabay') || trackIds.length > 0) {
    const manifest = readJson<Manifest>(manifestPath);
    for (const id of trackIds)
      if (!manifest.tracks.some((t) => t.id === id))
        throw new Error(`WAHALA_AUDIO_EXCLUDE: no track "${id}" in the music manifest`);
    writeJson(manifestPath, pruneMusicManifest(manifest, groups));
  }
  for (const id of trackIds)
    for (const d of ['music', 'music/lite']) rmSync(join(audioDir, d, `${id}.mp3`), { force: true });
  if (groups.includes('originals')) {
    for (const d of ['music', 'music/lite']) removeMatching(join(audioDir, d), /^(dist|lnds)_.*\.mp3$/);
    removeMatching(audioDir, /^lnds_.*\.mp3$/); // the result stingers: the synthesised ones play instead
    const slotsPath = join(audioDir, 'slots.json');
    const slots = readJson<{ slots: Record<string, { file?: string }> }>(slotsPath);
    slots.slots = Object.fromEntries(
      Object.entries(slots.slots).filter(([, e]) => !/^lnds_/.test(e.file ?? '')),
    );
    writeJson(slotsPath, slots);
  }
  if (groups.includes('pixabay'))
    for (const d of ['music', 'music/lite']) removeMatching(join(audioDir, d), /^pixabay_.*\.mp3$/);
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
