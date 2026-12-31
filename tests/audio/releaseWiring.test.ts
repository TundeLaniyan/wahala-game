/**
 * The one final soundtrack as shipped (decisions AU4, RC29): every arena id the game can start maps to the intended
 * original song, each Rumble arena's Sudden Death loop takes over reliably on its own tempo, the
 * menu / boss / result music is wired, and the files named by the manifest exist. Runs the REAL public/audio manifest
 * through the real player with fake media.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARENAS, CAMPAIGN_ARENAS, RAID_ARENAS, RUMBLE_ARENA_IDS, STANDARD_ARENA_IDS } from '../../src/sim';
import { createBuses } from '../../src/audio/buses';
import { createMusicPlayer } from '../../src/audio/music';
import { parseMusicManifest } from '../../src/audio/playlist';
import type { MusicManifest } from '../../src/audio/playlist';
import { createRand } from '../../src/audio/rng';
import { FakeContext } from './fakeContext';
import { mediaFactory } from './fakeMedia';
import type { FakeMediaElement } from './fakeMedia';
import { BASE, server } from './fakeServer';

const AUDIO = join(__dirname, '../../public/audio');
const raw = JSON.parse(readFileSync(join(AUDIO, 'music/manifest.json'), 'utf8')) as unknown;
const manifest: MusicManifest = parseMusicManifest(raw).manifest;
const VOL = { master: 0.8, music: 0.45, ambience: 0.65, sfx: 0.85 };
const DISTRICT: Record<string, string> = {
  rumbleOjuelegba: 'ojuelegba',
  rumbleOshodi: 'oshodi',
  rumbleMushin: 'mushin',
  rumbleFadeyi: 'fadeyi',
  rumbleEbuteMetta: 'ebute',
  rumbleLagosIsland: 'lagosisland',
  rumbleLekki: 'lekki',
};
/** The song of every other board, written out here on purpose (independently of the manifest): arena -> [family, opening]. */
const BOARDS: Record<string, [family: string, opens: 'c' | 'd']> = {
  danfoBusPark: ['ojuelegba', 'c'],
  balogunMarket: ['lagosisland', 'c'],
  lekkiRoadworks: ['lekki', 'c'],
  oshodiInterchange: ['oshodi', 'c'],
  ajegunleBackstreets: ['mushin', 'd'],
  lagoonJetty: ['lagosisland', 'd'],
  surulerePowerYard: ['mushin', 'c'],
  yabaAfterDark: ['fadeyi', 'c'],
  thirdMainland: ['ebute', 'c'],
  raidWarehouseDispatchDepot: ['oshodi', 'c'],
  raidPartsStoreroom: ['mushin', 'c'],
  raidJunctionToolShed: ['fadeyi', 'c'],
  raidRailYardGoods: ['ebute', 'c'],
  raidRecordsVault: ['lagosisland', 'c'],
  raidStandbyPlant: ['lekki', 'c'],
  campaignOshodiOrita: ['oshodi', 'c'],
  campaignOshodiRailside: ['oshodi', 'd'],
  campaignFadeyiTollCorridor: ['fadeyi', 'c'],
  campaignFadeyiSideRoutes: ['fadeyi', 'd'],
  campaignMushinPartsRow: ['mushin', 'c'],
  campaignMushinMarketHall: ['mushin', 'd'],
  campaignLekkiEstateGate: ['lekki', 'c'],
  campaignLekkiInnerEstate: ['lekki', 'd'],
  campaignOjuelegbaSouthStreets: ['ojuelegba', 'c'],
  campaignOjuelegbaBusInterchange: ['ojuelegba', 'd'],
  campaignEbuteFreightYard: ['ebute', 'c'],
  campaignLagosLedgerLanes: ['lagosisland', 'c'],
  campaignLagosPressYards: ['lagosisland', 'd'],
};
/** Boards for testing only: the default pool of all seven songs. */
const POOL_BOARDS = ['mobileTest13x9', 'mobileTest15x9'];
const ALL_BOARDS = [...Object.keys(ARENAS), ...Object.keys(RAID_ARENAS), ...Object.keys(CAMPAIGN_ARENAS)];
const trackById = (id: string) => manifest.tracks.find((t) => t.id === id)!;

describe('every arena id has a documented soundtrack', () => {
  it('the seven City Rumble arenas are exactly the seven district songs, each with a distinct file', () => {
    expect([...RUMBLE_ARENA_IDS].sort()).toEqual(Object.keys(DISTRICT).sort());
    const files = new Set<string>();
    for (const arena of RUMBLE_ARENA_IDS) {
      const pl = manifest.playlists.arenas[arena]!;
      expect(pl.signature, arena).toBeNull();
      expect(pl.tracks, arena).toEqual([`dist_${DISTRICT[arena]}_a`, `dist_${DISTRICT[arena]}_b`]);
      expect(pl.start).toBe(`dist_${DISTRICT[arena]}_a`);
      files.add(trackById(pl.tracks![0]!).file);
      // each has a Sudden Death loop of its own song, and the files exist, with a Data Saver version
      const sd = trackById(manifest.variants!.suddenDeathFor![DISTRICT[arena]!]!);
      expect(sd.family, arena).toBe(DISTRICT[arena]);
      for (const t of [trackById(pl.tracks![0]!), trackById(pl.tracks![1]!), sd]) {
        expect(existsSync(join(AUDIO, 'music', t.file)), t.file).toBe(true);
        expect(existsSync(join(AUDIO, 'music', t.lite!)), t.lite).toBe(true);
        expect(t.grid, t.id).toBeDefined();
      }
    }
    expect(files.size).toBe(7);
  });

  it('every other board plays the song of its place; only the test boards use the pool; no board is unlisted', () => {
    expect([...ALL_BOARDS].sort()).toEqual(
      [...Object.keys(DISTRICT), ...Object.keys(BOARDS), ...POOL_BOARDS].sort(),
    );
    for (const id of STANDARD_ARENA_IDS) expect(BOARDS[id], id).toBeDefined();
    for (const [arena, [family, opens]] of Object.entries(BOARDS))
      expect(manifest.playlists.arenas[arena], arena).toEqual({
        tracks: [`dist_${family}_${opens}`, `dist_${family}_${opens === 'c' ? 'd' : 'c'}`],
        start: `dist_${family}_${opens}`,
        signature: null,
        fallback: [],
      });
    for (const a of POOL_BOARDS) expect(manifest.playlists.arenas[a], a).toBeUndefined();
    expect(Object.keys(manifest.playlists.arenas)).toHaveLength(35);
    expect(manifest.playlists.default).toEqual(Object.values(DISTRICT).map((f) => `dist_${f}_a`));
  });

  it('all seven songs are heard on the nine standard arenas; two that share a song open it at different places', () => {
    const standard = STANDARD_ARENA_IDS.map((a) => manifest.playlists.arenas[a]!.start!);
    expect(new Set(standard.map((id) => trackById(id).family)).size).toBe(7);
    expect(new Set(standard).size).toBe(9);
    // the four start points of one song are really different places, inside the file, on a bar line
    for (const family of Object.values(DISTRICT)) {
      const at = ['a', 'b', 'c', 'd'].map((x) => trackById(`dist_${family}_${x}`));
      expect(new Set(at.map((t) => t.startAt)).size, family).toBe(4);
      expect(new Set(at.map((t) => t.file)).size, family).toBe(1);
      for (const t of at) {
        const bars = (t.startAt! - t.grid!.first) / (240 / t.grid!.bpm);
        expect(Math.abs(bars - Math.round(bars)), t.id).toBeLessThan(0.01);
      }
    }
  });

  it('the menu theme and the boss music are Lagos No Dey Sleep and are never arena music', () => {
    expect(manifest.menu).toEqual(['lnds_menu']);
    expect(manifest.variants?.boss).toEqual(['lnds_boss_1', 'lnds_boss_2', 'lnds_boss_3']);
    const ids = Object.values(manifest.playlists.arenas).flatMap((p) => p.tracks ?? []);
    expect([...ids, ...manifest.playlists.default].filter((i) => /^lnds_/.test(i))).toEqual([]);
    expect(manifest.tracks.some((t) => t.id === 'lnds_rumble')).toBe(false);
  });
});

describe('the shipped player behaviour', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** The real manifest; `present` decides which music files the fake server has. */
  async function rig(present: (file: string) => boolean = () => true) {
    const ctx = new FakeContext();
    const buses = createBuses(ctx, VOL, false);
    const files: Record<string, unknown> = { [`${BASE}music/manifest.json`]: raw };
    for (const t of manifest.tracks) {
      if (present(t.file)) files[`${BASE}music/${t.file}`] = 'x'.repeat(4000);
      if (t.lite && present(t.file)) files[`${BASE}music/${t.lite}`] = 'x'.repeat(2000);
    }
    const s = server(files);
    const media = mediaFactory();
    const player = createMusicPlayer(ctx, buses, {
      fetch: s.fetch,
      probe: (u) => s.fetch(u).then((r) => r.ok),
      createElement: media.create,
      rand: createRand(5),
      baseUrl: BASE,
      candidateMode: 'off',
      onError: () => undefined,
    });
    await player.load();
    return { player, media, hits: s.hits };
  }
  const el = (r: Awaited<ReturnType<typeof rig>>, file: string): FakeMediaElement =>
    r.media.sounding().find((e) => e.src.endsWith(file))!;

  it('each Rumble arena opens its own district song, and Sudden Death swaps to that song’s loop on the same beat phase', async () => {
    for (const [arena, family] of Object.entries(DISTRICT)) {
      const r = await rig();
      r.player.startMatch(arena);
      expect(r.player.status().track, arena).toBe(`dist_${family}_a`);
      const a = trackById(`dist_${family}_a`);
      const base = el(r, a.file);
      base.emit('playing');
      base.currentTime = 20.37;
      r.player.setVariant('suddenDeath');
      expect(r.player.status().track, arena).toBe(`dist_${family}_sd`);
      const sdTrack = trackById(`dist_${family}_sd`);
      const sd = el(r, sdTrack.file);
      expect(base.paused, `${arena}: the song keeps playing until the loop is up`).toBe(false);
      base.currentTime = 21.0;
      sd.emit('playing');
      const bar = (4 * 60) / a.grid!.bpm;
      const phase = (((21.0 - a.grid!.first) % bar) + bar) % bar;
      expect(sd.currentTime, arena).toBeCloseTo(sdTrack.grid!.first + phase + 0.04, 3);
      // the match ends or the state returns to normal: back on the district song
      r.player.setVariant('normal');
      expect(r.player.status().track, arena).toMatch(new RegExp(`^dist_${family}_[ab]$`));
    }
  });

  it('every board the game can start opens its song and loops it: no silence on any arena, raid or campaign board', async () => {
    const r = await rig();
    for (const arena of ALL_BOARDS) {
      r.player.startMatch(arena);
      const id = r.player.status().track;
      expect(id, arena).not.toBeNull();
      const want = BOARDS[arena] ? `dist_${BOARDS[arena][0]}_${BOARDS[arena][1]}` : null;
      if (want) expect(id, arena).toBe(want);
      const t = trackById(id!);
      const e = el(r, t.file);
      expect(e.loop, arena).toBe(true); // a match longer than the song goes round again
      e.emit('playing');
      expect(e.currentTime, arena).toBeCloseTo(t.startAt ?? 0, 3);
      r.player.setScene('menu');
      await vi.advanceTimersByTimeAsync(5000);
    }
  });

  it('a standard arena alternates its two openings and has its own Sudden Death loop ready', async () => {
    const r = await rig();
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      r.player.startMatch('danfoBusPark');
      seen.push(r.player.status().track!);
    }
    expect(seen).toEqual(['dist_ojuelegba_c', 'dist_ojuelegba_d', 'dist_ojuelegba_c', 'dist_ojuelegba_d']);
    r.player.setVariant('suddenDeath');
    expect(r.player.status().track).toBe('dist_ojuelegba_sd');
  });

  it('boss levels 1 to 3 play the Lagos No Dey Sleep boss music on any arena and return to the arena song', async () => {
    const r = await rig();
    r.player.startMatch('danfoBusPark');
    for (const [i, v] of (['boss1', 'boss2', 'boss3'] as const).entries()) {
      r.player.setVariant(v);
      expect(r.player.status().track).toBe(`lnds_boss_${i + 1}`);
    }
    r.player.setVariant('normal');
    expect(r.player.status().track).toMatch(/^dist_ojuelegba_[cd]$/);
  });

  it('the main menu plays the Lagos No Dey Sleep instrumental', async () => {
    const r = await rig();
    r.player.setScene('menu');
    expect(r.player.status().track).toBe('lnds_menu');
  });

  it('with its own song missing an arena plays another original song; without its Sudden Death loop the song carries on', async () => {
    const r = await rig((f) => !f.startsWith('dist_lekki'));
    for (const arena of ['rumbleLekki', 'lekkiRoadworks', 'raidStandbyPlant', 'campaignLekkiEstateGate']) {
      r.player.startMatch(arena);
      expect(r.player.status().track, arena).toMatch(/^dist_(?!lekki)[a-z]+_a$/);
    }
    const m = await rig((f) => f !== 'dist_lekki_sd.mp3');
    m.player.startMatch('rumbleLekki');
    m.player.setVariant('suddenDeath');
    expect(m.player.status().track).toBe('dist_lekki_a');
  });

  it('lazy: loading opens only the menu theme; no district or boss stream exists before a match asks', async () => {
    const r = await rig();
    expect(r.media.sounding().map((e) => e.src.split('/').pop())).toEqual(['lnds_menu.mp3']);
  });

  it('Data Saver plays the small file of every WAHALA! track (menu, district, Sudden Death, boss)', async () => {
    const ctx = new FakeContext();
    const buses = createBuses(ctx, VOL, false);
    const files: Record<string, unknown> = { [`${BASE}music/manifest.json`]: raw };
    for (const t of manifest.tracks) {
      files[`${BASE}music/${t.file}`] = 'x'.repeat(4000);
      if (t.lite) files[`${BASE}music/${t.lite}`] = 'x'.repeat(2000);
    }
    const s = server(files);
    const media = mediaFactory();
    const player = createMusicPlayer(ctx, buses, {
      fetch: s.fetch,
      probe: (u) => s.fetch(u).then((r) => r.ok),
      createElement: media.create,
      rand: createRand(5),
      baseUrl: BASE,
      candidateMode: 'off',
      lite: () => true,
      onError: () => undefined,
    });
    await player.load();
    const srcs = (): string[] => media.sounding().map((e) => e.src);
    expect(srcs()).toEqual([`${BASE}music/lite/lnds_menu.mp3`]);
    player.startMatch('rumbleOshodi');
    expect(srcs().some((u) => u.endsWith('lite/dist_oshodi.mp3'))).toBe(true);
    player.setVariant('suddenDeath');
    expect(srcs().some((u) => u.endsWith('lite/dist_oshodi_sd.mp3'))).toBe(true);
    player.setVariant('boss2');
    expect(srcs().some((u) => u.endsWith('lite/lnds_boss_2.mp3'))).toBe(true);
    for (const arena of ALL_BOARDS) player.startMatch(arena);
    expect(srcs().filter((u) => !u.includes('/music/lite/'))).toEqual([]);
    for (const t of manifest.tracks) expect(t.lite, t.id).toBe(`lite/${t.file}`);
  });
});
