import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseArena, exitMatch, mutate, open, openSettings, startMatch } from './helpers';

/** Records every AudioContext and every started buffer source so the test can see what really played. */
const TRACK = `
  window.__audio = { contexts: 0, started: [], errors: [] };
  const Ctx = window.AudioContext;
  window.AudioContext = class extends Ctx {
    constructor(...a) { super(...a); window.__audio.contexts++; }
  };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) {
    window.__audio.started.push({ loop: this.loop, frames: this.buffer ? this.buffer.length : 0, rate: this.buffer ? this.buffer.sampleRate : 0 });
    return start.apply(this, a);
  };
  window.addEventListener('error', (e) => window.__audio.errors.push(String(e.message)));
`;

interface Probe {
  contexts: number;
  started: { loop: boolean; frames: number; rate: number }[];
  errors: string[];
}
const probe = (page: Page): Promise<Probe> =>
  page.evaluate(() => (window as unknown as { __audio: Probe }).__audio);

/** The only audio files the game may request: the approved tracks listed in the music manifest. */
const APPROVED_FILES = new Set(
  (
    JSON.parse(readFileSync(new URL('../public/audio/music/manifest.json', import.meta.url), 'utf8')) as {
      tracks: { file: string; approved?: boolean }[];
    }
  ).tracks
    .filter((t) => t.approved === true)
    .map((t) => t.file),
);

/** The two founder-approved result stingers (sample slots in the audio root, public/audio/slots.json). */
const STING_FILES = new Set(
  Object.values(
    (
      JSON.parse(readFileSync(new URL('../public/audio/slots.json', import.meta.url), 'utf8')) as {
        slots: Record<string, { file: string }>;
      }
    ).slots,
  ).map((s) => s.file),
);
/** Tracks of the music manifest: what the player lists as available. */
const AVAILABLE_TRACKS = (
  JSON.parse(readFileSync(new URL('../public/audio/music/manifest.json', import.meta.url), 'utf8')) as {
    tracks: { id: string; file: string }[];
  }
).tracks.length;

/** The approved voice clips (public/audio/voices/recorded.json). */
const VOICE_FILES = new Set(
  (
    JSON.parse(readFileSync(new URL('../public/audio/voices/recorded.json', import.meta.url), 'utf8')) as {
      clips: { file: string }[];
    }
  ).clips.map((c) => c.file),
);

const sliderValue = (page: Page, key: string): Promise<string> =>
  page.getByTestId(`audio-${key}`).inputValue();

test.describe('audio settings, persistence and music start', () => {
  test('four independent sliders with the music-first defaults, saved between visits', async ({ page }) => {
    await open(page, '&nobots');
    await openSettings(page);
    await expect(page.getByTestId('audio-settings')).toBeVisible();
    expect([
      await sliderValue(page, 'master'),
      await sliderValue(page, 'music'),
      await sliderValue(page, 'ambience'),
      await sliderValue(page, 'sfx'),
    ]).toEqual(['85', '90', '45', '50']);
    await expect(page.getByTestId('audio-reset')).toContainText('Recommended mix');

    await page.getByTestId('audio-music').fill('20');
    await page.getByTestId('audio-ambience').fill('90');
    // changing one leaves the others alone
    expect([await sliderValue(page, 'master'), await sliderValue(page, 'sfx')]).toEqual(['85', '50']);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('wahala.audio.v2') ?? 'null'));
    expect(saved).toEqual({ master: 0.85, music: 0.2, ambience: 0.9, sfx: 0.5, voices: true });
    await expect(page.getByTestId('audio-reset')).toContainText('Use recommended mix');

    await page.reload();
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await openSettings(page);
    expect([await sliderValue(page, 'music'), await sliderValue(page, 'ambience')]).toEqual(['20', '90']);

    await page.getByTestId('toggle-voices').click();
    await expect(page.getByTestId('toggle-voices')).toContainText('off');
    await page.getByTestId('audio-reset').click();
    expect(await sliderValue(page, 'music')).toBe('90');
    expect(await sliderValue(page, 'ambience')).toBe('45');
    await expect(page.getByTestId('toggle-voices')).toContainText('on');
  });

  test('audio credits: Settings > Audio says the music and the voices are AI-generated, readable on every screen', async ({
    page,
  }) => {
    await open(page, '&nobots');
    await openSettings(page);
    const credits = page.getByTestId('audio-credits');
    const summary = credits.locator('summary');
    await summary.scrollIntoViewIfNeeded();
    await expect(summary).toBeVisible();
    await expect(summary).toContainText('music and voices are AI-generated');
    expect((await summary.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(credits.getByText(/AI-generated with Google Gemini/)).toBeHidden();
    await summary.click();
    for (const text of [/AI-generated with Google Gemini/, /Google Gemini text-to-speech/, /sound code/]) {
      const line = credits.getByText(text);
      await line.scrollIntoViewIfNeeded();
      await expect(line).toBeInViewport({ ratio: 1 });
    }
  });

  test('mute is remembered, shared by Home and Settings, and the panel is also in the pause menu', async ({
    page,
  }) => {
    await open(page, '&nobots');
    await openSettings(page);
    await expect(page.getByTestId('toggle-mute')).toContainText('Sound on');
    await page.getByTestId('toggle-mute').click();
    await expect(page.getByTestId('toggle-mute')).toContainText('Muted');
    await page.reload();
    await expect(page.getByTestId('home-mute')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('home-mute').click();
    await expect(page.getByTestId('home-mute')).toHaveAttribute('aria-pressed', 'false');
    await openSettings(page);
    await expect(page.getByTestId('toggle-mute')).toContainText('Sound on');
    await page.getByTestId('settings-close').click();
    await startMatch(page);
    await page.keyboard.press('p');
    await expect(page.getByTestId('pause-overlay')).toBeVisible();
    await page.getByTestId('pause-settings-open').click();
    await expect(page.getByTestId('pause-overlay').getByTestId('audio-settings')).toBeVisible();
    await expect(page.getByTestId('pause-overlay').getByTestId('audio-reset')).toBeVisible();
  });

  test('Restore defaults resets the audio mix and the device preferences, never the match setup', async ({
    page,
  }) => {
    await open(page, '&nobots');
    await page.getByTestId('home-play').click();
    await page.getByTestId('home-classic').click();
    await page.getByTestId('players-2').click();
    await page.getByTestId('menu-back').click();
    await page.getByTestId('menu-back').click(); // Play, then Home
    await openSettings(page);
    await page.getByTestId('audio-music').fill('20');
    await page.getByTestId('toggle-voices').click();
    await page.getByTestId('settings-tab-graphics').click();
    await page.getByTestId('quality-high').click();
    await page.getByTestId('settings-tab-access').click();
    await page.getByTestId('subtitles-large').click();
    await page.getByTestId('shake-off').click();
    // two presses: the first only asks for confirmation
    await page.getByTestId('settings-restore').click();
    await expect(page.getByTestId('subtitles-large')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('settings-restore').click();
    await expect(page.getByTestId('subtitles-off')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('shake-auto')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('settings-tab-graphics').click();
    await expect(page.getByTestId('quality-auto')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('settings-tab-audio').click();
    expect(await sliderValue(page, 'music')).toBe('90');
    await expect(page.getByTestId('toggle-voices')).toContainText('on');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('wahala.settings.v1') ?? '{}'));
    expect(saved).toMatchObject({
      quality: 'auto',
      subtitles: 'off',
      shake: 'auto',
      play: 'classic',
      competitors: 2,
    });
  });

  test('a browser with the old saved defaults gets the new mix; a chosen mix is kept until the player asks', async ({
    page,
  }) => {
    // an older version saved its untouched defaults
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) {
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem(
          'wahala.audio.v1',
          JSON.stringify({ master: 0.8, music: 0.45, ambience: 0.65, sfx: 0.85, voices: true }),
        );
      }
    });
    await open(page, '&nobots');
    await openSettings(page);
    const all = async () =>
      Promise.all(['master', 'music', 'ambience', 'sfx'].map((k) => sliderValue(page, k)));
    expect(await all()).toEqual(['85', '90', '45', '50']);

    // an older version saved a mix the player chose: it is respected (music converted to sound the same)
    await page.evaluate(() => {
      localStorage.removeItem('wahala.audio.v2');
      localStorage.setItem(
        'wahala.audio.v1',
        JSON.stringify({ master: 0.6, music: 0.3, ambience: 0.2, sfx: 1, voices: true }),
      );
    });
    await page.reload();
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await openSettings(page);
    expect(await all()).toEqual(['60', '50', '20', '100']);
    await expect(page.getByTestId('audio-reset')).toContainText('Use recommended mix');
    // one press applies the recommended mix, and it sticks
    await page.getByTestId('audio-reset').click();
    expect(await all()).toEqual(['85', '90', '45', '50']);
    await page.reload();
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await openSettings(page);
    expect(await all()).toEqual(['85', '90', '45', '50']);
  });

  test('no audio before the first gesture; only approved playlist files are ever requested', async ({
    page,
  }) => {
    const audioFiles: string[] = [];
    page.on('request', (r) => {
      if (/\.(ogg|mp3|wav|m4a)(\?|$)/i.test(r.url())) audioFiles.push(r.url());
    });
    await page.addInitScript(TRACK);
    await open(page, '&nobots');
    await page.waitForTimeout(1500);
    const before = await probe(page);
    expect(before.contexts).toBe(0); // browsers block audio until a gesture, and so do we
    expect(before.started).toEqual([]);

    await page.getByTestId('home-settings-icon').click(); // first user interaction (a menu click)
    await expect.poll(async () => (await probe(page)).contexts, { timeout: 10_000 }).toBe(1);
    await page.getByTestId('settings-close').click();

    await startMatch(page);
    await page.waitForTimeout(3000);
    const after = await probe(page);
    expect(after.errors).toEqual([]);
    expect(after.contexts).toBe(1);
    // synthesised effects and beds are fine; nothing long enough to be a music loop (> 20 s) may start
    expect(after.started.filter((s) => s.rate > 0 && s.frames / s.rate > 20)).toEqual([]);
    // only the approved playlist files and the approved voice clips listed in recorded.json may be
    // requested (probed, streamed or fetched); never anything generated or rejected
    const musicReqs = audioFiles.filter((u) => /\/audio\/music\/[A-Za-z0-9_-]+\.mp3(\?|$)/.test(u));
    const voiceReqs = audioFiles.filter((u) =>
      /\/audio\/voices\/recorded\/[A-Za-z0-9_-]+\.mp3(\?|$)/.test(u),
    );
    // the two result stingers are sample slots in the audio root (slots.json)
    const stingReqs = audioFiles.filter((u) => [...STING_FILES].some((f) => u.includes(`/audio/${f}`)));
    expect(
      audioFiles.filter((u) => !musicReqs.includes(u) && !voiceReqs.includes(u) && !stingReqs.includes(u)),
    ).toEqual([]);
    expect(
      musicReqs.map((u) => /([A-Za-z0-9_-]+\.mp3)(\?|$)/.exec(u)![1]).filter((f) => !APPROVED_FILES.has(f!)),
    ).toEqual([]);
    expect(
      voiceReqs.map((u) => /([A-Za-z0-9_-]+\.mp3)(\?|$)/.exec(u)![1]).filter((f) => !VOICE_FILES.has(f!)),
    ).toEqual([]);
    expect(new Set(voiceReqs).size).toBe(voiceReqs.length); // each clip requested once

    // the playlist player in the real browser: a match track only if an approved file is present,
    // otherwise silent; the pause menu reaches the music
    const music = () =>
      page.evaluate(
        () =>
          (
            window as unknown as { __WAHALA__: { music: () => Record<string, unknown> | null } }
          ).__WAHALA__.music() as {
            scene: string;
            track: string | null;
            available: string[];
            paused: boolean;
            rate: number;
          },
      );
    const m = await music();
    expect(m.scene).toBe('match');
    if (m.available.length === 0) expect(m.track).toBeNull();
    else expect(m.available).toContain(m.track);
    expect(m.rate).toBe(1);
    await page.keyboard.press('p');
    await expect(page.getByTestId('pause-overlay')).toBeVisible();
    await expect.poll(async () => (await music()).paused).toBe(true);
    await page.keyboard.press('p');
    await expect.poll(async () => (await music()).paused).toBe(false);
    expect((await probe(page)).errors).toEqual([]);
  });
});

interface MusicState {
  scene: string;
  track: string | null;
  arenaId: string | null;
  available: string[];
  paused: boolean;
  rate: number;
  urgency: number;
  pitchPreserved: boolean;
  position: number;
  playing: boolean;
  history: string[];
}
const musicState = (page: Page): Promise<MusicState> =>
  page.evaluate(() => (window as unknown as { __WAHALA__: { music: () => MusicState } }).__WAHALA__.music());

test.describe('the approved soundtrack in a real browser', () => {
  test('every track of the soundtrack fetches and decodes as real audio', async ({ page }) => {
    await open(page, '&nobots');
    const decoded = await page.evaluate(
      async (files) => {
        const ctx = new AudioContext();
        const out: { file: string; ok: boolean; seconds: number }[] = [];
        for (const f of files) {
          try {
            const res = await fetch(`audio/music/${f}`);
            const buf = await ctx.decodeAudioData(await res.arrayBuffer());
            out.push({ file: f, ok: true, seconds: buf.duration });
          } catch {
            out.push({ file: f, ok: false, seconds: 0 });
          }
        }
        await ctx.close();
        return out;
      },
      [...APPROVED_FILES],
    );
    const ok = decoded.filter((d) => d.ok);
    expect(ok.map((d) => d.file).sort()).toEqual([...APPROVED_FILES].sort());
    // bar-aligned loops: the seven district songs are 113-155 s, the Sudden Death, menu and boss loops 31-37 s
    for (const d of ok)
      expect(d.seconds, d.file).toBeGreaterThan(/^dist_[a-z]+\.mp3$/.test(d.file) ? 110 : 25);
  });

  test('a match plays its arena track, escalates pitch-preserved in the final 30 s, pauses and rotates', async ({
    page,
  }) => {
    test.setTimeout(420_000); // three matches on software WebGL
    await open(page, '&nobots');
    await page.getByTestId('home-settings-icon').click(); // the first gesture unlocks audio
    await page.getByTestId('settings-close').click();
    await chooseArena(page, 'danfoBusPark');
    await startMatch(page, { competitors: 2 });
    // the opponent is idle (&nobots): with the (mandatory) Wahala Crush it would be crushed before the final
    // 30 s, ending the match. This test is about the music, so the closing walls are taken out of this state.
    await mutate(page, 's.crush = null;');
    await expect
      .poll(async () => (await musicState(page)).available.length, { timeout: 30_000 })
      .toBe(AVAILABLE_TRACKS);
    // the first bus-park match opens with the bus park's starting track, and it really plays
    await expect
      .poll(async () => (await musicState(page)).track, { timeout: 30_000 })
      .toBe('dist_ojuelegba_c');
    await page.evaluate(() => {
      (
        window as unknown as { __WAHALA__: { controller(): { frozen: boolean } } }
      ).__WAHALA__.controller().frozen = false;
    });
    await expect
      .poll(async () => (await musicState(page)).position, { timeout: 30_000 })
      .toBeGreaterThan(0.5);
    const playing = await musicState(page);
    expect(playing.playing).toBe(true);
    expect(playing.pitchPreserved).toBe(true);
    expect(playing.rate).toBe(1);

    // fast-forward to 0:16 left, then play one second through the real audio path: tempo is up, pitch kept
    await page.evaluate(() => {
      const w = (
        window as unknown as {
          __WAHALA__: {
            controller(): { frozen: boolean };
            getState(): { config: { match: { durationTicks: number } }; match: { playTicks: number } };
            stepTicks(n: number): void;
            advance(n: number, drawLastOnly?: boolean): void;
          };
        }
      ).__WAHALA__;
      w.controller().frozen = true;
      const s = w.getState();
      w.stepTicks(s.config.match.durationTicks - 16 * 60 - s.match.playTicks);
      w.advance(60, true); // the music hears every tick; drawing all 60 at once buried slow runners (FC-6)
    });
    const late = await musicState(page);
    expect(late.urgency).toBeGreaterThan(0.4);
    expect(late.rate).toBeGreaterThan(1.03);
    expect(late.rate).toBeLessThan(1.06);
    expect(late.pitchPreserved).toBe(true);

    // pause reaches the music; resume continues
    await page.keyboard.press('p');
    await expect(page.getByTestId('pause-overlay')).toBeVisible();
    await expect.poll(async () => (await musicState(page)).paused).toBe(true);
    await page.keyboard.press('p');
    await expect.poll(async () => (await musicState(page)).paused).toBe(false);

    // quit, then another arena: its own starting track; back to the bus park: its own song again, tempo reset
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-overlay')).toBeVisible();
    await exitMatch(page);
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await chooseArena(page, 'balogunMarket');
    await startMatch(page, { competitors: 2 });
    await expect
      .poll(async () => (await musicState(page)).track, { timeout: 30_000 })
      .toBe('dist_lagosisland_c');
    expect((await musicState(page)).rate).toBe(1);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-overlay')).toBeVisible();
    await exitMatch(page);
    await expect(page.getByTestId('menu-home')).toBeVisible();
    await chooseArena(page, 'danfoBusPark');
    await startMatch(page, { competitors: 2 });
    await expect.poll(async () => (await musicState(page)).history.length, { timeout: 30_000 }).toBe(3);
    const third = await musicState(page);
    expect(['dist_ojuelegba_c', 'dist_ojuelegba_d']).toContain(third.track);
    expect(third.rate).toBe(1);
  });
});
