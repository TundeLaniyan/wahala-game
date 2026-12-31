/**
 * `WAHALA_AUDIO_EXCLUDE` (scripts/vite/audioExclude.ts, docs/AUDIO_CLEARANCE.md): one song, all songs or the voices can be
 * left out of a build after a rights complaint. The real `public/audio` is copied, pruned like a build output, and served
 * to the real engine: nothing missing is requested, nothing throws, and no arena goes silent while one song is left.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUDIO_GROUPS, excludeAudio, parseAudioExclude } from '../../scripts/vite/audioExclude';
import type { AudioExclusion } from '../../scripts/vite/audioExclude';
import { createBuses } from '../../src/audio/buses';
import { createMusicPlayer } from '../../src/audio/music';
import { createRand } from '../../src/audio/rng';
import { FakeBuffer, FakeContext } from './fakeContext';
import { mediaFactory } from './fakeMedia';
import { BASE, server } from './fakeServer';
import { SAMPLES, finishWarmup, makeRig, playState } from './helpers';

const PUBLIC_AUDIO = join(__dirname, '../../public/audio');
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

const belongsTo = (item: AudioExclusion, file: string): boolean =>
  item === 'voices'
    ? file.startsWith('voices/recorded/')
    : (item === 'originals' ? /(^|\/)(dist|lnds)_/ : new RegExp(`(^|/)${item}(_|\\.)`)).test(file);

const COMBINATIONS = (
  [
    ['dist_lekki'],
    ['lnds'],
    ['dist_oshodi', 'dist_mushin'],
    ['originals'],
    ['voices'],
    [...AUDIO_GROUPS],
  ] as AudioExclusion[][]
).map((groups) => ({ name: groups.join('+'), groups }));

describe('WAHALA_AUDIO_EXCLUDE', () => {
  it('is off when unset and refuses an unknown group', () => {
    expect(parseAudioExclude(undefined)).toEqual([]);
    expect(parseAudioExclude('  ')).toEqual([]);
    expect(parseAudioExclude('Voices, originals')).toEqual(['originals', 'voices']);
    expect(() => parseAudioExclude('voice')).toThrow(/unknown group/);
    expect(() => parseAudioExclude('lnds_menu')).toThrow(/unknown group/);
    expect(() => parseAudioExclude('pixabay')).toThrow(/unknown group/); // no longer part of the game
    expect(parseAudioExclude('dist_lekki,voices')).toEqual(['voices', 'dist_lekki']);
    expect(() => pruned(['dist_nowhere'])).toThrow(/no song/);
    const dir = pruned([]);
    for (const p of walk(PUBLIC_AUDIO))
      expect(readFileSync(join(dir, relative(PUBLIC_AUDIO, p))).equals(readFileSync(p)), p).toBe(true);
  });

  it.each(COMBINATIONS)('$name: removes only that, and no manifest names a removed file', ({ groups }) => {
    const dir = pruned(groups);
    expect(mp3s(dir)).toEqual(mp3s(PUBLIC_AUDIO).filter((f) => !groups.some((g) => belongsTo(g, f))));
    const json = <T>(p: string): T => JSON.parse(readFileSync(join(dir, p), 'utf8')) as T;
    for (const t of json<{ tracks: { file: string; lite?: string }[] }>('music/manifest.json').tracks) {
      for (const f of [t.file, t.lite]) if (f) expect(existsSync(join(dir, 'music', f)), f).toBe(true);
    }
    for (const s of Object.values(json<{ slots: Record<string, { file: string }> }>('slots.json').slots))
      expect(existsSync(join(dir, s.file)), s.file).toBe(true);
    for (const c of json<{ clips: { file: string }[] }>('voices/recorded.json').clips)
      expect(existsSync(join(dir, 'voices/recorded', c.file)), c.file).toBe(true);
  });

  it('excluding both groups leaves no recorded audio at all', () => {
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
  /** Plus a board with no playlist of its own (it uses the default pool). */
  const ARENAS = [...manifestArenas, 'mobileTest13x9'];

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
      const missing = r.hits.filter((u) => files[u] === undefined);
      expect(missing).toEqual([]);
      for (const e of r.media.els) expect(files[e.src], e.src).toBeDefined();
      expect(r.errors).toEqual([]);
      expect(r.ids().length).toBeGreaterThan(0);
      expect(r.ids()).toContain('win_sting');
      const voiced = r.hits.some((u) => u.includes('/voices/recorded/'));
      expect(voiced).toBe(!groups.includes('voices'));
      r.audio.dispose();
    },
  );

  async function player(files: Record<string, unknown>) {
    const ctx = new FakeContext();
    const s = server(files);
    const p = createMusicPlayer(ctx, createBuses(ctx, { master: 1, music: 1, ambience: 1, sfx: 1 }, false), {
      fetch: s.fetch,
      probe: (u) => s.fetch(u).then((r) => r.ok),
      createElement: mediaFactory().create,
      rand: createRand(11),
      baseUrl: BASE,
      candidateMode: 'off',
    });
    await p.load();
    return p;
  }

  it('without one song each arena plays what it plays when those files are merely absent, and none is silent', async () => {
    const picks = async (files: Record<string, unknown>): Promise<string[]> => {
      const out: string[] = [];
      for (const arena of ARENAS) {
        const p = await player(files);
        for (let match = 0; match < 3; match++) {
          p.startMatch(arena);
          out.push(`${arena}: ${p.status().track}`);
        }
        p.dispose();
      }
      return out;
    };
    const excluded = await picks(served(pruned(['dist_lekki'])));
    expect(excluded).toEqual(await picks(served(PUBLIC_AUDIO, (rel) => belongsTo('dist_lekki', rel))));
    expect(excluded.filter((l) => /null|dist_lekki/.test(l))).toEqual([]);
    expect(excluded).toContain('rumbleOshodi: dist_oshodi_a');
  });

  it('without the theme the menu is silent and a boss fight keeps the arena song; without any song nothing plays', async () => {
    const p = await player(served(pruned(['lnds'])));
    p.setScene('menu');
    expect(p.status().track).toBeNull();
    p.startMatch('rumbleOjuelegba');
    p.setVariant('boss2');
    expect(p.status().track).toBe('dist_ojuelegba_a');
    p.dispose();
    const none = await player(served(pruned(['originals'])));
    none.startMatch('rumbleOjuelegba');
    expect(none.status().track).toBeNull();
    none.dispose();
  });
});
