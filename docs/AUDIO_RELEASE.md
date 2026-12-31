# WAHALA! final approved audio (decisions AU4, RC29)

**Current state (2026-12-31, decision RC29):** the eight WAHALA! songs are the only music in the game. Sections 1, 2, 5 and 9 describe it. Sections 3, 4, 6-8, 10 and 11 are the November hand-over records: where they mention Pixabay tracks or fallbacks, that has been superseded.

Branch `audio/wahala-production-soundtrack-v1`, based on production `claude/wahala-stitch-uiux-v1` at `31d583b` (merged in; nothing newer existed when this was written). **Not merged, not deployed; Architecture owns the release.** Everything the founder approved (2026-11-25: the seven mastered district songs and the *Lagos No Dey Sleep* package) is now ordinary shipped audio on this branch, through the existing engine: no second audio system, no new playback path. No song was generated or changed for this handoff; the creative approval is not reopened.

Rights: released on the founder's documented authorisation (2026-11-25), **not** a legal clearance; see section 10, `docs/AUDIO_PROVENANCE.md` and `docs/AUDIO_RIGHTS_ASSESSMENT.md`.

## 1. What plays when

| Situation | Music | Mechanism |
| --- | --- | --- |
| Main menu | `lnds_menu` (Lagos No Dey Sleep instrumental loop) | `manifest.menu`, played by the existing menu scene |
| City Rumble match | the selected arena's own district song (section 2) | `playlists.arenas[rumbleX]` |
| City Rumble Sudden Death | that song's own intensified loop (`dist_<family>_sd`), entered on the same beat phase | `variants.suddenDeathFor[family]`, `musicVariantFor(state)` from the authoritative sim state |
| Campaign boss fight | `lnds_boss_1..3` (stalking, engaged, all-out), by mission phase and hits taken | `variants.boss`; the three share one 16-bar grid and switch at the same playback position |
| Match result | `win_sting` / `lose_sting` = `lnds_victory.mp3` / `lnds_defeat.mp3` (the synthesised `draw_sting` stays) | `public/audio/slots.json` |
| Standard arenas (nine), raids and campaign areas | the song of their district (section 2) | `playlists.arenas[id]` |
| Test boards, and any arena whose own song cannot load | the seven district songs in rotation | `playlists.default` |
| Gameplay effects | the synthesised engine, plus the new generator / combat / movement / UI / boss / warning sounds of AU2 | `src/audio/recipes`, `eventRouter.ts` |

The generic *Lagos No Dey Sleep* rumble mix (`lnds_rumble`) and its Sudden Death are **not shipped and not wired**: no arena uses them (founder: do not replace the district songs with it). They stay in `tools/audio/candidates/lagos_no_dey_sleep_v1/` and in `?audiodraft=lnds`. Also not shipped, because the engine has no event for them yet: the logo sting and the three campaign atmosphere cues (`lnds_sting`, `lnds_camp_*`); they stay candidates (`?audiodraft`). Each is one manifest/hook addition when a hook exists.

## 2. Arena map (every id the game can start)

Source of truth: `public/audio/music/manifest.json` (`playlists.arenas`), checked for every arena id by `tests/audio/releaseWiring.test.ts` (it reads `ARENAS`, `RAID_ARENAS` and `CAMPAIGN_ARENAS`, so a new arena fails the test until it is assigned or documented).

| Song | City Rumble (A / B) | Standard arenas (C / D) | Campaign boards and raid (C / D) |
| --- | --- | --- | --- |
| Asphalt Throne (`ojuelegba`, 110 BPM) | Ojuelegba | Danfo Bus Park | South Streets, Bus Interchange |
| Oshodi Transit (`oshodi`, 124) | Oshodi | Oshodi Interchange | Orita Gate, Railside; Dispatch Depot raid |
| Mushin Heat (`mushin`, 110) | Mushin | Surulere Power Yard, Ajegunle Backstreets | Parts Row, Market Hall; Parts Storeroom raid |
| We Still Dey Move (`fadeyi`, 110) | Fadeyi | Yaba After Dark | Toll Corridor, Side Routes; Junction Tool Shed raid |
| Steel and Skin (`ebute`, 105) | Ebute-Metta | Third Mainland Checkpoint | Freight Yard; Goods Shed raid |
| Lagos Market Swagger (`lagosisland`, 110) | Lagos Island | Balogun Market, Lagos Lagoon Jetty | Ledger Lanes, Press Yards; Records Vault raid |
| Lekki Power Move (`lekki`, 110) | Lekki | Lekki Roadworks | Estate Gate, Inner Estate; Standby Plant raid |
| Lagos No Dey Sleep (`lnds`) | - | - | main menu, the three boss levels, win and lose stingers |

A, B, C and D are four start points of the **same file**, on bar lines, so sharing a song costs no extra download. The first match on an arena opens on its first start point and later matches alternate, never the same twice in a row. Rumble arenas use A and B, every other board C and D; Ajegunle and the Lagoon Jetty open on D because they share a song with another standard arena. The fits follow the song's own district, then the pack's proposals (`proposedNotApplied` in `tools/audio/candidates/lagos_districts_v1/manifest.json`); Danfo Bus Park and Ajegunle were assigned here. Third Mainland Checkpoint was rated a weak fit for *Steel and Skin* and is the first one to change if the founder wants another song there.

To move a song: edit `arenas` in `tools/audio/release/release.config.json`, run `npm run audio:release-wiring`, and update the table in `tests/audio/releaseWiring.test.ts`.

Fallbacks: when none of an arena's own files can be played (missing, 404, decode failure), the player uses the arena's `fallback` list (empty today), then the default pool; silence only if nothing at all is available. A missing Sudden Death file leaves the song playing.

## 3. Sudden Death reliability

How it works (`src/audio/music.ts`): the sim sets `match.suddenDeath`; `musicVariantFor` is a pure function of state; the engine calls `setVariant` each tick (idempotent). The player starts the Sudden Death stream **while the old song keeps playing**, and only when the new stream reports `playing` does it hand over: it seeks the new loop to the old song's place in the **bar** (`new = grid.first + ((old - old.grid.first) mod bar) + 0.04 s`, `bar = 240 / BPM`, so 124 and 105 BPM are handled, nothing assumes 110) and crossfades 1.4 s. If the stream has not started within 12 s the song simply continues. Back to normal returns to the song's own track.

Evidence: `tests/audio/releaseWiring.test.ts` runs the **shipped manifest** through the real player for each of the seven arenas: opens the right song, switches to that family's `_sd`, keeps the old stream playing until the new one is up, and lands on the computed bar phase to 1 ms; returns to the song on `normal`; a missing file falls back to Pixabay. Real browser (Chromium 1243, software WebGL, the production build with the shipped files; a scratch spec, not committed): for each of the seven Rumble arenas a match was started from the real menu, the district song (`dist_<family>_a`) played, a well-formed Sudden Death round was injected into the sim state, and the player switched to `dist_<family>_sd`, which was then playing (position advancing): Ojuelegba, Oshodi, Mushin, Fadeyi-Somolu, Ebute-Metta, Lagos Island and Lekki all passed. The wall-clock times in that run (27-46 s) are the software renderer advancing frames, not audio latency. `e2e/audio.spec.ts` (14 tests, desktop and mobile projects: unlock, only approved files requested, every shipped file decodes, a match plays its arena track, escalates, pauses, rotates) passes against the shipped manifest. **Not measured:** the real-device error in milliseconds on iOS Safari and low-end Android, and the `<audio loop>` seam; the hand-over is beat-locked, not phrase-locked (it can enter mid-phrase).

## 4. Event wiring audit

Method: `eventRouter.ts` is a `Record<SimEvent['type'], ...>` (adding a sim event is a compile error until it is routed); `UI_SOUND` is a `Record` over the `playUi` kinds; both are checked by `tsc`. `tests/audio/soundDesign.test.ts` pins the sound each combat / boss / Sudden Death event uses.

| Item | Before | Now |
| --- | --- | --- |
| Menu music | silent menus (empty `menu` list) | `lnds_menu` |
| Menu click / back / start / countdown / go | wired | unchanged |
| Confirmation (campaign upgrade bought / refunded) | click | `ui_confirm` (`session.ts`) |
| Error (upgrade refused, nothing to refund) | back | `ui_error` (`session.ts`) |
| Ready screen | click | `ui_ready` (`menuContinue` when the next screen is Ready) |
| Pause / resume | silent (no sound existed) | `ui_pause` / `ui_resume` from `MatchController.setPaused`, once per real change; the match itself stays silent while paused (`tests/app/pause-audio.test.ts`) |
| Footsteps, punch, knockback, hurt, boss entrance / wind-up / impact / exposed / shield / down, jammer, Sudden Death rise, crush debris | borrowed sounds | their own synthesised sounds (AU2), unchanged here |
| Logo sting, campaign atmosphere cues | n/a | not wired (no engine event); see section 1 |

Not audited by ear; the matrix is from code and tests (`docs/AUDIO_COVERAGE.md` has the full table).

## 5. Package, checksums, how to rebuild

Shipped files (38): 14 district MP3s and 14 Data Saver MP3s, 4 + 4 for the menu and boss, 2 stingers. Total **30.4 MB standard + 15.2 MB Data Saver + 0.16 MB stingers = 45.7 MB**; with the voices the whole `audio/` folder is 46.5 MB (it was 126 MB with the Pixabay music); a player downloads one song and, only when needed, its Sudden Death loop, never the whole set.

- `tools/audio/release/SHA256SUMS`: SHA-256 of every shipped file. `npm run audio:release-verify` checks them from a clean clone (also checks every listed track and its Data Saver file exist, the Data Saver file is smaller, every arena/variant id exists).
- `tools/audio/release/audio-release.json`: the integration manifest (file, bytes, SHA-256, kind; arena map; Sudden Death map; boss; menu; stingers; what is not shipped).
- `tools/audio/release/release.config.json`: the only wiring input (which approved tracks play where). `provenance.json`: sources, hashes, tools, unresolved rights items.
- `npm run audio:release-wiring` rewrites the manifest, slots and records from the config without touching a single MP3; `npm run audio:release-check` fails when they differ (runs from a clean clone, and in the unit suite). `npm run audio:release-build` also copies the MP3s from the packs and needs the founder's masters.

Rebuilding the masters themselves from the founder's recordings: `tools/audio/production/build_districts.sh WAHALA_Seven_District_Soundtracks_VERIFIED_2026-11-24.zip [fadeyi_instrumental.wav]` (verifies the ZIP against its SHA-256 manifest first), `tools/audio/production/make_candidates.py` for the *Lagos No Dey Sleep* pack (steps in `docs/AUDIO_PRODUCTION.md`), then `npm run audio:release-build`. The pipeline is scripted with fixed loop points in `report.json`, but source separation (Demucs) and MP3 encoding are not guaranteed bit-identical across machines or library versions: **the SHA-256 list pins the shipped bytes, not the build**. The source recordings are not committed (rights); keep them with the generation history.

## 6. Mobile performance, Data Saver, lazy loading

- Nothing is downloaded before it is needed: at start the player fetches the manifest (about 25 KB), HEAD-probes each distinct file once (A and B share one probe; 32 probes now against 14, headers only), and opens the menu theme (0.56 MB, 0.28 MB with Data Saver). A match fetches its arena song (standard 2.7-3.7 MB, Data Saver 1.4-1.9 MB) and, only when Sudden Death starts, its loop (0.74-0.88 MB, Data Saver 0.37-0.44 MB). Boss music (0.56 MB / 0.28 MB each) loads on the boss level.
- Music Data Saver plays the `lite/` file of **every** new track (tested for menu, district, Sudden Death and boss). Existing behaviour is otherwise unchanged (a failing lite file falls back to the full file).
- Playback is the existing streamed `<audio>` player: no decoded buffers in memory, no new Web Audio nodes.
- Open: the extra 45.7 MB in a public repository / GitHub Pages deploy (cache and clone size); decide whether to keep the files in the repo or move them to a CDN at commercial release (`docs/AUDIO.md`).

## 7. Source files changed

Engine / app: `src/audio/playlist.ts` (manifest may carry `startAt`, `grid`, `family`, `syncGroup`, `variants`, per-arena `fallback`; `url` / `candidate` / `liteUrl` are still never read from a manifest), `src/audio/candidates.ts` (overlay keeps shipped variants and fallbacks), `src/audio/music.ts`, `src/audio/musicState.ts`, `src/audio/engine.ts`, `src/audio/eventRouter.ts`, `src/audio/footsteps.ts`, `src/audio/stateLoops.ts`, `src/audio/recipes/production.ts` and `recipes/index.ts` (AU2, AU3), and **three small app edits** in Architecture-owned files: `src/app/ports.ts` (the `playUi` kind union), `src/app/MatchController.ts` (one line in `setPaused`), `src/app/session.ts` (three lines: confirm / error / ready). Data: `public/audio/music/manifest.json`, `public/audio/slots.json`, 38 audio files, `public/audio/LICENSES.md`, `public/audio/README.md`. Tests: `tests/audio/assets.test.ts` (updated deliberately), `playlist.test.ts`, `samples.test.ts`, `musicVariants.test.ts`, `engine.test.ts`, new `releaseWiring.test.ts`, `candidates.test.ts`, `districtMusic.test.ts`, `soundDesign.test.ts`, `tests/app/pause-audio.test.ts`. Tools / docs: `tools/audio/` (production, candidates, release), `package.json` (five `audio:*` scripts), `docs/AUDIO*.md`, `docs/DECISIONS.md` (AU1-AU4), `CLAUDE.md`.

## 8. Instructions for Architecture: merge and validate

1. Fetch your latest production branch. This branch already contains `31d583b`; merge `audio/wahala-production-soundtrack-v1` into a **trial branch** first (not your running branch). Expected conflicts: `docs/DECISIONS.md` and `CLAUDE.md` (append-only rows, keep both) and, if you changed them, `src/app/session.ts`, `MatchController.ts`, `ports.ts` (the audio edits are 1-3 lines each; re-apply by hand if needed: `playUi` kinds in `ports.ts`; `setPaused` plays `pause` / `resume` on change; `campaignBuyUpgrade` / `campaignRefundUpgrades` use `confirm` / `error`; `menuContinue` uses `ready` when the next screen is Ready).
2. `npm ci && npm run check` (typecheck, lint, all unit tests incl. `tests/audio/*`, build). Then `npm run audio:release-verify` (must print `ok`).
3. Run the browser suite on your CI (`e2e/`); this branch ran the unit suite and a scratch real-browser check, not the 14-shard e2e run. Expect no e2e change; anything asserting empty menus, silent `slots.json` or the old arena music would be stale.
4. Manual, on a phone and on desktop: title screen plays the menu theme after the first tap; each of the seven City Rumble arenas plays its own song; force Sudden Death on each (the sim timer or a short match) and listen for the swap on the beat; campaign boss fight plays boss music and escalates; win and lose stingers; Data Saver On: check in DevTools Network that only `music/lite/*.mp3` loads; pause / resume ticks; mute really silences.
5. Rollback is deleting the new `tracks`, `menu`, `variants` and `fallback` entries (or `git revert` of the promotion commit); the Pixabay entries and files are untouched, so the previous behaviour returns.
6. Do not run `audio:stage-candidates` in CI or release; `?audiodraft` remains an opt-in audition of the files that are not shipped.

## 9. The former Pixabay audio

Removed from the release on 2026-12-31 (decision RC29): 14 tracks, their Data Saver copies and all 15 manifest entries. The source files and their former assignments are kept, unshipped, in `tools/audio/archive/pixabay/`.

## 10. Unresolved blockers (stated, not hidden)

**Commercial release blockers (founder / counsel, nothing the code can fix):**
1. Commercial-use rights of the Gemini / Lyria recordings and of the mastered derivatives are unverified (the exact product, tier and terms; Google's terms pages were unreachable from the build environment). The manifest tags every track `rights review pending`.
2. Watermark / AI-content disclosure duties (store and platform policies) not checked.
3. No similarity / clearance check against existing songs, lyrics and titles.
4. Copyright in AI-generated music is unsettled; exclusivity is not guaranteed.
5. Generation records (account, date, prompt, model) are not in the repository: keep them.
6. The files sit in a public repository, so they are downloadable before any rights decision.

**Technical, open:**
7. Nothing was listened to by the assistant; approval is the founder's. The Fadeyi master is the Demucs stem instrumental and may carry ghost vocals.
8. Real-device verification absent: iOS Safari / low-end Android autoplay, `<audio loop>` seam on both, Sudden Death hand-over error in ms, memory and battery with the larger streams.
9. Repository and deploy weight +45.7 MB.
10. The e2e shards were not run here.
11. Builds are pinned by checksum, not bit-reproducible across machines.
12. The three "start C" standard-arena assignments and four proposed arenas are undecided (section 2).

## 11. Integration audit (decision AU5, 2026-11-25): what was verified on the integration branch

Branch `claude/wahala-audio-integration` = production `a919f04` + this branch (`9e67999`), the deploy workflow publishes the soundtrack from the publishing branch only with a complete rights record in `public/audio/release-clearance.json` (`cleared` or the founder's `founder-authorised`, `docs/AUDIO_RIGHTS_ASSESSMENT.md`). Merge: one trivial `.gitignore` conflict; `session.ts`, `MatchController.ts` and `ports.ts` merged cleanly; the existing engine, flags and online-off behaviour are untouched.

| Required behaviour | Verified by (real Chromium, production build, shipped files) |
| --- | --- |
| Menu plays the *Lagos No Dey Sleep* instrumental; silent before the first gesture | `e2e/audio-release.spec.ts` "menu": no audio request and no track before the click; `lnds_menu` playing and advancing after it |
| Each arena plays its own district song; no other arena's file is fetched | same spec, one arena in CI (the GETs were only `lnds_menu`, `dist_ojuelegba`, `dist_ojuelegba_sd`); **all seven** with `WAHALA_AUDIO_ALL_ARENAS=1` |
| Sudden Death switches to that arena's loop | seven-arena run: Ojuelegba, Oshodi, Mushin, Fadeyi, Ebute-Metta, Lagos Island, Lekki each: `dist_<x>_a` playing, then `dist_<x>_sd` playing with the position advancing, 17-25 s from the menu click, 0-1 s after the round starts |
| Boss music family | the real Oshodi boss mission: `lnds_boss_1`, then `lnds_boss_2` and `lnds_boss_3` as the mission phase advances |
| Victory / defeat cues | a won match starts the 7.49 s victory sample; a lost match starts only the 2.60 s defeat sample (matched by decoded length) |
| Existing effects still work | `e2e/audio.spec.ts` (settings, unlock, every shipped file decodes, a full match rotates and escalates), `tests/audio/*` |
| Interface sounds | wired in `session.ts` / `MatchController.ts` (confirm, error, ready, pause, resume), unit-tested; **by ear: founder phone check** |
| Pixabay tracks remain | non-replaced arenas unchanged; fallback proven: with an arena's own song returning 404 it plays `pixabay_515507`; with its Sudden Death loop missing the song keeps playing; with every music file failing the match still starts and runs without page errors |
| Music Data Saver | the saved setting picks `lite/lnds_menu.mp3` and `lite/dist_ojuelegba.mp3`; off picks the full files; persists across reloads (`e2e/data-saver.spec.ts` now reads the match track, not the menu theme) |
| Return to menu | the menu theme returns and exactly one media stream plays after the crossfade |
| Offline cache / service worker | `e2e/offline-cache.spec.ts` and `offline-cache-update.spec.ts` pass; the worker never touches audio or Range requests and installs without downloading anything |

Bytes on the wire (`docs/measurements/audio/README.md`): no audio before the first gesture; the whole first-match journey costs +1.88 MB (Data Saver off) / +0.72 MB (on) over today's build, not 45.7 MB. The player now HEAD-probes 33 files instead of 15 after the first gesture (headers only).

Checksums: `npm run audio:release-verify` passes (38 files); it is now also run by `tests/audio/releaseGate.test.ts` in the unit suite, which it was not before. `audio:release-build` / `-check` need the founder's master recordings (git-ignored) and cannot run from a clean clone.

**Unwired items, audited.** *Logo sting* (`lnds_sting`): there is no boot or logo event; the first click already starts the menu theme, so a sting there would collide with it. A sting needs a deliberate trigger (for example the title screen's first paint, before the gesture, which browsers do not allow audio for). *Campaign atmosphere beds* (`lnds_camp_calm`, `_tension`, `_alert`): the simulation has a real hook for the alert bed (`EnemyCueKind` `'alert'`, `'investigate'`, `'lost'` in `src/sim/types.ts`, emitted by the territory system when an enemy spots the player), and the briefing / map screens are natural places for the calm bed; but each changes what the player hears in the campaign, so each is a product decision, not wired here. Neither needs a new gameplay system.

**Not done / not claimed:** listening on a real phone (`docs/AUDIO_PHONE_ACCEPTANCE.md`), the `<audio loop>` seam by ear, real-device hand-over error on iOS Safari, and anything about commercial rights beyond the founder's authorisation (no legal clearance exists).
