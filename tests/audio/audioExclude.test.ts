/**
 * `WAHALA_AUDIO_EXCLUDE` (scripts/vite/audioExclude.ts, docs/AUDIO_CLEARANCE.md): each audio group can be left out of a
 * build. The real `public/audio` is copied, pruned like a build output, and served to the real engine: nothing missing
 * is requested, nothing throws, and the synthesised effects still play.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUDIO_GROUPS,
  CONSERVATIVE_EXCLUDE,
  excludeAudio,
  parseAudioExclude,
} from '../../scripts/vite/audioExclude';
import type { AudioExclusion } from '../../scripts/vite/audioExclude';
import { createBuses } from '../../src/audio/buses';
import { createMusicPlayer } from '../../src/audio/music';
import { createRand } from '../../src/audio/rng';
import { FakeBuffer, FakeContext } from './fakeContext';
import { mediaFactory, trackOf } from './fakeMedia';
import { BASE, server } from './fakeServer';
import { SAMPLES, finishWarmup, makeRig, playState } from './helpers';

const PUBLIC_AUDIO = join(__dirname, '../../public/audio');
/** Listed in the music manifest but never supplied (public/audio/LICENSES.md, "Missing"). */
const NEVER_SUPPLIED = 'pixabay_496406.mp3';
const temps: string[] = [];
afterAll(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === 'candidates' ? [] : walk(join(dir, e.name))) : [join(dir, e.name)],
  );

function pruned(groups: readonly AudioExclusion[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'wahala-audio-'));
  temps.push(dir);
  cpSync(PUBLIC_AUDIO, dir, { recursive: true });
  excludeAudio(dir, groups);
  return dir;
}

/** The URL map of a static server over an `audio/` folder; `drop` simulates files that are simply absent. */
function served(dir: string, drop: (rel: string) => boolean = () => false): Record<string, unknown> {
  const files: Record<string, unknown> = {};
  for (const path of walk(dir)) {
    const rel = relative(dir, path);
    if (path.endsWith('.json')) files[BASE + rel] = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    else if (path.endsWith('.mp3') && !drop(rel)) files[BASE + rel] = 'x'.repeat(4000);
  }
  return files;
}

const mp3s = (dir: string): string[] =>
  walk(dir)
    .filter((p) => p.endsWith('.mp3'))
    .map((p) => relative(dir, p))
    .sort();

const GROUP_FILE = {
  originals: /(^|\/)(dist|lnds)_/,
  pixabay: /(^|\/)pixabay_/,
  voices: /^voices\/recorded\//,
};
const belongsTo = (item: AudioExclusion, file: string): boolean =>
  item in GROUP_FILE ? GROUP_FILE[item as keyof typeof GROUP_FILE].test(file) : file.endsWith(`/${item}.mp3`);
const CONSERVATIVE = parseAudioExclude(CONSERVATIVE_EXCLUDE);

const COMBINATIONS = (
  [
    ['originals'],
    ['pixabay'],
    ['voices'],
    ['originals', 'pixabay'],
    [...AUDIO_GROUPS],
    CONSERVATIVE,
  ] as AudioExclusion[][]
).map((groups) => ({ name: groups.join('+'), groups }));

describe('WAHALA_AUDIO_EXCLUDE', () => {
  it('is off when unset and refuses an unknown group', () => {
    expect(parseAudioExclude(undefined)).toEqual([]);
    expect(parseAudioExclude('  ')).toEqual([]);
    expect(parseAudioExclude('Voices, originals')).toEqual(['originals', 'voices']);
    expect(() => parseAudioExclude('voice')).toThrow(/unknown group/);
    expect(() => parseAudioExclude('lnds_menu')).toThrow(/unknown group/);
    expect(parseAudioExclude('pixabay_455231,originals')).toEqual(['originals', 'pixabay_455231']);
    expect(() => pruned(['pixabay_999999'])).toThrow(/no track/);
    const dir = pruned([]);
    for (const p of walk(PUBLIC_AUDIO))
      expect(readFileSync(join(dir, relative(PUBLIC_AUDIO, p))).equals(readFileSync(p)), p).toBe(true);
  });

  it.each(COMBINATIONS)('$name: removes only that, and no manifest names a removed file', ({ groups }) => {
    const dir = pruned(groups);
    expect(mp3s(dir)).toEqual(mp3s(PUBLIC_AUDIO).filter((f) => !groups.some((g) => belongsTo(g, f))));
    const json = <T>(p: string): T => JSON.parse(readFileSync(join(dir, p), 'utf8')) as T;
    for (const t of json<{ tracks: { file: string; lite?: string }[] }>('music/manifest.json').tracks) {
      if (t.file === NEVER_SUPPLIED) continue;
      for (const f of [t.file, t.lite]) if (f) expect(existsSync(join(dir, 'music', f)), f).toBe(true);
    }
    for (const s of Object.values(json<{ slots: Record<string, { file: string }> }>('slots.json').slots))
      expect(existsSync(join(dir, s.file)), s.file).toBe(true);
    for (const c of json<{ clips: { file: string }[] }>('voices/recorded.json').clips)
      expect(existsSync(join(dir, 'voices/recorded', c.file)), c.file).toBe(true);
  });

  it('release selection B drops no track an arena would still play, and no arena loses all its music', () => {
    type M = { tracks: { id: string }[]; playlists: { default: string[]; arenas: Record<string, object> } };
    const read = (dir: string): M => JSON.parse(readFileSync(join(dir, 'music/manifest.json'), 'utf8')) as M;
    const [onlyOriginals, b] = [read(pruned(['originals'])), read(pruned(CONSERVATIVE))];
    // the two single tracks change nothing that is heard: one is in no playlist, the other was never supplied
    expect(b.playlists.arenas).toEqual(onlyOriginals.playlists.arenas);
    expect(onlyOriginals.playlists.default.filter((id) => !b.playlists.default.includes(id))).toEqual([
      'pixabay_496406',
    ]);
    expect(b.tracks).toHaveLength(13);
  });

  it('excluding all three groups leaves no recorded audio at all', () => {
    expect(mp3s(pruned(AUDIO_GROUPS))).toEqual([]);
  });
});

describe('the game without a group', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const manifestArenas = Object.keys(
    (
      JSON.parse(readFileSync(join(PUBLIC_AUDIO, 'music/manifest.json'), 'utf8')) as {
        playlists: { arenas: object };
      }
    ).playlists.arenas,
  );
  /** An arena with no playlist of its own (campaign and raid boards use the default pool). */
  const ARENAS = [...manifestArenas, 'raidWarehouseDispatchDepot'];

  async function engine(files: Record<string, unknown>) {
    const s = server(files);
    const media = mediaFactory({ broken: (src) => files[src] === undefined });
    const r = makeRig({
      fetch: s.fetch,
      sampleBaseUrl: BASE,
      prefs: null,
      createMediaElement: media.create,
      musicRand: createRand(3),
    });
    r.ctx.decoded = (d) => new FakeBuffer(d.byteLength * 20, 44100, 2);
    await r.audio.unlock();
    await r.audio.whenSamplesLoaded();
    await r.audio.whenMusicLoaded();
    await r.audio.whenVoicesLoaded();
    finishWarmup();
    return { ...r, media, hits: s.hits };
  }

  it.each(COMBINATIONS)(
    'without $name: every arena starts, nothing missing is requested, effects play',
    async ({ groups }) => {
      const files = served(pruned(groups));
      const r = await engine(files);
      const state = playState(2);
      for (const arena of ARENAS) {
        r.audio.startMusic(arena);
        await vi.advanceTimersByTimeAsync(2000);
        r.audio.handleEvents(
          [SAMPLES.matchStarted, SAMPLES.generatorPlaced, SAMPLES.generatorExploded, SAMPLES.matchEnded],
          state,
        );
        r.audio.stopMusic();
        await vi.advanceTimersByTimeAsync(3000);
      }
      await r.audio.whenVoicesLoaded();
      const missing = r.hits.filter((u) => files[u] === undefined && !u.endsWith(NEVER_SUPPLIED));
      expect(missing).toEqual([]);
      if (groups === CONSERVATIVE) expect(r.hits.some((u) => u.endsWith(NEVER_SUPPLIED))).toBe(false);
      // the one never-supplied track is probed once when its group ships, never in a loop
      expect(r.hits.filter((u) => u.endsWith(NEVER_SUPPLIED)).length).toBeLessThanOrEqual(1);
      for (const e of r.media.els) expect(files[e.src], e.src).toBeDefined();
      expect(r.errors).toEqual([]);
      expect(r.ids().length).toBeGreaterThan(0);
      expect(r.ids()).toContain('win_sting');
      const voiced = r.hits.some((u) => u.includes('/voices/recorded/'));
      expect(voiced).toBe(!groups.includes('voices'));
      r.audio.dispose();
    },
  );

  /**
   * No arena is remapped: a pruned build opens exactly what the full manifest opens when the same files are merely
   * absent (the player's existing missing-file behaviour), including each Rumble arena's Pixabay fallback.
   */
  it.each(['originals', 'pixabay'] as const)(
    'without %s each arena plays what it already plays when those files are missing',
    async (group) => {
      const picks = async (files: Record<string, unknown>): Promise<string[]> => {
        const out: string[] = [];
        for (const arena of ARENAS) {
          const s = server(files);
          const media = mediaFactory();
          const player = createMusicPlayer(
            new FakeContext(),
            createBuses(new FakeContext(), { master: 1, music: 1, ambience: 1, sfx: 1 }, false),
            {
              fetch: s.fetch,
              probe: (u) => s.fetch(u).then((r) => r.ok),
              createElement: media.create,
              rand: createRand(11),
              baseUrl: BASE,
              candidateMode: 'off',
            },
          );
          await player.load();
          for (let match = 0; match < 3; match++) {
            player.startMatch(arena);
            out.push(`${arena}: ${player.status().track}`);
          }
          player.dispose();
        }
        return out;
      };
      const absent = served(PUBLIC_AUDIO, (rel) => GROUP_FILE[group].test(rel));
      const excluded = await picks(served(pruned([group])));
      expect(excluded).toEqual(await picks(absent));
      if (group === 'originals') {
        expect(excluded).toContain('rumbleOshodi: pixabay_601035');
        expect(excluded).toContain('danfoBusPark: pixabay_504898');
      } else {
        expect(excluded).toContain('rumbleOshodi: dist_oshodi_a');
        expect(excluded).toContain('danfoBusPark: null');
      }
    },
  );

  it('without the originals a Rumble arena streams its Pixabay fallback and a boss fight keeps the match track', async () => {
    const r = await engine(served(pruned(['originals'])));
    r.audio.startMusic('rumbleOjuelegba');
    expect(r.media.sounding().map(trackOf)).toEqual(['pixabay_515507']);
    r.audio.dispose();
    const files = served(pruned(['originals']));
    const media = mediaFactory();
    const ctx = new FakeContext();
    const player = createMusicPlayer(
      ctx,
      createBuses(ctx, { master: 1, music: 1, ambience: 1, sfx: 1 }, false),
      {
        fetch: server(files).fetch,
        probe: null,
        createElement: media.create,
        rand: createRand(1),
        baseUrl: BASE,
        candidateMode: 'off',
      },
    );
    await player.load();
    player.startMatch('campaignBoard');
    const track = player.status().track;
    player.setVariant('boss2');
    expect(track).toMatch(/^pixabay_/);
    expect(player.status().track).toBe(track);
    player.dispose();
  });
});
