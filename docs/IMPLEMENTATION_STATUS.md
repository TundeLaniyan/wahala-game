# WAHALA! implementation status

_Last updated at the end of the autonomous Phase 1 build session. Everything below was verified by the commands listed under "Verification". Nothing is claimed that was not run._

## Release candidate (branch `claude/modest-gates-2s0rqu`, docs/RELEASE_CANDIDATE.md, decisions RC1-RC31 in the section "Release candidate integration")

- Production plus the hosted beta, Career Stage B, team modes, hazard polish, loadouts and UI refinement on one branch. **Not merged into the publishing branch, not deployed.** The feature matrix, evidence, release and rollback steps are in `docs/RELEASE_CANDIDATE.md`.
- New on this branch: Squad Skirmish and Hold the Junction as normal modes offline and in private rooms, the `RUMBLE_TEAM_LOCKOUT` flag, guest recovery codes, loadouts saved to the account with six outfit looks that other players see, tester feedback and stricter evidence rules in the Test Centre, the 21-mission campaign chain, and the hosted page fix.
- **Deployment:** handed over in `docs/DEPLOYMENT_HANDOVER.md` (verified code `bea586fc`; no more hosted CI, RC31).
- **Open:** no person and no physical phone has played this build; no rented server has been measured; the soundtrack is final but not legally cleared (similarity unchecked, some voice records missing: `docs/AUDIO_CLEARANCE.md`).
- Final stabilisation: FC-6 closed (a test-tool defect, RC20), a crate could block a campaign objective (RC22), readable punches for two bosses (RC24), the Ebute Metta rail timer (RC25), the Landlord and Bayo introduced (RC23), the audio clearance record (RC26).
- **Final soundtrack (RC29, RC30):** the eight WAHALA! songs and 47 voice clips are the only audio files (85, 46.5 MB); the Pixabay music is out of the build and archived; every arena, raid and campaign area plays the song of its district; the game credits music and voices as AI-generated.

## Team-combat experiment, round 2: same-target lockout A / B / C + phone preview (same branch, docs/TEAM_LOCKOUT_EXPERIMENT.md, decisions TL1-TL7)

- **Experimental, local Test Lab only. Not merged, not deployed, no PR.** Round 1 (attacker recovery) did not test the founder's proposal; this round shortens the **same-target lockout**: A shipped (Punch 3.0 s, Shove 3.0 s, Daze Punch 4.0 s), B 2.0 / 2.5 / 3.0 s, C 1.5 / 2.0 / 2.5 s. Chosen by `settings.combatProfile` (server-chosen online, Test Lab card or pause menu locally, live without a rebuild); only a Team Rumble reads it.
- **Audit (measured):** the lockout is per attacker per victim, not shared across teammates; the daze immunity IS shared; B has no input buffer; Daze Punch's own 4.0 s recovery binds, so its lockout alone changes nothing.
- **New safeguard:** a shared 30-tick control-free window after any daze or carry (B and C only; stacking during control unchanged). Without it a mixed team of three left the defender 2-5 ticks between control runs (shipped game: 32); with it 34.
- **Evidence:** `npm run team-lockout` (docs/TEAM_LOCKOUT_MEASUREMENTS.md), `tests/team-lockout.test.ts` (29 tests), `server/test/team-experiment.test.ts`, `e2e/team-experiment.spec.ts`. Result: B and C make a lone supporter re-hit sooner (Punch 1.3 to 1.6 to 2.0 hits per fuse) but do not change kill share, escape slack or a pair's output; no profile is adopted.
- **Phone preview:** `npm run phone` builds the offline game, serves it on every network interface and prints the URL (`docs/PHONE_PLAYTEST.md`). Verified in the container only (LAN address, phone-sized browser, Test Lab card, A / B / C, live switch); not tried on a Mac or a real phone.
- **Open:** CI `E2E shard 12/14` failed on the previous commit in `e2e/audio.spec.ts` (the known FC-6 issue); no human has played; the four-body block kill is reported, not changed.

## Team-combat experiment: melee recovery A / B / C, Squad Skirmish, Hold the Junction (branch `claude/wahala-team-combat-experiment-v1`, from the beta tip `364f1a4`, docs/TEAM_COMBAT_EXPERIMENT.md, decisions TC1-TC8)

- **Experimental, local Test Lab only. Not merged, not deployed, no PR.** Nothing in the normal menu changes; the shipped 16 v 16 and the 32-fighter Free-for-All play exactly as before unless a match's settings name the experiment (`tests/team-combat.test.ts` pins the defaults).
- Root cause of the perceived melee delay (measured, not assumed): the attacker's own recovery after a Punch hit is 1 s; what a player feels as "about 3 s" is the per-target lockout (3 s Punch and Shove, 4 s Daze) plus the daze immunity, and a B press during any of these is dropped (no input buffering in the shipped game). The recovery profiles therefore speed attacks at OTHER rivals only; a second attack at the same rival is unchanged in A, B and C.
- Built: `skills.recoveryScale` (attacker's recovery only) with profiles A 1.0 / B 0.75 / C 0.6 switchable in the lab card, by `?combat=`, and live from the pause menu; the Squad Skirmish and Hold the Junction formats (spawn plans for all seven stages, junction rules, bot zone objective via the existing `guard` directive); ally / rival shape marks, minimap shapes, squad and junction HUD, the zone on the floor; server-chosen format and profile (`RUMBLE_TEAM_EXPERIMENT`, refused in production, no client message can carry it).
- Evidence: `npm run team-combat` (docs/TEAM_COMBAT_MEASUREMENTS.md): true timings, second-attack table, scrums, scripted cooperative traps, whole bot matches; `tests/team-combat.test.ts`, `server/test/team-experiment.test.ts`, `e2e/team-experiment.spec.ts` and phone screenshots in `docs/screenshots/team-combat/`.
- **Open:** no human has played either format yet (the bots' play is evidence about the rules, not about fun); the boxed-in "four bodies" kill is the shipped game's own behaviour and is reported, not changed; online play of the formats needs a server restart with the env var and a lobby of exactly the format's seat count.

## Final private-multiplayer consolidation (branch `claude/wahala-final-private-beta-v1`, docs/FINAL_INTEGRATION.md, decisions FC-1 to FC-7)

- Production `10d0b26` (live build `d164e45`) + the private multiplayer branch (`60c1a46`) + Backend Ops (`16231ba`), no textual conflicts; the semantic ones are listed in `docs/FINAL_INTEGRATION.md`. **Not merged into the publishing branch, not deployed.**
- The match server requires platform tickets in the hosted beta (`RUMBLE_REQUIRE_TICKET=1`), loads ticket verification lazily, and reports `started` / `finished` itself; the client asks for the invite code and has a separate private-beta build (`npm run build:beta`); the YOU tab lists the player's recorded matches.
- Evidence: `ops/beta/validate.sh` 257 passed / 0 failed / 0 blocked on the real Docker images; two real-browser runs (`npm run test:private-e2e`, `npm run test:beta-e2e`, the second against the hosted stack with invite-only admission and ticket-requiring match server); CI run 355 green.
- **Open:** `e2e/audio.spec.ts` second-match HUD failure (unexplained, FC-6); real phones, mobile networks and a real host (never done); capacity limit stays at 2 simultaneous matches (no new measurements).

## Okada wreck-colour hotfix and open reliability issue (2026-11-26, from production `20cc59a`)

- **Hotfix `d164e45`:** destroying an Okada threw inside the render loop (`Effects.wreck` got no chunk colours, because the Okada was allowed on the Rumble stages but missing from the break-up colour table). `src/render/wreckColors.ts` now has a colour set for every `VehicleKind` and falls back to the Danfo colours for an unknown kind; `GameRenderer` uses it. Regression test `tests/render/wreck-colors.test.ts`. Only the render table changed: no simulation, audio, menu or asset file (the published `gh-pages` diff against `20cc59a` is the five rehashed JS bundles, `index.html`, `404.html`, `sw.js` and `build.json`). Found by the private multiplayer browser run; the multiplayer branch carries the same files unchanged.
- **OPEN reliability issue (not understood, not fixed): `e2e/audio.spec.ts` "a match plays its arena track, escalates ... pauses and rotates".** The second `startMatch` of the test never shows its HUD within 120 s. Seen on production code in run 341 (shard 14, both attempts) and run 349 (shard 6, both attempts, commit `d164e45`), and on the platform branch in run 343 (shard 7). It passed in runs 339, 342, 344, 346 and in 8 of 8 local runs. Every time it was a pass on a re-run of the failed job, so it is not a regression of any commit, but the cause is unknown and a real player-facing hang (a second match that does not start) has not been ruled out. Diagnostics that print the screen, menu stack, loader state and visible overlays when the HUD does not appear (`inMatch` in `e2e/helpers.ts`) exist on `claude/wahala-private-multiplayer-v1` (commit `5a358d5`'s branch, file `e2e/helpers.ts`) and are not on production yet, so the run 341 and 349 failures were captured without them. Next step: bring those diagnostics to production in a test-only commit, then read the first failure that has them. Do not raise the 120 s timeout.
- **Shard timeouts:** run 349 shard 5 reached the 45-minute step limit with every test that had run passing (balance problem, `docs/CI.md`); a re-run of the failed jobs passed.

## Boss health bar and fight readability (branch `claude/wahala-boss-hud`, from `b6b2367`)

The boss mission's bar now shows his real health (the sim's hits left of three), SHIELDED vs EXPOSED vs a blocked blast, a drained segment with "HIT -1" on each real hit, and DEFEATED; board beats and a longer defeat pose come from the sim's boss events (decisions BH1-BH6). Presentation only. Screenshots in `docs/screenshots/boss-hud/` (`scripts/boss-hud-shots.mjs`).
## Boss balance: Oshodi (branch `claude/wahala-boss-sim`, from `b6b2367`)

Oga Sunmola's boss fight made fair per level (decisions BB1-BB7, `docs/BOSS_BALANCE.md`): he defends his booth while shielded, every bot seat's punch winds up readably (36 / 30 / 24 ticks), the exposed boss keeps 0 / 1 / 2 generators down, his own fire or a crew generator no longer swallows the player's blast, the relays' pace is level-scaled; measured with a scripted person on the real mission (`npm run boss-measure`: Normal deaths per fight 1.5 -> 0.6, Easy won 16/16 with one life lost in all) and tested (`tests/boss-balance*.test.ts`); the other bosses unchanged.

## iOS viewport (branch `claude/wahala-ios-viewport`, from `acaeae7`)

No persistent page zoom in an iPhone landscape match: gestures blocked during play, refit after every viewport change, a zoomed page counter-scaled into view with a pause-menu escape (`docs/IOS_VIEWPORT.md`, decisions IV1-IV6); tested in Chromium iPhone emulation and Vitest, real-iPhone confirmation pending.

## Classic lighting (branch `claude/wahala-cl-night`, from `514be88`)

Every raid now wears its designed art (the table was keyed by raid id, so all six fell back to Danfo Bus Park; decision
NL1), readability measured on the rendered picture and guarded by a code index on Low and High (NL2), warnings fog-free
(NL3). One deliberately dark raid, the Records Vault night break-in (NL4-NL9): a pure lit-tile rule
(`sim/raid/light.ts`), a darkness mask in the grit patch, an always-on flashlight that follows the fighter, guard torch
beams clipped by walls, enemies hidden outside the light, the maze kept as dim silhouettes and saturated red blast lanes
(NL14-NL15). Light-based detection is live in that raid on the merged raid AI (NL10-NL13: calm torch guards notice only
on their own lit torch tiles after a 0.25-0.5 s reaction, the fighter's beam costs one tile, the dark only contact),
measured fair (8/8 completed at every level) and isolated (lit raids and every other mode byte-identical).
`docs/CLASSIC_LIGHTING.md`; screenshots in `docs/screenshots/classic-lighting/`.

## Mission guidance: briefings, objective HUD and target pins (branch `claude/wahala-cg-guidance`, from `0b89d09`)

A short visual briefing before every campaign mission (field, boss, finale and the standalone raid; compact on a replay),
the raid's instructions at the door hand-over over the held raid, the same card compact in pause, done / total counters,
a walkable-route arrow (BFS), "N/M ✓ · NEXT" notices and a glyph pin over every live target (`docs/MISSION_GUIDANCE.md`,
decisions MG1-MG9). Verified with typecheck, ESLint, the unit tests listed there and `e2e/mission-guidance.spec.ts`
(desktop and mobile); screenshots in `docs/screenshots/campaign-guidance-expansion/guidance/`.

## Ojuelegba finale: missions 19-21 (branch `claude/wahala-csa-finale`, from `60c7e08`)

The last campaign chapter (decisions FN1-FN10, `docs/CAMPAIGN_SECTOR_AI.md` "Part: Ojuelegba finale"): after the Lekki
boss, the interim beat leads home; Return to Ojuelegba (trap the patrols, blast the barrier and gate locks: two sector
gates open), Hold the Junction (keep the bus stop against two waves, wreck the control boxes a lieutenant guards) and
Break the Ring (the `controlPoints` verb on the boss recipe, in a boss sector) on three sectors of the unchanged
Ojuelegba arena; then the finale scene (routes reopen, danfo released, the Chairman escapes by the jetty). "The Landlord"
is a provisional working title (Boss variant look reused); all new lines are flagged provisional. Save v2 unchanged (hub
record + optional `interimSeen`, repaired on load); Parts and the seat bonus cover the three missions. Measured with
`scripts/finale-audit.ts` (6/6 wins per level for all three; punching 0/3). Verified with typecheck, ESLint, Prettier,
the full Vitest suite, the Playwright campaign specs and `e2e/campaign-finale.spec.ts` (desktop and mobile); three phone
screenshots reviewed.

## Campaign bosses: generator-first boss loop (branch `claude/wahala-csa-bosses`, from `4f2d2a9`)

The six boss missions keep their mechanics, ids, rewards, flags and replay modifiers, but every objective node is now
broken by blasts and EVERY broken phase exposes the boss: he walks to his anchor and is committed there while he
restores his shield; one blast costs him one of three hits (the third eliminates him); a punch only interrupts the
restore; a missed window rebuilds the same phase. Windows 26 / 20 / 15 s by level, crew called back 0 / 1 / 2, escorts
cover him on Hard; crew variants for the boss-mission bots; boss seats use the enemy telegraphs; HUD "BLASTS LEFT" and a
short hint; an anchor ring. A data-driven `BossRecipe` (`src/sim/mission/boss.ts`) for the finale boss. Reference
`docs/CAMPAIGN_SECTOR_AI.md` "Part 3. Bosses", decisions BX1-BX8, audit `npm run boss-audit`. Verified with typecheck,
ESLint, Prettier, the full Vitest suite and the Playwright specs `campaign-text`, `hud-combat` and
`mission-presentation` (desktop and mobile); no screenshots of the new anchor ring were reviewed.

## Enemy telegraphs and looks (branch `claude/wahala-csa-looks`, from `6359813`)

Presentation only (decisions SV1-SV5, `docs/CAMPAIGN_SECTOR_AI.md` "Enemy telegraphs and looks"): every match with campaign enemies draws readable punch wind-ups (filling ring, arrow, aimed tile, head clock), throw cues (sight, chevrons, X), the open window (broken cyan ring) and the stagger, on every quality rung, read from sim state; synthesised `enemy_windup` / `enemy_aim` warnings, rate-limited; the nine enemy variants dressed apart (palette, headwear, props, scale, leader ring; temporary kit). No armoured glyph yet (SV5, needs a sim field). Not merged, not deployed. Verification: listed in the final report of the branch (tsc, eslint, Vitest, build, the relevant Playwright specs, screenshots in `docs/screenshots/campaign-sector-ai/`).

Awareness markers and armour cue (branch `claude/wahala-csa-polish`, decisions SV6-SV8): brief "!" / "?" / fading three-dot marks over enemies from `enemyCue` + `state.territory.minds`, synthesised `enemy_alert` / `enemy_query` (rate-limited), the armour shield and its "needs a blast" state from `enemyHealthView`, and the browser probe `e2e/campaign-combat-readability.spec.ts` (telegraph + alert + shield in a field mission); not merged, not deployed.

## District sectors for field missions (branch `claude/wahala-csa-sectors`, from `46f0781` + `6359813`)

Reference: `docs/CAMPAIGN_SECTOR_AI.md` ("District-sector architecture"); decisions DS1-DS10. Not merged, not deployed.

- All eleven field missions play in a sector of their district (rects, 188-402 walkable tiles, 10-31 % of the district) closed by barricades drawn as danfo ranks, jersey barriers, steel gate walls, rail buffer fences and Ring checkpoint kiosks; the district layout and every other match are unchanged (no `sector` key).
- Inside a sector: hazards that leave it are off, drops / manholes / respawns / vehicle entries keep to it, the route between objectives needs no blasting; the follow camera, the overview and the minimap stay on it; the renderer builds nothing outside its clip.
- New shared leg kinds `destroyTargets` (Ring equipment only the human's blasts wreck) and `holdArea` (a zone held while enemy waves come in), with HUD words and an equipment view; not assigned to missions yet.
- `scripts/sector-ascii.ts` (authoring), `scripts/sector-shots.mjs`, `scripts/sector-perf.mjs` (with / without the sector, low / high, leak check); debug `__WAHALA__.startFieldMission`, `__WAHALA__.sector()`, `?nosector`.

Verification: `npx tsc --noEmit -p .`, `npx eslint src tests scripts e2e --max-warnings 0`, `vite build`, full Vitest (248 files, 3897 passed, 7 skipped), Playwright `campaign-sectors`, `checkpoint-clarity`, `oshodi-combat-pilot`, `campaign-expansion-smoke`, `mission-presentation` on desktop and mobile (22 passed, 2 skipped by design). Render cost measured on SwiftShader only (`docs/measurements/campaign-sector-perf.md`); no real-phone claim.

## Districts B: Ebute Metta, Lagos Island, Lekki Phase 1 field missions (branch `claude/wahala-csa-districts-b`, from `31cb5dc`)

- The five field missions re-authored (decisions DB1-DB9, `docs/CAMPAIGN_SECTOR_AI.md` "Districts: Ebute Metta, Lagos Island, Lekki Phase 1"): patrols on real lanes, switch cabinets / stamp machines / receipt presses / feeders / control points wrecked by blasts only, three hold zones, two sector gates that open between legs (Ebute sidings, Lekki east lawn), an equipment-clearing bug fixed; scripted playthroughs complete all five 8/8 at every level (field 77-136 s Normal), 67 % open field par-vs-par over the three districts; not merged, not deployed.

## Integrated release: gameplay, mobile controls, combat lab, visual polish (branch `claude/wahala-integrated-release-v1`, from `0c200a7`)

Notes per task in `docs/integrated-release/`; decisions SD-B, LI7-LI9, NV, CL-L, PS and ML in `docs/DECISIONS.md`.

- **Sudden Death:** the blast clock announces for 3 s, then folds into a one-line chip; nothing on the board takes a touch.
- **Lekki:** interlock paving on Admiralty Way only (x 20-23, y 10-29, through its Freedom Way crossing); asphalt again elsewhere.
- **Oshodi combat pilot:** integrated (Terminal Approach only) on top of the released respawn hotfix.
- **Navigation:** held-turn continuation for keyboard and gamepad, D-pad newest-wins, Large controls and vibration options.
- **Combat Test Lab:** four punch levels in the pause menu of a local City Rumble (`docs/COMBAT_TEST_LAB.md`).
- **Fighter select and story:** "Playable fighters · 3" label, radio-message cards, text-only scrolling beside story pictures.
- **Match loading:** Play / Start / Rematch / missions answer at once with a light loading screen (real steps, real model count, turn-sideways hint on an upright phone), one start per tap burst, Retry / Back on failure (`docs/MATCH_LOADING.md`, ML1-ML8).

## Campaign tactics layer (branch `claude/wahala-csa-combat`, from production `46f0781`)

Campaign-wide (field and boss missions; never raids, the Academy, Classic, City Rumble or online): perception with no
omniscience (sight, body concealment, memory, coarse hearing, a calm view cone, trap sense), one territorial state machine
(patrol / watch / investigate / alert / pursue / return, leash from the territory, no farming at the boundary), readable
enemy commitment per level with the `enemyCue` telegraph, and melee that staggers / knocks back / slows once while only a
blast finishes armoured enemies. Variants and territories on the 11 field missions; the Oshodi combat pilot is archived.
Reference `docs/CAMPAIGN_SECTOR_AI.md`, decisions SA3-SA12, drills `npm run sector-ai`. Verified with typecheck, ESLint,
Prettier and the full Vitest suite; no browser check was run on this branch.

## Tactical Trap pilot (branch `claude/wahala-tactical-trap-v1`, from the release `3e32e90`)

Academy-only pilot (`config.tacticalTrap`, decisions TT1-TT10, `docs/TACTICAL_TRAP_PILOT.md`): enemies react only to generators they saw, remembered or heard, attacks have a 0.8 s recovery, the human's punch slows (25 % then 40 %) but cannot finish, three "Generator Tactics" lessons (Agbero, Bottle Thrower, hidden generator). Pushed nowhere; no other ruleset carries the key. Verification is listed in the document.

## Oshodi Mission 1 combat pilot (branch `claude/wahala-oshodi-combat-pilot-v1`, from the release `b55e95f`)

Reference: `docs/OSHODI_COMBAT_PILOT.md`; decisions CP1-CP12. An experiment for founder playtesting: not merged, not deployed, gated to `oshodi.approach` only (`sim/mission/combatPilot.ts`).

- One pilot punch against enemies for every fighter (2-3 punches for ordinary enemies, 5 for the heavy), every press swings, diagonal / same-tile reach, an input buffer for A and B, a placement refusal notice, readable enemy wind-ups with counter windows, stagger without stun-lock, enemies off the human's tile, blasts that drop any ordinary enemy, two extra enemies in the mission.
- Measured before / after on the real mission (`npm run combat-pilot`, tables in the doc and `docs/measurements/oshodi-combat-pilot-*.md`).

Verification: see the doc's "Tests" section. The full Playwright release suite was not run (by instruction).

## Checkpoint clarity in field missions (worker `checkpoint-ux`, from `a4fe457`)

Reference: `docs/CHECKPOINT_CLARITY.md`; decisions CK1-CK8. Not merged, not deployed. Presentation and wording only (no rule, timing or tile changed).

- Walk-through checkpoints are beacons (column, flag, ripple, a waypoint arrow over the CURRENT one; later ones faint; reached ones flash then tick); doors are a square cyan hold pad with a door icon and a hold ring.
- Objective block first in the right column: GO TO / HOLD / DEFEAT / ESCAPE / RETURN + target + "1 OF 3" + notes, and the door hold bar "HOLD 0.4 / 1.0 s" (fills / drains); "CHECKPOINT A ✓ · NEXT: CHECKPOINT B" rail notices; no boss row / boss bar in field missions; compass = current objective; minimap rings it.
- Plain leg text for all eleven field missions; Oshodi approach briefing card.

Verification: `npx tsc --noEmit`, `npx eslint src tests e2e`, Vitest field / mission / ui / app / campaign / raid / architecture / render mission markers + checkpoint beacons (66 files, 900 passed), `e2e/checkpoint-clarity.spec.ts` desktop and mobile passed, `e2e/mission-presentation.spec.ts` desktop passed; screenshots in `docs/screenshots/checkpoint-clarity/` reviewed. The full suite (`npm run check`, all Playwright) was not run.

## Classic grid: raid boards as Bomberman mazes (worker `raid-geometry`, from `a4fe457`)

Reference: `docs/CLASSIC_GRID.md`; decisions CG1-CG9. Not merged, not deployed.

- The depot, rail yard, storeroom and vault are redrawn on the classic pillar lattice (no open 3x3, open 2x2 only in a spawn pocket or a belt corner); every mechanic, id and count kept. The compact template moves one marked crate so the spawn has two ways out and every guard can reach the player.
- `raidProblems` enforces the shape rule (`src/sim/raid/shape.ts`); `tests/raid-classic-grid.test.ts` (shape, entrance escapes, enemy-spot reach on the bot board, bot board == `canPlayerEnter`, cross blasts, corridor trap vs junction escape) and `tests/input-raid-grid.test.ts` (no corner clipping on the real depot for any device; sim never moves diagonally).
- Raid pillars drawn at 72 % height so every aisle reads under the fixed camera (presentation only).
- Before / after screenshots: `docs/screenshots/classic-grid/`.

Verification: `npx tsc --noEmit` and `npx eslint src tests e2e scripts` clean; 28 targeted Vitest files (raid, input, campaign slice / sections / death-respawn, blast rules, render raid views and obstacle styles, architecture, corner / mobile movement): 563 passed; Playwright on a preview build: `campaign-expansion-smoke` "classic raid" (desktop) and `raid-render` (4 tests, desktop + mobile) passed. Full `npm run check` not run.

## Kill streaks, close combat and touch input (branch `claude/wahala-streaks-combat-input-v1`, from `8ebf3f4`)

Reference: `docs/STREAKS_AND_COMBAT.md`; decisions MI1-MI5, CB1-CB4, SK1-SK4, VG1-VG4, GK1. Not merged, not deployed.

- Touch input: presses kept through a daze / stumble / slide / trapdoor arrival, newest direction cancels an owed diagonal step, emergency escape through a blast footprint, input trace (`?debug` / `?trace`); keyboard and gamepad unchanged.
- Close attacks: Punch (Street Jab), Shove and Daze Punch are three different attacks (startup, whiff / hit recovery, per-target lockout, displacement, daze), no attacker freeze; `npm run combat-balance`.
- Fixed streak loadout 3 / 5 / 7: QUICK HANDS (18 s, +5 charges, hold-A lays), VEHICLE GENERATOR (any public vehicle, 3 s fuse from launch, thrown at 2 s, owner safe), GLOBAL KNOCKDOWN (2 s, visible, non-lethal); `npm run streak-measure`.
- Vehicles are public (character mapping removed); the Okada is a vehicle where an arena allows it.
- HUD rail cards and notices, real action names on the touch buttons, day / night checks (`e2e/streaks.spec.ts`, `tests/ui/streakContrast.test.ts`).

Verification (commits `5d165d1` for the unit / build / phone suite, `0d9be51` for the desktop suite): `npm run check` (typecheck, lint, 128 unit files: 2016 passed, 5 skipped, production build) clean; phone Playwright 111 passed, 14 skipped, 0 failed (retries off); desktop Playwright 81 passed, 43 skipped, 1 failed (`rumble.spec.ts:183`, a 15 s HUD wait under load; it passes alone in 3.5 min and passed in every earlier run). Known gaps: assists pay no reward; the Okada vehicle model is procedural (no glTF); a 4-rung bot-level check of VEHICLE GENERATOR / GLOBAL KNOCKDOWN use is only the Standard-level measurement.

## Lagos arenas, build 1: Oshodi Transport Metropolis (branch `claude/wahala-lagos-arenas-v1`, from `1e099f6`)

Founder brief of 2026-10-30 (decisions LA1-LA12 in `DECISIONS.md`; report `OSHODI_METROPOLIS.md`). The researched
Oshodi is the canonical City Rumble stage `rumbleOshodi` (it replaced the old generic Oshodi); Ojuelegba is untouched. No boss,
no new music or voice.

| Area | Delivered | Main tests |
| --- | --- | --- |
| Sim | Ten districts on 63 x 47 (the six original ones at their old coordinates plus Papa Ajao Market, the Freight Yard, the Interstate Bus Park and the Agege Motor Strip; LA17), routes direct / upper / lower, explicit spawns, 14 supplies, main-road attack lanes, traffic waves, bus-bay departures, the `train` sweep on two track lanes, up to two lethal events at once, an explicit Survival core x 21-31 / y 12-20 (LA18) | `tests/rumble-oshodi.test.ts` |
| Cover and set | 23 real-object cover families, landmark skyline (terminal canopy, expressway, skywalk spans, rail viaduct, station tower), floor with rails / crossing / bays / pitch | `tests/render/oshodi-metro-cover.test.ts`, `rumble-stage-sets.test.ts` |
| Environment | Ambient bus / danfo loops on both approach roads (opt-in boost and fair share, LA14 / LA21), the road wave's own vehicle drawn from the first tick of its warning (LA20), crowds, lights, per-tier budgets, day / night | `tests/render/oshodi-metro-env.test.ts` |
| Day / night | Same geometry; `?tod=night` review flag | `tests/render/oshodi-metro-art.test.ts` |
| Railcar presentation | Own model, lane lamps, bell + horn + pass-by (synthesised), HUD alert | `tests/render/oshodi-metro-art.test.ts`, `tests/audio/*` |
| Browser | Desktop and phone start, HUD alert, night look | `e2e/oshodi-metro.spec.ts` |

**Replacement (2026-10-30, founder decision, LA1 / LA11 / LA12):** this stage is now the canonical `rumbleOshodi` and the
old generic Oshodi Rush Hour is gone (code, tests, screenshots); only one Oshodi appears in the picker. Open: a
player-facing night switch, local review of the geography (`OSHODI_METROPOLIS.md` section 6).

## Ebute Metta West: the Ebute-Metta City Rumble arena expanded westward (branch `claude/wahala-lagos-enhancement-v1`)

Report: `docs/EBUTE_METTA_WEST.md`; decisions EW1-EW10. Pure board data and presentation; no rule, hazard style, bot or camera change. Not deployed.

| Area | Status | Proof |
| --- | --- | --- |
| Board | Done: 55 x 39 -> 75 x 39 (`EBUTE_WEST_DX` = 20 new columns on the west), non-wall tiles 1,329 -> 1,774 (+33.5 %); the original board is kept tile for tile (pinned fixture) and shifted with `ebuteX`; four new districts (Abule Ijesha Lanes, Apapa Road, Ilogbo Quarter, Otumara Waterfront), ten in all; Murtala Muhammed Way carries on west as Apapa Road with the traffic / truck sweeps edge to edge; rail corridor and the track-free route unchanged | `tests/ebute-west.test.ts`, `tests/rumble-stages.test.ts`, `tests/rumble-researched.test.ts`, `tests/arenas.test.ts` |
| Economy | Done: 27 supplies (13 / 13 / 1 per Team Rumble half), 6 new traps, 2 barriers, 2 lagoon washes; the Team half of open floor is 17 % smaller in the west (EW5, tolerance 0.20 for this arena) | `tests/ebute-west.test.ts`, `tests/rumble-economy-evolution.test.ts` |
| Art | Done: six new cover families (older plastered houses, walled compounds, trailers and tankers, hoarding shop, canoe slips, spur signal post) plus the shared workshop, a west palette and generic invented signs, drain slabs / road words / the disused spur on the floor, west lagoon canoes and jetty, two west crowds | `tests/rumble-researched.test.ts`, `tests/render/*` |
| Campaign | Same Ebute missions on the same tiles (coordinates shifted through `ebuteX`); lives / respawn / UI untouched | `tests/mission-*.test.ts`, `tests/field-*.test.ts`, `tests/campaign-*.test.ts` |
| Not done | Real-geography research used search summaries only (the fetch tool could not open the news hosts); Abule Ijero unverified and unused; the west Team half is smaller; no new map anchors (rule: exactly three) | `docs/EBUTE_METTA_WEST.md` sections 2, 6, 11 |

## Ojuelegba identity pass: audio completion, A-hold detonation, trap readability (branch `claude/wahala-ojuelegba-identity-pass-v1`)

Founder brief of 2026-10-28 (decisions OJ1-OJ6 in `DECISIONS.md`). On top of the approved visual commit `592b409`
(unchanged). No map, spawn, camera, traffic or combat-balance change. Release branch: `claude/wahala-stitch-uiux-v1`.

| Area | Delivered | Main tests |
| --- | --- | --- |
| Voice clips | The last 17 founder clips (crowd reactions, market and fare exchanges) through `import_voices.py --add`: all 47 planned lines now have an approved clip; the 30 shipped clips re-encoded bit-identically; no music or manifest change | `tests/audio/assets.test.ts`, `e2e/voices.spec.ts` |
| Button A | Tap = generator, hold = Remote Detonator (same 0.4 s threshold and rules as B's hold; B keeps both jobs); a quick tap never detonates, a hold never drops a generator; ring + `HOLD: BOOM!` on touch, `HOLD A` chip with a fill on keyboard / gamepad | `tests/input-two-buttons.test.ts`, `e2e/game.spec.ts` (A and B hold) |
| Trap readability | Amber glossy oil spill and a rubble / fracture pothole with caution rims, contact ring and droplets, `Stumble` + a fall that lasts as long as the sim's slide / daze and a recovery to standing, new `oil_slip` sound; trap rules and size unchanged | `tests/render/trap-feedback.test.ts`, `tests/endgame-traps.test.ts`, `tests/audio/*` |
| Traffic | Untouched; verified by the existing suites | `tests/stage-hazards.test.ts`, `tests/living-env.test.ts`, `tests/vehicles.test.ts`, `tests/rumble-ojuelegba.test.ts` |

Verification (container: software WebGL): `npm run check` clean (typecheck, eslint, `vitest run`: 100 files, 1490 passed,
5 skipped, 0 failed; production build ok). Playwright locally: `game.spec` A and B hold, `mobile`, `tutorial`, `audio`,
`voices` specs passed on desktop and phone (the full suite runs sharded in CI on the pushed commit). A real-browser
screenshot pass of the oil slick and pothole (contact, fall, recovery) showed no page errors. Known and untouched:
the music file `pixabay_496406` is not installed (its slot is skipped). Not measured: physical phones.

## City Rumble Evolution V1 (branch `claude/wahala-rumble-evolution-v1`, from `408fb4d`)

Founder brief of 2026-10-26 plus the late research pack (report and contracts: `RUMBLE_EVOLUTION.md`; research
verdicts: `RUMBLE_RESEARCH_DIGEST.md`; roadmap: `RUMBLE_ROADMAP.md`; decisions: `DECISIONS.md` section RE). One lead
plus five parallel workstreams in separate worktrees, all merged. Classic Battle is unchanged. Not published to Pages.

| Area | Delivered | Main tests |
| --- | --- | --- |
| Radial blast (Rumble) | One shared footprint (`sim/systems/blastShape.ts`): grid disc `dx^2+dy^2 <= R^2+R`, wave + line-of-sight cover, Hot Fuel, Square Blast successor; flames, `previewBlast`, voice warning and bots all use it; Rumble-only switch radial (default) / cross | `tests/radial-blast.test.ts`, `tests/ai/radial*.test.ts`, `e2e/rumble-evolution.spec.ts` |
| Generators and rewards | Two starting generators in Rumble; radius cap 5, square cap 6 (no dead ladder rungs); eight marked `$` supply crates per stage (finite, public marking); measurement harness `scripts/rumble-metrics.ts` | `tests/rumble-economy-evolution.test.ts`, `tests/economy*.test.ts` |
| Assisted movement | Input-layer only: early turns (2 tiles), sidestep, diagonal-thumb wish, switch settling, danger-safe substitutions; `moveAssist` auto / on / off in Settings | `tests/input-assist*.test.ts`, `e2e/mobile.spec.ts` |
| Bots | Radial-aware danger maps, cover, worst-chain placement, two-generator cut-offs, supply interest; Classic decisions byte-identical | `tests/ai/*`, `tests/modes-bots.test.ts`, `tests/economy-ai.test.ts` |
| Ojuelegba | Five districts (45 x 33, non-mirrored) on the research link graph, breach partition, merged-object cover, deck cutaway, attack lanes, Danfo pull-out | `tests/rumble-ojuelegba.test.ts`, `tests/rumble-stages.test.ts`, `tests/render/ojuelegba-cover.test.ts` |
| Living environment | `StageEnvironment` contract, ambient traffic off the board, protected crowd zones with reactions, budgets per tier, departure hazard with escape guard | `tests/living-env.test.ts`, `tests/render/env-plan.test.ts`, `tests/stage-hazards.test.ts` |

Verification (container: 4 cores, software WebGL):
- `npx tsc --noEmit`, `npx eslint .`: clean. `npx vitest run`: 98 files, 1469 passed, 5 skipped, 0 failed. `npm run build`: ok.
- Playwright, every spec on the release build, desktop + phone: 113 passed, 27 skipped (project-specific), 0 failed.
- Final legacy vs evolution bot measurement: `docs/measurements/rumble-evolution-final.md` (summary in
  `RUMBLE_EVOLUTION.md` L.2).
- Not measured: physical phones (frame rate, touch feel), human playtests, recognition review. Limits: L.4.
## CI: parallel browser shards and gated releases (branch `claude/wahala-ci-parallel-shards`, from `408fb4d`)

Founder brief of 2026-10-26: end the two-hour CI cycles without weakening the checks. CI/CD only; no gameplay,
balance, visual or menu change. Full description, admin steps and measured runs: `docs/CI.md`.

| Area | Delivered | Verified by |
| --- | --- | --- |
| Pipeline | Plan + parallel fast checks (typecheck/lint, Vitest, one `vite build` artifact) -> 8 E2E shards on separate runners serving that build -> merged report -> `CI gate` -> deploy | CI runs 103-109 |
| Shards | `--test-list` lists balanced by the last passing run's per-test durations (`scripts/ci/shards.ts`), `--fully-parallel`, 1 worker each; browser + apt packages cached once per runner image | runs 105-107 |
| Report | Blob reports merged into one HTML (screenshots, retry traces) + JSON; fails unless every listed test ran exactly once; totals, flaky tests, per-job durations, wall clock in the run summary (`scripts/ci/report.ts`) | run 103 (128/128), 106-107 (130/130), 108 (2 failures named) |
| Release safety | Deploy only after the gate, from the tested `dist`, only from `PUBLISH_BRANCH`, only while the commit is its head, never backwards; no manual deploy trigger; cancelled or failed runs never deploy | run 102 (cancelled: gate failed, deploy skipped), run 108 (failed shards: gate failed, deploy skipped), dry-run release checks on runs 103-107 |
| Docs-only commits | Fast checks only; no browser suite, no deploy, when only docs changed since the last gate-passed commit on the same branch (`scripts/ci/plan.ts`) | run 109 (2.5 min) |
| Touch flake | The B-hold test hung 15 min when the next frame removed B (the blast also eliminates the holder) before the test's separate `pointerup`; release now in the same page task. Same path was a real phone bug (a finger on B when B leaves the HUD jammed B after a respawn): `SpecialButton` releases held fingers on unmount; e2e regression test | e2e regression test fails before / passes after; runs 106-108 |

Measured (same time of day, 15:00-17:00 UTC): old single job ~2 h at that hour (runs 99-100: 93-125 min; 63 min only
at 01:00 UTC); new pipeline 20-22 min (runs 106 and 110, 8 x 1) from push to the deploy decision. Integrated into
`claude/wahala-stitch-uiux-v1` by fast-forward (`408fb4d..a5619db`): CI run 111 passed 130/130 (0 flaky) and published
`a5619db` to gh-pages (`779d572`) 24 minutes after the push.
Remaining bottleneck: software-WebGL speed differs up to 2-3x between runners, so the slowest of 8 shards decides.
**Not done (needs a repository admin):** Pages source "GitHub Actions" + a `github-pages` environment branch rule
for `claude/wahala-stitch-uiux-v1` only, which is what stops the old branches' workflow copies from publishing
(`docs/CI.md`, "Single publisher").

## Stitch menu and navigation (branch `claude/wahala-stitch-uiux-v1`, from `cd502b8`)

Founder brief of 2026-10-25: the approved Google Stitch design implemented as the real game interface (report:
`STITCH_UI.md`; decisions: `DECISIONS.md` UI1-UI11). Presentation only; the simulation is untouched.

| Area | Delivered | Main tests |
| --- | --- | --- |
| Menu flow | Home -> Game mode -> Match setup -> Fighter -> Ready -> play; Arena detour; Edit-from-Ready returns to Ready; Quick play / Review for the saved setup; pure state machine `app/menu.ts` | `tests/app/menu.test.ts`, `e2e/menu.spec.ts` |
| Real settings | Every screen writes `GameSettings` / audio prefs through `commands`; mode-specific options only; `sanitizeSettings` repairs broken saves before every start | `tests/app/settingsSanitize.test.ts`, `tests/ui/menuScreens.test.ts` |
| Screens | Home, Mode, Setup (Rumble / Classic), Arena (registry-driven, previews, hazards, rules), Fighter (registry-driven, concept art, real melee + vehicle), Ready, Settings (Audio / Graphics / Controls / Accessibility, Restore defaults), Training Academy menu, Pause (Settings keeps the match paused), Results (real outcome, standings, Rematch / Change setup / Main menu) | `tests/ui/menuScreens.test.ts`, all e2e specs |
| Input | Keyboard and gamepad focus navigation (D-pad / arrows, A / Enter, B / Esc), touch | `tests/ui/focusNav.test.ts`, `e2e/menu.spec.ts` |
| Responsive | Desktop, laptop, phone portrait and landscape compositions; >= 44 px targets; safe areas; pause menu above the rotate notice | `e2e/menu.spec.ts` (six sizes) |
| Art | Key art + three fighter portraits as local WebP (`tools/ui/build_menu_art.py`: mock HUD cropped, brand marks removed); Bebas Neue + Space Grotesk bundled | `scripts/menu-shots.mjs` review |

Verification (container: 4 cores, software WebGL, Chromium 1243):
- `npx tsc --noEmit`, `npx eslint .`: clean. `npx vitest run`: 85 files, 1189 tests pass. `npm run build`: ok.
- Playwright, every spec on the release build in both projects (desktop 1280x720, phone 844x390): 96 passed in the
  two-worker run; the failures were two spec bugs (fixed), an entrance-animation measurement (fixed: `settled`) and
  load-starved HUD refreshes, and every one of them passes in a one-worker rerun. The voices test now looks up the
  reaction it checks instead of the last line (ambient street talk can follow it); the interrupt is still asserted.
- Screenshots of every screen at 1440x900, 1280x720, 390x844, 844x390 and 667x375 reviewed (`scripts/menu-shots.mjs`;
  a selection in `docs/screenshots/stitch-ui/`).
- GitHub CI run 100 on `e3dfac8` (2026-10-26): typecheck, lint, unit tests, build and the full Playwright suite (128
  tests, desktop + phone) passed; `deploy-preview` then published `gh-pages` commit `be5ec5a`, whose `build.json` names
  `e3dfac8` on `claude/wahala-stitch-uiux-v1`. (Run 99 on `f6376af` passed every test it reached but hit the old
  120-minute e2e step limit, so it published nothing; the limit is now 170 minutes.)
- Not measured: frame rates on physical phones.

## V2 gameplay revolution and City Rumble V2 (branch `claude/wahala-gameplay-rumble-v2`, from `184837d`)

Founder brief of 2026-10-25, built by one lead plus six parallel workstreams in separate worktrees (contracts:
`V2_CONTRACTS.md`; rules: `GAMEPLAY_V2.md`; stages: `RUMBLE_STAGES_V2.md`; decisions: `DECISIONS.md` section W).
All six streams are merged. Verified on the integrated branch (commands below); nothing here is claimed untested.

| Stream | Delivered | Main tests |
| --- | --- | --- |
| A two-button combat | A = generator, B tap = context special (melee, else one-press vehicle), B hold (400 ms) = Remote; no third button on any device; contact abilities (kick / punch / disarm / pass) by walking into a generator, mutually exclusive; Carry out of normal play; auto vehicle route chooser (reaction-aware, all three vehicles, Keke turn); one-tile corner-turn buffer; bounded camera shake (off on touch / reduced motion, crush adds none, touch targets use the un-shaken camera) | `v2-contact`, `v2-special`, `v2-auto-vehicle`, `input-two-buttons`, `render/shake`, `e2e/mobile.spec.ts` |
| B AI and Classic | Seven distinct bot levels (Rookie default, mercy rule so Rookie never traps); per-bot levels in Classic, preset + mixed roster in Rumble; mandatory Wahala Crush (final tile at 0:00, ties, stage hazards cannot disable it); Mobile Test Arena 13x9 and 15x9 (experimental section); sideline spectators throwing generators (cooldown, telegraphed landing, never credited) | `ai/ordering-*`, `ai/rookie`, `crush-mandatory`, `spectators`, `ui/difficultyPicker` |
| C economy and blast | Rumble power from credited eliminations only (crates empty), reward ladder per life streak with raised Rumble caps; deterministic credit (flame, chain starter, vehicle, melee-into-hazard within 3 s, never spectators/teammates, one credit per death); Square Blast 3x3 / 5x5 / 7x7 (union with the plus, never through concrete) in sim, AI and visuals; Armour + Okada layers (one layer per tick); progression badge | `economy`, `economy-ai`, `square-blast`, `protection` |
| D modes and menu | City Rumble-first main menu with Classic Battle; Survival, Deathmatch (5 / 10 min, respawns, spawn protection, K/D/A ranking + tie-breaks), Team Rumble (Green v White up to 16 v 16, team sides, friendly-fire setting, team leaderboard); one simulation with rulesets; results screens | `modes`, `modes-bots`, `app/modes-app`, `e2e/rumble.spec.ts` |
| E Training Academy | 20 interactive lessons on the real simulation (objective, short demo, attempt, event-based completion, tips, unlimited retries, skip), progress saved locally, floor markers, mobile text in the HUD rail | `tests/tutorial/*`, `e2e/tutorial.spec.ts` |
| F five Rumble stages | Oshodi Rush Hour (default), Lagos Island Markets, Ojuelegba Underbridge, Apapa Docks (45x31), Lekki Nightworks: distinct layouts, hazards (traffic, falling goods, container drops, trucks, debris, machinery), surroundings and looks; one signature track each | `rumble-stages`, `audio/assets` |
| Lead | Contracts, 11 new voice clips (30 total), five Rumble tracks (160 kbps), V2 event sounds, voice zones for the new stages, integration fixes, e2e updates, deployment switch | `audio/*`, all suites |

Verification on the integrated branch (container: 4 cores, software WebGL):
- `npx tsc --noEmit`, `npx eslint .`: clean. `npx vitest run`: 82 files, 1164 tests pass.
- Playwright: every spec run on the integrated build in both projects (desktop 1280x720, phone 844x390), after the
  spec updates for the V2 menu; all pass (the nine-arena sweep needed its retry once, after a preview-server start
  failure).
- GitHub CI run 92 on `1d69ad4` (2026-10-25): typecheck, lint, unit tests, build and the full Playwright suite passed;
  `deploy-preview` then published `gh-pages` commit `fea5846` ("Preview build of 1d69ad4"), whose `build.json` names
  `1d69ad4` on `claude/wahala-gameplay-rumble-v2`. (Run 91 had failed on one phone-only e2e measurement - fixed - so it
  published nothing and the voice-integration preview stayed live until then.)
- Not measured: frame rates on physical phones (only software-rendered Chromium was available).

## Summary

A complete, browser-only, single-player-versus-AI WAHALA! prototype: one human against 1-3 bots in a 3D Danfo Bus Park (plus an optional trap arena), with all approved Phase 1 mechanics. No backend, accounts or database. It deploys as static files to GitHub Pages under `/wahala-game/`.

## Checkpoints

| # | Checkpoint | Status | Notes |
| --- | --- | --- | --- |
| 1 | Setup, config, CI, Pages workflow | **Done** | Vite + strict TS + React/Zustand/Three, ESLint layering rules, `ci.yml` (typecheck, lint, tests, build, Playwright) and `deploy.yml` (Pages, `/wahala-game/` base). The workflows have not been executed on GitHub yet (they run once the PR exists / after merge). |
| 2 | Deterministic simulation | **Done** | `src/sim`: movement, generators, chains, concrete/soft blocks, simultaneous eliminations, draws, two-minute timer. Seeded, fixed-step, replay-identical (tested). |
| 3 | 3D arena, controls, HUD, menus | **Done** | Three.js Danfo Bus Park, keyboard + touch + gamepad, React title/HUD/pause/results, spectator camera + skip to results, rematch. |
| 4 | Basic AI, complete matches | **Done** | See "AI" below. |
| 5 | Power-ups, upgrades, curses, drops | **Done** | Petrol, Diesel, Socket, Skates, Boots (kick), Gloves (punch/throw), Grip, Remote, Kill Switch, Okada, Voucher, Bad Fuel (3 curses), Jump Sneakers, Hot Fuel; limited death drops. |
| 6 | Carry, Remote, Kill Switch, Okada | **Done** | Carry +1 s exactly once; remote genuine mechanic with failsafe; disarmed generators still explode from flame/vehicles; Okada one-hit shield. |
| 7 | Characters, vehicles, entry selection, cumulative damage | **Done** | Three fixed character/vehicle pairs, push/shove/daze, selectable border entries (any legal border tile) by keyboard/D-pad/tap/click, Keke two-stage turn selection, 8 s window, warnings, cumulative blast damage with slow-down. |
| 8 | Medium and Hard AI | **Done** | See "AI" below. |
| 9 | Presentation, audio, mobile optimisation | **Done (audio unverified by ear)** | Procedural low-poly art, particles, comic eliminations, Pidgin captions, WebAudio music/SFX, quality presets with auto-scaling, merged static meshes, contextual touch UI, fullscreen/landscape request. |
| 10 | Wahala Crush, spectator hazards, remaining features | **Done** | Wahala Crush, crowd throws (bottle / firecracker), floor traps (Lekki Roadworks), Jump Sneakers, Hot Fuel. All optional and off by default. |

## AI

`src/ai` (`createBot({ difficulty, seed, playerId }) -> { decide(obs) -> Intent }`) sees only `observe()` output, uses the same `Intent`s, speeds and rules as a human, and is deterministic per seed.

- **Easy:** slow plans (~every 15-25 ticks), places generators without always verifying an escape, only reacts to imminent flames, ignores chains.
- **Medium:** full danger map (flames, ticking/remote/disabled generators, chain reactions, vehicle lanes, Crush and crowd landings), time-expanded path search, verifies an escape before placing, collects pickups, uses kick/punch/carry/remote/Kill Switch, push/shove/daze, and spends its Vehicle Voucher on a legal entry that cuts a rival off.
- **Hard:** everything Medium does plus checks that its escape survives a rival sealing it, looks for placements that trap a rival even without a direct hit, and times vouchers/remote detonations.

Measured with `npm run simulate -- --matches 200 --players 4` (mixed difficulties, seats rotated, seeds 1-200):

| | Easy | Medium | Hard |
| --- | --- | --- | --- |
| seat win % | 3.7 | 28.2 | 42.1 |
| eliminated by own generator % (usually a rival sealed the exit) | 36 | 23 | 25 |
| average survival | 21 s | 28 s | 32 s |
| decision cost per tick | 5 us | 9 us | 77 us |

Fixed-seed duels (in the test suite): Hard beats Medium 70 %, Medium beats Easy 91 %, Hard beats Easy 84 %. Average match 36 s, 1 of 200 timed out. Crush + crowd throws batch (60 matches) runs without problems. **Known weaknesses:** Hard over Medium is a moderate edge (about 63 % over other seeds), partly achieved by slower Medium reactions; Easy suicides a lot by design; bots can be trapped by well-timed generators and cannot escape a one-tile corridor sealed twice; Crush / crowd / hazard behaviour is unit-tested but not tuned; difficulty ordering was measured on Danfo Bus Park only.

## Verification (what was actually run)

All commands were run in this environment (Node 22, headless Chromium with a software GL renderer):

| Command | Result |
| --- | --- |
| `npx tsc --noEmit` | clean |
| `npx eslint .` | clean (includes the layering rules: sim/ai purity) |
| `npx vitest run` | **18 files, 215 tests passed** (simulation scenarios incl. vehicles/okada/carry/remote/kill switch/crush/crowd/hazards, 80-match random-play fuzz with invariants and determinism, AI behaviour and ordering, audio with a fake AudioContext, app controller and vehicle-entry controller with fake ports, gamepad mapping, architecture layering) |
| `npm run build` | succeeds; `dist/` ~430 kB app + 552 kB three.js chunk (gzip ~137 kB each) |
| `npx playwright test` (desktop 1280x720 + landscape phone 844x390 with touch) | **30 passed, 4 skipped by design** (project-specific). Covers: title and settings, start/countdown, pause/resume/quit, keyboard movement (one tile per step), generator placement / exit / blocked re-entry / blast, own-generator elimination, spectator banner, skip to results, rematch, draw by simultaneous blast, pickup + Okada ride and loss, all three vehicles (voucher, border entry selection by keyboard, Keke turn stage, warning, driving), entry cancel/timeout, click-to-select, touch D-pad and contextual buttons, device switching, no page scroll on a phone, a full 4-player match against real Hard bots with real audio without console errors, Crush + trap arena + crowd throws together |
| `npm run simulate -- --matches 200 --players 4` | see the AI section |

Screenshots from the browser runs were inspected for layout and rendering problems (`e2e-shots/`, not committed); issues found and fixed that way include the camera never being fitted on load, overlapping touch buttons, tall pillars/walls hiding tiles, tiny characters, a Start button below the fold on phones, and unreadable flame lanes.

## Not implemented / known limitations

- **Audio has not been listened to.** The synthesised music, SFX and mix levels were verified only structurally (fake `AudioContext` tests) and by running the real engine without errors in headless Chromium. Levels, groove and the comic stings need human ears and tuning. iOS Safari audio unlock is untested.
- **Pidgin captions** are original lines written for this project; a native-speaker review is recommended.
- **Real-device performance is untested.** Headless Chromium used a software renderer (about 40-50 fps at 1280x720 on "low"). The draw-call count (~130 at Low, ~310 at High including the shadow pass), triangle count (~30-70k) and the dynamic quality scaler are designed for mid-range phones, but this must be measured on real hardware (use `?fps`).
- **Art is procedural** (primitives, canvas textures). It follows the reference direction (elevated camera, concrete pillars, crates, tyre stacks, hazard stripes, parked danfos, crowd) but is not at the fidelity of the Gemini reference. The renderer builds all models through `render/assets/*`, so glTF models can replace them without touching gameplay.
- **Characters are small on small phones** because the whole grid must fit; a zoom/accessibility option is a candidate follow-up.
- **No online multiplayer, accounts, chat, leaderboards, further arenas, City Rumble** (all LATER in the Bible).
- Exact balance numbers (fuse, range, vehicle thresholds, spawn weights, Crush schedule) are initial values awaiting playtests; see `docs/DECISIONS.md`.
- Vehicles vanish when they leave the arena at the far border (no exit animation).
- The CI/Pages workflows could not be executed from this environment.

## Playtesting focus list

1. Do the 3 s fuse, 2-tile range and 10-tick step feel right on phone and keyboard? Is dodging your own generator reliable?
2. Vehicle entry on touch: is "tap to preview, tap again / LAUNCH to confirm" clear? Is 8 s enough, and the 1.2 s warning fair?
3. Vehicle damage thresholds (Keke 4 / taxi 6 / Danfo 9): does the cumulative-blast rule read as understandable on screen (floating `-5`, slow-down)?
4. Are Easy / Medium / Hard distinct enough? Do bots ever stall, camp or suicide in a way that looks silly?
5. Pickup spawn weights and the usefulness of each pickup; are curses brief and fair?
6. Okada: is the one-hit shield obvious (HUD badge, bike model, break animation)?
7. Readability at phone size: flame lanes, generator numbers, danger previews, entry arrows.
8. Audio: mix, warnings cutting through music, the comic stings, Pidgin captions.
9. Frame rate and battery on real mid-range phones; does Auto quality settle sensibly?
10. Wahala Crush pacing (now starts at 0:45 remaining and is paced to finish exactly at 0:00; see "Gameplay corrections" in DECISIONS.md) and crowd-throw frequency.

## Backlog (from the Bible, not started)

Online multiplayer and spectators, 2v2, larger "City Rumble" mode, 5-10 arenas incl. Power Yard, ambient road traffic, best-of-N and tournament modes, more characters, glTF art pass, voice lines, real-device tuning, copyright/trademark review.

## Continuation prompt

> Continue WAHALA! from `docs/GAME_DESIGN_BIBLE.md`, `docs/IMPLEMENTATION_STATUS.md`, `docs/DECISIONS.md` and `CLAUDE.md`. First run `npm run check` and `npm run test:e2e` and read the playtest feedback in `docs/PLAYTEST_NOTES.md` (create it if missing). Prioritise fixing issues found in human playtests (controls feel, bot behaviour, vehicle readability, mobile performance, audio mix), then art quality and real-device optimisation. Keep `src/sim` pure and deterministic, keep all balance numbers in `src/sim/config.ts`, add a regression test for every bug, log every tuning decision in `docs/DECISIONS.md`, and do not add a backend or multiplayer.


## Presentation overhaul (branch `claude/presentation-overhaul`)

Gameplay rules, the simulation and the AI are unchanged (all 165 prior unit tests still pass).

- **Characters:** three rigged glTF characters (22 bones, 16 clips: idle/run/carry/ride/place/kick/throw/push/stumble/daze/cheer/win/lose/two deaths) replace the primitive figures; clip choice follows sim state and `SimEvent`s.
- **Arena:** textured modelled pillars (3 variants) and 8 soft-block variants, concrete-slab PBR floor, modelled perimeter wall (4 variants) + corner posts + spectator platforms, instanced modelled Danfos (parked and driving), taxi, Keke, Okada, generator; Lagos buildings (4), kiosks, lamps, poles, tyre stacks and barrels.
- **Crowd:** 12 posed, clothed spectator models instanced around the lot (on bleacher platforms and behind), bobbing/cheering with match excitement.
- **UI:** new typography (Anton / Barlow Condensed), title screen with a live bots-only attract match behind it, loading bar, 3D-rendered portraits for the HUD and character cards, warm vignette.
- **Audio:** music removed; synthesised SFX bank (81 sounds), engine/generator loops, crowd ambience and event-driven crowd reactions; recorded-sample override slots.
- **Verification:** see the overhaul report in the PR / final message; `npm run check` and the Playwright suite were run.

## Visual pass v3 (branch `claude/wahala-visual-v3`, based on `claude/presentation-overhaul`)

Presentation only: `src/sim`, `src/ai`, `src/input`, `src/audio`, `src/app` are untouched. Decisions V1-V9 in `docs/DECISIONS.md`.

- **Camera:** elevated three-quarter view (51 deg pitch, 44 deg FOV, re-centred fit). Unit test: every tile stays inside the HUD-free band and pointer picking round-trips every tile on desktop, landscape phone and portrait.
- **Arena:** tall pale precast pillars with blue/yellow foot bands, 1.05 m perimeter walls with pilasters (low on the camera side), smooth light concrete slabs, instanced contact shadows under every pillar/prop (grounding even with shadows off), light-pine crates, weighted destructible variety, more kiosks, shop signs and tyre stacks around the lot.
- **Characters:** stylised proportions (thicker limbs, 1.2x heads, chunkier trainers), fuller faces with lid lines, livelier idle, 8% larger, warm rim light, slot-coloured silhouettes when hidden behind scenery.
- **Okada:** 1.55x red bike with visible wheels and front end, rider seated, golden shield bubble + badge, mount pop, dismount hop, speed dust.
- **Lighting/effects:** warmer, stronger sun; tone-mapping colour grade; flames with orange body + hot core; pooled flame point lights (0/1/3 by quality); vehicle speed streaks.
- **Crowd:** 70 / 170 / 320 people (low/medium/high), watchers, conversation pairs and walkers with calm/react pose flipbooks; ankara, wrappers, kaftans, basins.
- **Tools:** `tools/viewer/gameshot.mjs` (real-game screenshots for art review).

## Gameplay corrections (branch `claude/wahala-controls-crush`)

- **Movement precision (done):** edge-triggered, buffered-once input for keyboard, touch and gamepad (`src/input/moveGate.ts`); `tests/input-movement.test.ts` (45 scenario tests across all three devices) + real-browser tap / hold checks in `e2e/`.
- **Wahala Crush rebalance (done):** starts at 0:45 remaining, final tile closes at exactly 0:00 (`tests/crush-schedule.test.ts`). The start threshold is `config.crush.startRemainingTicks`.

## Lagos audio (branch `claude/wahala-lagos-audio`)

Details and honest limits: `docs/AUDIO.md`. No simulation, AI, input or render code changed.

- **Music:** original Afrobeats-inspired loops (`match_loop` 32 bars at 108 BPM, `menu_loop`, `match_tension` stem) and win/lose/draw stings, generated by `tools/audiogen/` and loaded by `src/audio/music.ts` (menu music after the first gesture, crossfade to the match loop, tension stem for the last 30 s, sting on the result). **Not listened to.**
- **Ambience:** three generated Lagos beds (market babble, bus park, livelier chatter) via the sample slots, plus scheduled street conversations and shouted calls; stadium roars removed.
- **Spoken Pidgin:** 134 lines (reactions + conversations + conductor/hawker calls), 20 synthetic voices. **Synthetic placeholders, not Nigerian speakers, not authentic, not assessed by a human.** Slots for real recordings and a recording script are in place.
- **Settings:** master / music / Lagos ambience and voices / effects sliders, voices switch, reset; persistent; on the title screen and the pause menu (`src/ui/AudioSettings.tsx`, minimal edits to `TitleScreen.tsx`, `Overlays.tsx`, `session.ts`).
- **Not verified:** how any of it sounds; Safari/iOS (Ogg Vorbis is not decoded there, so the MP3 fallback is used; its gapless looping relies on the manifest loop points); real-device memory use (about 45 MB of decoded speech plus music buffers).
- **Verification run:** `npm run check` (typecheck, lint, 388 unit tests including 223 audio tests, production build) passes; `npx playwright test` 36 passed, 4 skipped by design (desktop + landscape phone), including the new audio spec (no AudioContext before the first gesture, menu music after it, match music at match start, four sliders with 80/45/65/85 defaults persisted across reload, mute remembered, panel on the pause menu). A real-Chromium recording of a four-bot match through the real engine and the shipped files ran without audio errors (`tools/audio/browserSmoke.mjs`).


## Unified pre-Gemini baseline (branch `claude/wahala-unified-pre-gemini`)

One branch combining the approved work; decisions U1-U5 in `docs/DECISIONS.md`.

- **Graphics:** everything from visual v3 (above) unchanged: 3/4 camera, arena materials and structures, characters, Okada, lighting/grade, flames, crowd, phone layout, GLB models and `tools/assets/` generators.
- **Controls and Crush:** everything from `claude/wahala-controls-crush` (above) unchanged.
- **Audio:** infrastructure from `claude/wahala-lagos-audio` (four persistent volumes and settings panel, music player, voice/reaction director with cooldowns and variation, manifests, licensed-recording slots, lifecycle). **No music, voice or ambience file ships**; all audible sound is the runtime-synthesised effects and crowd from before the audio branch. See `docs/AUDIO.md`.
- **Not included:** `claude/wahala-vehicles-arenas-v4` (see U5).
- **Deferred:** a 10-track music rotation (the player has one track per slot today); real voice recordings (drop-in via `recorded.json`).
- **Verification run:** `npm run check` passes (typecheck, lint, 447 unit tests in 35 files, production build); `npx playwright test` 39 passed, 5 skipped by design (device-specific specs on the other project), including real-browser 6-tick tap = 1 tile on keyboard and touch, Crush mode, all three vehicles, a full bot match, and an audio spec that no audio file is ever fetched; headless full-match check: Crush first warning at 0:45.0, first landing 0:43.8, one tile left at 0:02, final tile lands at 0:00 with a simultaneous draw and no crush events after the end (both arenas); `npm run simulate` 100 classic + 60 crush/hazard/crowd matches decided normally; desktop and phone gameplay screenshots render without console errors.

### Gemini handoff map (visual presentation of gameplay)

Rendering only reads `GameState` and consumes `SimEvent`s; no rules live there. Entry point `src/render/GameRenderer.ts`; camera `render/cameraRig.ts` (tests in `tests/render/camera.test.ts`, which also round-trip pointer picking); lighting/grade `render/lighting.ts`, `render/grading.ts`; quality tiers `render/quality.ts`; per-entity views in `render/views/` (`ArenaView`, `PlayerViews` incl. animation choice, `VehicleViews`, `GeneratorViews`, `FlameViews`, `PickupViews`, `OverlayViews`, `okadaShield`); model loading through `render/assets/library.ts` with procedural fallbacks (`characters.ts`, `vehicles.ts`, `generator.ts`, `props.ts`), crowd `render/assets/crowd.ts`, backdrop `render/assets/backdrop.ts`; effects in `render/fx/`. GLB/JPG assets are generated by `tools/assets/build_*.py` (see `docs/ASSET_PIPELINE.md`); `tools/viewer/gameshot.mjs` takes real-game screenshots.

## Cinematic camera overhaul (branch `claude/wahala-camera-overhaul`, from Gemini WIP `3c4c4b4`)

Presentation only; full report with before/after screenshots in `docs/CAMERA_OVERHAUL.md`, decisions C1-C7 in `DECISIONS.md`.

- **Camera:** default low action camera (41 deg, 38 deg FOV, ~11 units from the focus, ~7 m high - was a fixed whole-board fit at ~18.5 units/12.6 m) following the local player with damping; widens for generators/vehicles that can reach the player and for the player's own vehicle; overview establishing shot in the countdown, overview while choosing a vehicle entrance, survivors when spectating, winner close-up. Whole-arena overview on `O` / HUD map button (persisted as `cameraView`). Files: `render/cameraRig.ts`, `render/cameraDirector.ts`.
- **Gameplay config restored:** `pickups.hiddenChance` 0.4 and `arena.softDensity` 0.62 (the WIP had 0.58/0.38). `src/sim` is identical to `9db37bd`.
- **Scene:** squat pillars/soft blocks, characters 1.86 tiles, per-arena light/fog/tints (`render/arenaLook.ts`), floor markings, Ankara-wrapped market pillars, chevron-banded roadworks pillars, per-arena breakable families, Lekki construction site + crane + excavator + floodlights + skyline, market bunting + canopies, south kerbs; smaller, darker crowd set back from the walls; split-tone grade; lower flame sprites; turn dust.
- **Tools:** `scripts/gameplay-shots.mjs` captures desktop + phone gameplay frames for every arena from a running dev/preview server.
- **Verification:** `npm run check` green (457 Vitest tests, lint, typecheck, build). Playwright desktop + phone, one worker: 41/41 runnable tests pass, 0 failures; 39 needed the automatic retry because the container's single-process Chromium closes on a new context before any test code runs (same on the untouched baseline). `src/sim`, `src/ai`, `src/input`, `src/audio`, `public/` identical to `9db37bd`.

## Gritty gameplay v1 (branch `claude/wahala-gritty-gameplay-v1`, from `a734ef8`)

Report with before/after screenshots: `docs/GRITTY_GAMEPLAY_V1.md`; decisions G1-G11 in `DECISIONS.md`; audio in `AUDIO.md`.

- **Camera:** standard matches keep the whole arena on one shared screen for the entire match (fixed 46-degree three-quarter view, HUD- and touch-control-safe); the close follow camera survives as the `stadium` mode (`?cam=stadium`), unused until the 32-player stadium exists.
- **Visuals:** world-space weathering on every lit material (`render/grit.ts`), hard cinematic grade, per-arena moods and lamps, procedural per-arena floors, de-toyed pillars, heavier smoke/debris/scorch, adult head proportions; per-arena surroundings in `render/arenas/` (bus terminal, dense market, night construction site); real animated background people (`render/life/StreetLife.ts`) and atmosphere (`render/fx/Ambient.ts`); all parked vehicles are the detailed GLBs at gameplay scale; the painted cartoon-Danfo wall is retired.
- **Mandatory endgame floor traps:** waves live at 0:30 and 0:15 in every standard match, telegraphed 1.5 s ahead, only on open floor, never on the final Crush tile or its neighbours; "Early traps" option on every arena. Crush timing unchanged.
- **Music:** nine of the ten approved Pixabay tracks installed (`public/audio/music/pixabay_<id>.mp3`; #7 `pixabay_496406` not supplied, slot ready), arena playlists with starting tracks, no immediate repeat, loudness-levelled, pitch-preserved endgame tempo 1.00 -> 1.09 with a brightness lift.
- **Verification run (2026-10-23):** `npm run check` passes (typecheck, ESLint, 513 Vitest tests in 38 files, production build). `npx playwright test --workers=1` (desktop + phone): 47 of 47 runnable tests pass, 0 failures, 5 skipped by design for the other device; 45 needed the automatic retry because their first attempt died in ~0.2 s with "browserContext.newPage: Target page, context or browser has been closed" before any test code ran (the container's single-process software Chromium; same pattern recorded on the camera-overhaul baseline). Real-browser music checks: all nine tracks fetch and decode; a match plays its arena's starting track with the stream advancing and pitch preservation on; rate ~1.045 at 0:15; pause/resume; per-arena start tracks and rotation. `npm run simulate`: 60 classic matches decided (avg 36.8 s, no timeouts); 40 crush+hazard matches decided (avg 42.5 s). Desktop and phone gameplay captures of all three arenas plus trap telegraph/live frames are in `docs/screenshots/gritty-v1/`.
- **Not verified:** how the music sounds (no audio output in the container), 60 fps behaviour on a real phone, Safari/iOS.

## Nine arenas / City Rumble - visual workstream E (branch `claude/wahala-nine-arenas-city-rumble`)

Presentation only (decisions E1-E10 in `DECISIONS.md`); `src/sim`, `src/ai`, `src/app`, `src/audio`, `src/render/arenas`, `arenaLook.ts` and `TitleScreen.tsx` untouched.

- **Camera:** fixed whole-arena view re-composed at 42 degrees through a 31-degree lens (desktop distance 23.8); still frames every tile on desktop, landscape phone and portrait.
- **Obstacles:** character-height pillars (1.42-1.78 m) and ~0.75-1.08 m breakables from a per-arena style registry covering all ten arena ids (`render/assets/obstacleStyles.ts`), 8 new pillar and 3 new breakable GLBs, heavier 1.5 m x 0.4 m walls with 1.85 m piers and a low 0.42 m camera-side barrier; obstacles in front of players/generators/pickups dissolve with a dither.
- **Fire and destruction:** fully instanced flames (7 draw calls whatever burns), lane ignition, soot streaks, cracks, 3D debris with physics; broadcast-style match clock.
- **Verification (2026-10-23, heavily loaded shared container, load average 15-40 on 4 cores):** typecheck, ESLint and the production build pass. `npm run check`'s Vitest step had 9 failures, all timeouts in untouched AI/audio tests; re-run on their own they pass (`tests/audio` 249/249 with `--testTimeout=120000`, `tests/ai/behaviour.test.ts` 9/9 with `--testTimeout=600000`, `tests/ai/ordering-hard-medium.test.ts` 1/1 unchanged). All render tests pass (camera, obstacle styles, fx instancing, props). Real-Chromium gameplay frames before/after (desktop 1280x720 and landscape phone 844x390, all three arenas, running + blast) in `docs/screenshots/nine-arenas/visual-e/`, plus model lineups and a bus-park close-up in `detail/`.
- **Not verified:** Playwright e2e suite (not run in this pass), frame rate on a real phone, the seven future arenas' obstacles in their own scenes (only seen in the model viewer), a mid-blast close-up (the close-up frame caught the aftermath: settled debris and smoke).

## City Rumble, Workstream D (branch `claude/wahala-nine-arenas-city-rumble`): 8-32 competitors

- **Match:** 3:00 clock, the city closes from 2:00 left, only the 11 x 9 core is left from 0:30 (traps at 0:30/0:15). Headless batches end on their own after about a minute at every size, so a 5:00 clock never reached the closing city.
- **AI (`src/ai/scale.ts`, `zone.ts`):** on boards over 400 tiles each bot reasons about a local window (danger-map rebuilds only for changes within 11 tiles, rival simulations for the 5 nearest within 12, search capped at 18 step slots), a deterministic work budget per re-plan (easy 8 / medium 14 / hard 26 units), at most 4 routine re-plans per tick across all bots (urgent ones never deferred), a public safe-zone field that pulls bots inwards ahead of the ring, hunting paced 0.3x -> 3x over the match, and full escape checks in the final few. Standard boards are bit-identical (`scripts/ai-fingerprint.ts`).
- **Numbers** (`npm run simulate -- --arena cityRumble --players N --matches 10 --difficulty D`, CPU time per tick for all bots + sim, shared 4-CPU container): medium 8/16/24/32 avg 0.21/0.33/0.39/0.43 ms, p99 2.4/3.0/3.1/3.3 ms, match 64/62/65/77 s, 0 draws, 0 timeouts; 32 hard avg 1.29 ms, p99 6.1 ms, 0 draws; 32 easy avg 0.33 ms, 1/10 draws (simultaneous). Before this work one 32-bot tick averaged 14 ms with 1.9 s spikes.
- **Presentation:** follow camera on the local player (spectator: on a survivor, cycle with Q/E, A/D, arrows or buttons), minimap (`ui/Minimap.tsx`, model `ui/minimapModel.ts`), rumble HUD and results (`ui/RumbleHud.tsx`), sliced skip-to-results, off-screen player LOD, far effects/sounds culled, listener-relative panning, floor canvas capped at 2560 px, district floor and surroundings (`render/arenas/rumble.ts`, `rumbleSet.ts`).
- **Tests:** `tests/rumble-ai.test.ts`, `tests/rumble-app.test.ts`, `tests/rumble-camera.test.ts`, `e2e/rumble.spec.ts`; screenshots in `docs/screenshots/nine-arenas/rumble/` (`scripts/rumble-shots.mjs`).
- **Not measured:** frame rate on a real phone or GPU; software WebGL in this overloaded container cannot give a meaningful fps.

## V2 Training Academy (stream E, branch `v2/e-academy`) - supersedes the How to Play section below

- **What:** the title's *How to play* button opens the Training Academy: 20 lessons in 5 courses (Beginner: move & turn, A places, escaping, plus reach, shelter; Power-ups: Extra Socket chain, Petrol, Square Blast, Okada & Armour; Generator tricks: kick, punch, disarm, Generator Pass, Remote = hold B; Button B: melee, one-press vehicle; Match rules: Wahala Crush + 0:30 traps, Survival rewards, Deathmatch respawns, Team friend vs enemy). Each lesson: objective -> brief real-engine demo -> the human's practice (normal HUD + TouchControls) checked task by task from real sim events/state -> tips for common mistakes -> unlimited retries from checkpoints -> next lesson only when completed or skipped. Green floor markers; progress in `localStorage` `wahala.academy.v1`; any lesson can be watched or practised from the lesson list. Decisions WE1-WE10.
- **Code:** `src/tutorial/` (`lessons/*`, `practice.ts` PracticeSession + detectors, `hints.ts` device wording, `progress.ts`), `app/TutorialController.ts`, `ui/HowToPlay.tsx/.css`, `ui/howToPlayControls.ts` (V2 rows: move, A place, B tap special, B hold detonate). Small shared edits: `store.ts` (TutorialView), `MatchController.ts` (`ScenarioDirector.markers` -> `FrameInfo.markers`), `render/views/OverlayViews.ts` (marker drawing), `session.ts` (Academy commands, narration cue hook, board corners in page coordinates).
- **Verification (2026-10-25):** `tests/tutorial/*` 92 Vitest tests (every demo shows its mechanic; every practice has a correct attempt through the real input port that completes it, an idle run that completes nothing, mistake tips and a fail -> retry-from-checkpoint path; vehicle one-press for all three characters; touch wording names only buttons A / B). Playwright `e2e/tutorial.spec.ts` (`WAHALA_MULTIPROCESS=1`, one worker): lesson 1 demo + practice by keyboard (desktop) / floating stick (phone) + skip + lesson list; at 844x390 and 667x375 no Academy text over the board or its bottom row / lower-left spawn, and button A places a real generator. Screenshots in `e2e-shots/*academy*`.
- **Not done / depends on stream A:** the human cannot press B until stream A binds `special` / B-hold in the input layer (the legend shows "not bound" until then; tests drive B with Intents). Touch highlight of B targets `data-testid="btn-special"` (A's naming is not known yet). The stage-hazard, Power Yard rule and City Rumble minimap chapters were dropped (WE2).

## How to Play: in-engine demonstrations + safe practice (nine-arenas branch, workstream F)

- **What:** the title's *How to play* button (`data-testid="help-button"`) opens a tutorial beside the live game view: 15 chapters (moving; generators and the plus blast; Extra Socket and chains; Petrol / Diesel range; Kick; Punch; Carry; Generator Pass; Remote Starter; Push / Daze / Shove; the vehicle attack in six steps with the Keke turn; stage hazards; the mandatory final-30-second traps; the Surulere Power Yard rule; City Rumble and its minimap). Each chapter has a scripted demonstration played by the REAL engine (createGame + programmatic setup + a deterministic script of ordinary `Intent`s and vehicle-selector commands), with captions, part progress, pause, replay, previous / next and a chapter list, a "Remember" fact list and a controls legend for keyboard / gamepad / touch (keys and buttons read from the real binding tables; a picture of the real on-screen buttons). 13 chapters have a practice: the human plays player 0 against passive training dummies (no bots), goals tick off from simulation events, a failed attempt restarts with a message.
- **Code:** `src/tutorial/` (pure, imports only `src/sim`: chapter data, `ScriptRunner`, `PracticeTracker`, scenario setup), `src/app/TutorialController.ts`, `MatchController.startScenario(state, director)` (+ `ScenarioDirector`; a scenario has no bots, no results screen, no rematch / skip, no crowd banter, and ignores human gameplay input while a demo plays), `commands.openTutorial / tutorial* / exitTutorial` in `session.ts`, `ui/HowToPlay.tsx` + `HowToPlay.css`, `ui/howToPlayControls.ts`. Isolation: the tutorial never writes `settings` (practice character choice is tutorial-only; the City Rumble `O` toggle is not saved).
- **Tools:** `scripts/tutorial-shots.mjs` captures the tutorial (desktop + phone) from a running dev / preview server.
- **Phones:** on short landscape screens a practice starts with the lesson panel folded to a slim strip (goal ticks, show, exit) so the arena gets the width; during demos the HUD entry panel and inventory row are hidden (the demo's subtitle and step label carry that information) and the subtitle sits on the bottom edge.
- **Verification (2026-10-23):** `npm run check` passes (typecheck, ESLint, 686 Vitest tests in 45 files, of which 62 in `tests/tutorial/`, production build). Every chapter's demo is played headlessly through the real MatchController + simulation and asserted to show its mechanic (vehicle: voucher, entry mode, browse -> preview the chosen entrance -> turn stage -> chosen turn -> launch, Keke route bends, it drives and exits; Power Yard: crates broken along the whole row and column, the dummy behind a pillar caught; endgame: both waves warn and go live with stage hazards off; etc.); every practice has a scripted correct attempt through the real input port, and idle / failure / restart / settings-isolation tests. Playwright `e2e/tutorial.spec.ts` (`WAHALA_MULTIPROCESS=1 WAHALA_E2E_PORT=4391`, one worker): 4 passed, 2 skipped by design (device-specific), 0 retries: demo + pause + replay + next chapter + legend + exit with saved settings unchanged (desktop and phone), the Keke launch practice by keyboard (desktop) and by D-pad + on-screen buttons with the folded panel (phone), no console errors. The default `--single-process` launch crashed outright in this container under load, hence the opt-out. Screenshots: `docs/screenshots/nine-arenas/tutorial/` (desktop + phone, 10 each).
- **Not covered:** Kill Switch and Okada have no chapter of their own (Okada is mentioned where hazards and vehicles can be absorbed); the City Rumble lesson describes the minimap from the design (`src/ui/Minimap.tsx` was being built in parallel and is not shown in the captures); the stage-hazard and endgame lessons are watch-only.

## Nine arenas / City Rumble - integrated branch (`claude/wahala-nine-arenas-city-rumble`)

Report: `docs/NINE_ARENAS_CITY_RUMBLE.md`; decisions N1-N21 and E1-E10 in `DECISIONS.md`; deployment in
`DEPLOYMENT.md`. Six workstreams (visual quality, two arena-art passes, hazard presentation + menus, City Rumble,
tutorial) were merged onto the simulation core and verified together:

| Check (2026-10-24, integrated build) | Result |
| --- | --- |
| `npx tsc --noEmit`, `npx eslint .` | clean |
| `npx vitest run` | **53 files, 752 tests passed** |
| `npm run build` | succeeds; JS 0.90 MB + 0.65 MB three.js (gzip 299 KB + 163 KB), 18.7 MB of GLB models preloaded once behind the progress bar, music streamed per match (one MP3, 3-8 MB) |
| Playwright, all specs, desktop + phone, one worker (`WAHALA_MULTIPROCESS=1`) | **60 passed, 0 failed, 1 flaky (passed on retry), 9 skipped by design** (39 min) |
| GitHub Actions CI on this branch | green, e2e included (run #46, after the CI fixes N15) |
| `scripts/arena-balance.ts` (bots, 20 matches per arena) | every arena decided (90-100 % winners), 20-57 s average, stage-hazard eliminations 0-10 % |
| `npm run simulate -- --arena cityRumble --players 8/16/24/32` | 0.21-0.43 ms per tick (medium), 0 timeouts; see N16/N17 |
| GitHub Pages | build published to `gh-pages` on every push (`build.json` names the commit); **Pages itself must be enabled once by an admin** (`DEPLOYMENT.md`) |

Screenshots of the integrated build: `docs/screenshots/nine-arenas/final/` (all nine arenas desktop + phone:
countdown, running, blast, north side; Power Yard full-line blast; the six-step Keke attack; desktop + phone).

**Not verified:** sound by ear (no audio output in the container); frame rate on a real phone or GPU (software
WebGL here gives single-digit to ~20 fps whatever the scene); the live Pages URL (the container cannot reach
`*.github.io`, and Pages is not enabled yet); human playtesting of any balance number.


## Mobile joystick and music-first audio (branch `claude/wahala-mobile-joystick-audio`, from `39af53b`)

Report: `docs/MOBILE_JOYSTICK_AUDIO.md`; decisions M1-M9 in `DECISIONS.md`; audio in `AUDIO.md`; deployment in
`DEPLOYMENT.md`. Floating thumbstick (grid-only, one tile per slide, held = player's own cadence), right-edge
button column and a larger whole-arena board on landscape phones, music-first recommended mix with migration and a
"Use recommended mix" button, touch controls hidden once the player is out (regression found by the phone e2e run).

| Check (2026-10-24) | Result |
| --- | --- |
| `npm run check` (tsc, eslint, vitest, build) | clean; **54 files, 783 tests passed** |
| Playwright, all specs, desktop + phone, one worker | **63 passed, 1 failed, 10 skipped by design** (32 min); the failure (phone City Rumble: the stick zone covered the spectator button) was fixed and the affected specs re-run: **13 passed** (`mobile`, `rumble`, `tutorial`, both projects) |
| Real-browser phone frames (`scripts/mobile-shots.mjs`) | 568x320, 667x375, 740x360, 844x390, 932x430 and City Rumble: no page errors; buttons clear of the board; clock 34-43 px tall |
| GitHub Actions CI on `0abf93b` | **green**: typecheck, lint, unit tests, build and the full Playwright suite (desktop + phone) |
| GitHub Pages | published by CI only after that check passed: `gh-pages` commit `92c7e0b` ("Preview build of 0abf93b"), `build.json` names `0abf93b` / this branch; GitHub's "pages build and deployment" run succeeded; JS, CSS, music manifest and tracks served from `gh-pages` with status 200. The live `*.github.io` URL itself cannot be opened from the container (proxy) |

**Not verified:** sound by ear (no audio output in the container; levels are measured with ffmpeg); feel of the
stick on a real touch screen (Chromium touch emulation and mouse-driven pointer events only); frame rate on a
real phone.

## Nigerian voice integration and clean gameplay HUD (branch `claude/wahala-voice-integration`, from `7ef982f`)

Report: `docs/VOICE_INTEGRATION.md`; decisions V1-V10 in `DECISIONS.md`; audio details, event mapping, how to add
clips and licensing in `AUDIO.md` "Voice lines"; frames in `docs/screenshots/voice/`.

- 19 founder-approved Gemini TTS clips imported (of 47 planned lines; the rejected `conductor_cms_01` excluded),
  mapped to 8 of the 20 triggers; the other 12 triggers are wired and stay silent until their clips arrive.
- Voice bus, urgent-speech ducking, priority interruption, per-line cooldowns, per-arena lazy loading, zone-aware
  background talk (market line on Balogun / Oshodi / Yaba / City Rumble).
- Crowd speech bubbles removed; essential notices, stage alerts, the arena rule and the new subtitles (Off by
  default / On / Large) moved into a rail beside the board, sized from the board's screen corners.

| Check (2026-10-24) | Result |
| --- | --- |
| `npm run check` (tsc, eslint, vitest, build) | clean; **55 files, 791 tests passed** |
| Playwright, all specs, desktop + phone, one worker (`WAHALA_MULTIPROCESS=1`) | **76 passed, 0 failed, 0 flaky, 12 skipped by design** (29 min), including the new `e2e/voices.spec.ts` (clips decode at their listed lengths, per-arena loading, triggers, urgent interruption, 404/corrupt clips skipped, subtitles, nothing over the bottom row, joystick + generator placement with a subtitle showing). Then the Power Yard rule was found clipped in the rail on an iPhone SE frame: fixed, with a regression test (fails before, passes after on both projects) |
| Real-browser frames (`docs/screenshots/voice/`) | 568x320, 844x390, 932x430, 1280x720 and the Power Yard rule at 568x320 / 844x390: rail left of the board edge, bottom row and lower-left spawn uncovered, no page errors |
| GitHub Actions CI on `a9da0dd` (run #73) | **green**: typecheck, lint, unit tests, build and the full Playwright suite (desktop + phone, 84 min) |
| GitHub Pages | published by CI only after that check passed: `gh-pages` `build.json` names `a9da0dd` / `claude/wahala-voice-integration` (built 2026-10-24T08:37:56Z); the 19 voice MP3s are on `gh-pages` under `audio/voices/recorded/`. The live `*.github.io` page itself cannot be opened from the container (proxy) |
| Not verified | the mix by ear (no speakers in the container); playback on real iOS Safari / Android Chrome devices |


## V2 stream D: City Rumble modes, teams, respawning, scoring, main menu (branch `v2/d-modes`, from `ff67c52`)

Decisions WD1-WD12 in `DECISIONS.md` (section W). Frames: `docs/screenshots/v2-modes/`.

| Area | State |
| --- | --- |
| Main menu | City Rumble first (default), Classic Battle one tap away. Rumble: Survival / Deathmatch / Team Rumble cards, fighters 8-32 (team: N v N), 5 / 10 min (respawn modes), friendly fire (Team only), stage list (interim `RumbleStagePickerFallback`: every registered rumble arena; stream F's `RumbleStagePicker` takes the same props), bot preset + mixed roster. Classic: 2-4 players, crowd throws, all-bots level + per-bot level (interim `DifficultyPickerFallback`; stream B's `DifficultyPicker`), nine official arenas plus a "Test / experimental" strip once the sim exports `EXPERIMENTAL_ARENA_IDS`. Summary line under Play. 640x360 phone: Play visible without scrolling (e2e). |
| Rules | `matchRules` rebuilds the match settings for every start (no leaks: tested Team -> Classic -> Survival, rematch keeps the mode). Teams split by map side, human Green. |
| Respawn | Danger-free spawns (flames, predicted blasts incl. chains, stage hazards, vehicle routes, crowd throws), safe distance, own side, per-spawn cooldown, death-tile avoidance, open-floor fallback; 2.5 s protection that ends on placing a generator; life-based power reset. |
| Scoring | Sim stats only (kills / deaths / assists); Deathmatch ranking with shared places, team standings; results card per mode (Survival placing, Deathmatch K/D/A table, Team scoreboard). |
| HUD | Mode, team score bar, deathmatch rank, leaderboard K/D/A, respawn banner (no skip in respawn modes), spawn-protection tag, opponents-only "Nearby", feed survives respawns, ring hidden when the city never closes. |
| Bots | Opponents only as targets; with friendly fire: placement penalty for teammates in (chained) blasts, refused placements that trap a nearby teammate, no remote detonation / vehicle route onto teammates. |
| Render | Team jersey band + armbands on the rig bones, team-coloured ring / silhouette / name / minimap dot; blinking protection ring + body; death pose undone on respawn. |

| Check (2026-10-25, shared 4-core machine at load 15-31) | Result |
| --- | --- |
| `npx tsc --noEmit`, `npx eslint .` | clean |
| `tests/modes.test.ts` (22), `tests/modes-bots.test.ts` (5), `tests/app/modes-app.test.ts` (8) | pass |
| Full vitest without the `ordering-*` files | 818 / 823 on a loaded machine; the 5 failures were timeouts only. `rumble-ai` passed on a rerun; `behaviour` "most matches end" and `endgame-traps` "bots play full matches" pass with a long timeout (temporary copies) |
| `e2e/rumble.spec.ts`, desktop + phone (`WAHALA_MULTIPROCESS=1`) | 6 / 6 pass (menu + Team Rumble start + Classic, Deathmatch respawn flow, 32-fighter Survival) |
| Not done | Other streams' specs were not run (`e2e/helpers.startMatch` now picks Classic unless `game: 'rumble'`); `scripts/quick-shot.mjs` with `cityRumble` no longer has an arena card to click (Rumble starts from the Rumble setup) |


## Mobile-first flow and adaptive graphics (branch `claude/uiux-adaptive-performance-v1`, from `15466fc`)

Decisions UX1-UX6 and PF1-PF10 in `DECISIONS.md`; reports `docs/STITCH_UI.md` (flow) and `docs/PERFORMANCE.md`.

| Area | State |
| --- | --- |
| Flow | No step strip; a tapped mode opens "Arena & settings" (Select Arena + Opponents + Match rules); the Arena screen is gone; Review has Edit per row and "Start Match". |
| Bot difficulty | One slider over the seven levels, plain-language same / mixed explanation, per-bot sliders in Classic. |
| Fighter | Selected card first, no scrolling at 360x740 ... 1440x900. |
| Graphics | Auto (default) + six fixed levels over an 8-rung ladder; capability estimate, measured adaptive controller with hysteresis, cooldowns, backoff and futility detection; quiet rate-limited notice; learned rung per device; `?fps` shows sim / ai / render ms. |
| Not done (needs a decision or a device) | Real-phone measurements; reducing bot think rate / collision / debris work for CPU-bound 32-fighter Rumbles (changes gameplay or determinism); antialiasing cannot change mid-session. |


## Core rules and mobile UX (branch `claude/wahala-core-rules-mobile-ux-v1`, from `24e6387`; decisions SD1-SD5, FF1, MC1, PA1, FP1)

| Area | State |
| --- | --- |
| Rumble draws | Done: credited kills decide a timeout and a simultaneous final contest; the players tied on the highest total (all players counted, the fallen too) are the only contenders of sudden death (title card, seated in the compacted core, full-size blasts after 60 s, 30 s, then every 15 s until one is left, one Okada / Armour layer per blast; the only draw is `suddenDeathExhausted`). Classic unchanged. `tests/sudden-death.test.ts`, `e2e/sudden-death.spec.ts`. No 3D blast effect (HUD flash and existing sounds only). |
| Fighter kits | Done for the 32 competitor slots (the game has 3 selectable characters): 8 jersey hues x 4 headwear. `tests/fighter-identity.test.ts`, `scripts/identity-shots.mjs`. Menu fighter selection unchanged. |
| Touch controls | Done: A lower-right, B diagonal above-left, bigger bounded pad, button states. `e2e/touch-layout.spec.ts`. Not tried on a physical phone. |
| Pause audio | Done: everything silenced, no doubled loops on resume. `tests/audio/pause.test.ts`, `tests/app/pause-audio.test.ts`. Not listened to by ear. |
| FlowFrame Performance | Done as a name, mark and loading-screen note; behaviour unchanged. `docs/FLOWFRAME_PERFORMANCE.md`. |

## Touchscreen diagonal corner movement (branch `claude/mobile-diagonal-corner-input-v1`, decision MV3)

A diagonal touch thumb is planned as two whole cardinal moves (vertical first, reverse order as fallback, nothing partial, nothing when neither order is valid). Keyboard, gamepad and Assisted movement Off are unchanged. Tests: `tests/mobile-diagonal-corner.test.ts` (priority and fallback for all four diagonals, blocked, cardinal taps, keyboard / gamepad / Off, held repeat, wall / crate / one-tile corridor corners), `tests/input-assist.test.ts` (the diagonal flick now completes its route).


## City Rumble: seven researched arenas, map-only (branch `claude/wahala-city-rumble-map-only-v1`, from `8ebf3f4`; decisions CR1-CR8; `docs/CITY_RUMBLE_RESEARCHED_ARENAS.md`)

| Area | State |
| --- | --- |
| Rumble set | Done: exactly seven arenas (Ojuelegba, Oshodi kept at 63 x 47, and Mushin, Fadeyi, Lagos Island, Lekki, Ebute-Metta from the six approved researched areas, each once). The generic City Rumble, Apapa, old Lagos Island and old Lekki Night maps are removed from sim, render, menu, audio data, previews and tests. The nine standard arenas are untouched. `tests/rumble-researched.test.ts`, `tests/rumble-stages.test.ts`. |
| Scope | Map-only: no vehicle, input, combat or UX rule is touched; the vehicle-generator work lives on its own branch. |
| Evidence | Done: 49-frame pack in `docs/screenshots/city-rumble-researched-arenas/` (7 per arena); performance tables in the arena doc (software WebGL: draw calls / triangles exact, frame times unusable). |
| Not done | Founder-assigned music / voices for the new arenas; real-device performance; vehicle approach / detonation frames (to be re-shot with the vehicle branch). |

## Integration preview: map-only base + streaks / combat / input (branch `claude/wahala-integration-map-ux-preview-v1`; decision CR9)

| Area | State |
| --- | --- |
| Composition | `claude/wahala-city-rumble-map-only-v1` (3db8719) with `claude/wahala-streaks-combat-input-v1` (712af9a) merged on top. Experimental: never published (the canonical `claude/wahala-stitch-uiux-v1` is untouched). |
| Conflicts | `tests/helpers.ts` (both `RUMBLE_FIXTURE` and `giveVoucher` kept) and `docs/DECISIONS.md` (both decision tables kept). |
| Integration fixes | The seven Rumble stages kept only their own lanes and lost the Okada (CR9, fixed + tested); `tests/ui/streakHud.test.ts` used the removed `cityRumble` (now `RUMBLE_FIXTURE`). |
| Evidence | Typecheck, lint, build and the full Vitest suite pass. Browser evidence: see the commit message / report. |

## EXPERIMENTAL personal-playtest deployment (map-only + streaks / combat / input)

- **Status: experimental.** The combined code has NOT completed the full desktop + phone browser suite. It is published for the founder's own playtest only; it is not a release.
- **Rollback point:** `8ebf3f4` (the previous known-good deployment of `claude/wahala-stitch-uiux-v1`). To roll back, reset `claude/wahala-stitch-uiux-v1` to `8ebf3f4` and let CI republish it.
- **Combined code:** map-only `3db8719` (+ docs-only tip `d752b69`) with `claude/wahala-streaks-combat-input-v1` `712af9a`; integration fixes in decision CR9.
- **Evidence before publishing:** 2,128 unit tests, typecheck, lint, build and 134 targeted browser tests (retries off) passed on the identical code (`3ceb9e2`); the full desktop and phone suites run after the publish started.

## Balance patch: anti-snowball perks and touch movement style (branch `claude/wahala-balance-patch-v1`, from `5c19a4d`; decisions AS1-AS4)

| Area | State |
| --- | --- |
| Life perks | Done (EXPERIMENTAL): 12 s life, 5 slots (major = 2), one perk per category, range +2 max, 3 generators, 10-tick placement interval, no Remote + Voucher in one reward, one large upgrade per reward. `tests/life-perks.test.ts`, updated economy tests. Not tuned against real play; `npm run rumble-metrics -- --ladder` shows the ceiling curve. HUD does not yet show perk timers. |
| Touch movement | Done: Standard (cardinal + blocked-direction corner lean) and Beginner Assist (buffering, emergency). `tests/mobile-corner-assist.test.ts`, updated input tests. Not tried on a physical phone. |
| Not run | The full unit and browser suites (targeted checks only). |

## Perk correction: shields are extra lives, death rules, Sudden Death (decisions AS5-AS6)

| Area | State |
| --- | --- |
| Shields | Done (EXPERIMENTAL): Armour / Okada never expire, take no slot, are spent by the first lethal hit and touch nothing else. `tests/shield-and-death.test.ts`. |
| Death | Done: an actual death clears temporary perks and the voucher, keeps unused VEHICLE GENERATOR / GLOBAL KNOCKDOWN, never duplicates a reward. |
| Sudden Death | Done: blast 1 at 60 s, blast 2 at +15 s, a final shield-proof blast at +15 s with no respawns / pickups / rewards. Not tried in a full browser match beyond `e2e/sudden-death.spec.ts`. |

Kill-streak classification (AS7): every earned reward survives death. QUICK HANDS is paused by a death and its unspent time is stored (`quickHandsBank`) and resumed on respawn; the one-use rewards stay. Sudden Death's third blast is documented as the final anti-stalemate rule (AS6a).


## Campaign mission runtime (worker `mission-sim`, decisions MS1-MS14, `docs/MISSION_SIM.md`)

| Area | State |
| --- | --- |
| Runtime | Done: `GameOptions.mission` / `GameState.mission`, `buildMissionGame`, `missionView`, lives, boss shield / exposure / retry loop, strikes, reinforcements, outcome and stars, nine mission events, crew directives for the bots. Normal matches pinned byte-for-byte by `tests/mission-regression.test.ts`. |
| Mechanics | Oshodi relays: Done with a full scripted playthrough, loss, timeout and retry tests. Mushin, Fadeyi / Somolu, Ebute-Metta, Lagos Island, Lekki: Done and unit-tested (positive and failure paths) but not played through by a script; balance against real play untuned. |
| Not done | Mission audio cues (events are silent), mission art / markers (renderer worker), HUD mission panel (hud-combat worker), campaign content and UI (other workers). Targeted checks only; the full unit and browser suites were not run. |
| Presentation | Done (worker `mission-presentation`, `docs/MISSION_PRESENTATION.md`): world markers for every node kind, hatched countdown on telegraphed strike / convoy / rail-lane / reinforcement tiles, boss ring and bubble, crew role pips, objective compass, minimap layer, the panel in the City Rumble right column under the minimap, cues from existing synthesised recipes. Procedural icons only (no glTF), no drawn convoy vehicle. `tests/render/mission-markers.test.ts`, `tests/ui/missionCompass.test.ts`, `e2e/mission-presentation.spec.ts`. |
## Fighters, attack catalogue and Local Champion (branch `claude/wahala-campaign-online-v1`, worker `fighters-combat`; decisions FC1-FC7, `docs/FIGHTERS_AND_ATTACKS.md`)

| Area | State |
| --- | --- |
| Fighter definitions | Done (data + tests): `FighterDef` for the three playable fighters and three experimental, data-only ones (hidden unless `experimentalContent`). Text only: no audio, no TTS. Finishing sequences, costume meshes and experimental models are NOT made. `tests/fighters.test.ts`. |
| Attack catalogue | Done in the simulation: eight non-lethal attacks (Punch, Shove, Daze Punch unchanged; Kick, Bottle Strike, Leg Sweep, Headbutt, Elbow Check new) with reach, slow, cooldown, planted / recoil vulnerability. No new animation, effect or sound exists for the five new ones (the Push / Kick clips play). `tests/attack-catalogue.test.ts`, `npm run combat-balance`. |
| Secondary attack | Done behind `config.skills.secondaryAttacks` (OFF): the deployed fighters keep one attack. B order documented and tested. Bots use it. |
| Step grace | Done (ON, FC1): a rival who started stepping away and has not visually left is still hit. |
| Local Champion | Done in the simulation and bots; separate from Global Knockdown; granted by `grantStreakReward` or the OFF ladder switch. Rendered with the knockdown projectile view. HUD card, icon and B label NOT done (HUD worker). `tests/local-champion.test.ts`, `npm run streak-measure -- --only local`. |
| Not run | The full unit and browser suites (targeted checks only). |


## Online, voice, progression, ads and seasons scaffolds (worker `online-scaffold`)

Disabled by default; see `docs/ONLINE_ARCHITECTURE.md` and decisions ON1-ON12. Complete: service contracts, wire schema and validators, lifecycle rules, the in-memory mock of every service (real simulation behind `MatchService`), progression / cosmetics / seasons / ads data and pure logic, voice policy with a null and a mock provider, the flag-gated Online preview UI and the Settings flag row, tests and an e2e spec. Interface-only or skeleton: the server adapter (fake-transport tests only), voice, ads, cosmetics rendering. Not built: any server, database, accounts, matchmaking service, anti-cheat, moderation. Screenshots: `docs/screenshots/online-preview/`.

## Campaign enemy combat fairness (worker `enemy-combat`, from `a4fe457`; decisions EF1-EF8, `docs/ENEMY_COMBAT_FAIRNESS.md`)

| Area | State |
| --- | --- |
| Rules | Done: enemy perception (calm `reactTicks` / brawling `alertTicks` / seeded slip), recovery roots after punches and throws, the human's capped lockout and immunity pass-through against enemy seats, steadfast heavies and bosses, field pursuers give up beyond 14 tiles, the boss floor no longer lifts a field enemy. Multiplayer pinned by a bot-vs-bot digest. `tests/enemy-fairness.test.ts`, `tests/app/campaign-enemy-level.test.ts`. |
| Measurement | `npm run enemy-fairness` (scripted human, ordinary intents, active enemy bots, classic grid + Dispatch Depot raid). Normal baseline = Casual enemy bots. |
| Not done | No browser feel-test; the recovery roots have no dedicated pose in the view; raid `AGGRO_RANGE` is still a constant in `raid/directives.ts`; the app still passes the save's level (the difficulty branch maps Easy / Normal / Hard). Targeted checks only; the full unit and browser suites were not run. |


## Campaign story panels (Part D, branch `claude/wahala-lagos-enhancement-v1`)

Done: an illustrated story-panel system (`StoryHero`, `storyImages.ts`) with 19 original in-engine panels (prologue, finale, ending, seven district briefings, six boss arrivals, three section / raid panels), a failure path that never blocks a card, tests and a browser check. Pipeline, table, accessibility and limitations: `docs/STORY_VISUALS.md`. Not done: per-boss costume art (the renderer has none, so boss panels are arrival compositions with a palette-tinted light); hand-illustrated replacements; night-time renders.

## Lagos enhancement pass (branch `claude/wahala-lagos-enhancement-v1`; not merged, not deployed; awaiting founder review)

| Part | State |
| --- | --- |
| A Ebute-Metta West | done: board 55x39 -> 75x39, open tiles 1,329 -> 1,774 (+33.5%), `docs/EBUTE_METTA_WEST.md`, decisions EW1-EW10 |
| B Lekki Admiralty Way (first written "Amarite Way") | done once the photographs arrived: procedural zig-zag pavers, median and kerb stripes painted, geometry untouched; `docs/LEKKI_ADMIRALTY_WAY.md`, decisions LK1-LK5. Integration branch: road confirmed by the founder, the whole carriageway paved with natural junction ends (LK6-LK8) |
| C Bosses | Oshodi "Oga Mic" and Fadeyi "Oga Footbridge" presentations done (provisional, not canon); Ojuelegba untouched (future seventh district and boss, separate work, decision CL8); four provisional candidates researched only (`docs/BOSS_INSPIRATIONS.md`), none implemented |
| D Story panels | done: `docs/STORY_VISUALS.md`, 19 WebP panels, graceful fallback |
| E Difficulty | done: `docs/CAMPAIGN_DIFFICULTY.md`, decisions CL1-CL7; tested at all three levels against the respawn hotfix (`tests/app/campaign-level-death.test.ts`) |
| Hotfix | `a4fe457` (campaign death never spectates) merged in; no conflicts |

## Campaign integration (branch `claude/wahala-campaign-integration-v1`)
Classic grid / combat (`7058ce8`) and Lagos enhancement (`4826700`) merged on the live release `a4fe457`; Normal = Casual enemies (CI1), Admiralty Way whole-carriageway paving (LK6-LK8). Report, tests and screenshots: `docs/CAMPAIGN_INTEGRATION.md`. Not merged to release, not published; release CI still required.

## Lekki Phase 1 interlocking roads (branch `claude/wahala-lekki-interlock-redesign-v1`, from production `b55e95f`; awaiting founder visual approval, not merged)
Every local road of Lekki Phase 1 (Admiralty Way, Freedom Way, their crossing: 239 tiles) and the Freedom Way Estates streets (257 tiles) are interlocking concrete paving; the expressway keeps its asphalt. The pavers are an original seamless I-block texture drawn by the floor shader in world space (no seams or resets at junctions, mip-mapped, no extra draw call, one extra texture); markings, kerbs and the Admiralty median stay on top. Report, before/after screenshots, motion GIFs and performance: `docs/LEKKI_INTERLOCK_ROADS.md`; decisions LI1-LI6; tests `tests/render/lekki-interlock-roads.test.ts`.

## Follow-camera view clear (branch `claude/wahala-fu-vis`, presentation only; decisions VF-B1-VF-B6)
Scenery that stands between the follow camera and the fighter, the floor disc around it or a rival / generator close by dissolves, decided in screen space from the real camera matrices (`render/assets/viewClear.ts`), on every quality rung (`QualityProfile.viewClearStride`; it used to be off on the two Very Low rungs, where Auto starts on weak phones). Verified with real-camera harnesses (`scripts/view-clear-matrix.mjs`, `view-clear-walk.mjs`, `view-clear-fight.mjs`; screenshots in `docs/screenshots/view-clear-2/`), unit tests (`tests/render/view-clear.test.ts`, `quality-ladder.test.ts`) and `e2e/view-clear.spec.ts`. Not verified: a real phone GPU (all frames are SwiftShader).

## Story, gameplay bibles, progression slice and onboarding (2026-11-15, release branch `claude/wahala-stitch-uiux-v1`)

| Item | State |
| --- | --- |
| Tactical Trap pilot | shipped and deployed at `94d4bcc` (Academy only, TT1-TT10) |
| `docs/STORY_BIBLE.md` | new canonical story reference (LOCKED / EXISTING / PROPOSED); `CAMPAIGN_STORY.md` marked superseded for narrative; legal flag on reference-derived boss nicknames |
| `docs/CAMPAIGN_GAMEPLAY_BIBLE.md` | new: generator-first combat (pilot vs proposed parameters), Generator Parts, specials, enemy families, rewards |
| Generator Parts (Oshodi) | implemented: derived Parts, capacity / range upgrades (cap 1, 6 Parts), map Workshop panel, result-screen Parts and "Ring weakened" lines, consequence line on cleared districts (PR1-PR8) |
| Onboarding | implemented: static startup display, first-visit START TUTORIAL / SKIP TO MENU, local memory, Home labels (OB1-OB5) |
| Menu architecture | audit and plan: `docs/MENU_ARCHITECTURE_PLAN.md` |
| Not done | missions 19-21; campaign-wide combat rollout; Parts outside Oshodi; pause exit confirmation; W-AR art; per-fighter dialogue |

## Generator Parts across the campaign (branch `claude/wahala-csa-progress`, from `6359813`; decisions PR9-PR15)
Every section mission (all 18, from content data) earns Parts by best stars (3 / +1 / +1, no farming: 54-90 in total); capacity and range have two levels (6 and 14 Parts, +2 at most; everything at district 4 at two stars); the bonus applies in every district's field and boss missions, never raids, Classic, Rumble, online or the Academy (sim, app and static tests); free refund; no save-version change. Every section and boss result shows a "Ring weakened" line (16 new lines), the Parts paid / to spend and an "Up next" line; the map shows n/3 reclaimed or Freed per district and what the Ring lost there. Bonus Parts for rooms and door raids stay PROPOSED (PR15). Tests: `tests/campaign-progression-wide.test.ts`, `tests/app/campaign-progression-wide-flow.test.ts`, `tests/ui/progressionScreens.test.ts`, `e2e/campaign-progression.spec.ts` (updated).

## District encounters, pass A (branch `claude/wahala-csa-districts-a`, decisions DA1-DA11)
Oshodi, Mushin and Fadeyi/Somolu field missions re-authored as data (`fieldDefs.ts`, `sections.ts`): themed rosters on real lanes, relay boxes / parts cages / toll boxes (3 blasts each) and three hold zones with waves, re-tuned clocks and pars; measured by real-bot scripted playthroughs (`scripts/lib/districtPlay.ts`, `scripts/district-play.ts`, `tests/field-districts-*.test.ts`): 8/8 wins at Easy, Normal and Hard, Hard slower and costlier, seen-generator escapes 195/196; open field 77 % of scripted play (`docs/CAMPAIGN_SECTOR_AI.md` "Districts: Oshodi ..."). Not merged, not deployed.

## Campaign combat reliability (branch `claude/wahala-combat-reliability-v1`, from production `0830ee8`; decisions RC1-RC8; not merged, not deployed)

Founder playtest: trapping is too hard, no readable patrols, enemies chase at nearly the player's speed. DONE: enemy step times slower than the human on every level (RC1) with a slower calm patrol walk (RC2); every ordinary roamer of all 13 field missions owns a real route (12 new or rewritten routes; tests); a chase breaks off by walking gap or maximum chase, with a re-notice cooldown and a bounded chase after a hit (RC3); patrols never freeze on a stage-dropped crate; brawler recovery, calm notice range and brawl reaction tuned by measurement (RC4); a human-like trap harness (input latency, timing error, no inside knowledge) with ambush / lure / bait / plain strategies and an Oshodi flow (8 of 8 seeds finish and trap the warden on Normal and Easy); docs/CAMPAIGN_COMBAT_RELIABILITY.md has the numbers, the old-against-new tables and a plain "how to beat enemies with generators". OPEN: Normal bait reaches 70 % on the first try on one of four missions (40-70 %, 70-80 % within two); the ambush needs room; Hard has no reliable generator strategy in the harness; the probe's 95 % "back on route" is 15.5 s (target 12).

Combat reliability, second round (RC9-RC12, same branch): brawler recovery 72 / 72 / 56 plus 12 after a miss, Hard speed 12, committed Hard brawlers have tunnel vision. Human-like bait first try / within two (n 20): Normal 95 / 100, 85 / 95, 100 / 100, 85 / 95 % on oshodi.approach / railEdge / mushin.market / fadeyi junctions; Hard 70 / 90, 70 / 80, 70 / 90, 80 / 85 %; Easy 100 / 100, 85 / 100, 100 / 100, 100 / 100 %; plain sight 1 of 80 (Normal), 0 of 80 (Hard). Oshodi flow: Easy 8 / 8, Normal 8 / 8, Hard 16 / 20 finished. Hard probe: 8.0 % reached an adjacent tile.

## Campaign camera, minimap discovery, asset lifecycle (branch `claude/wahala-cg-camera`, from production `0b89d09`; decisions CF1-CF7; not merged, not deployed)
Campaign missions and raids use a new `campaign` camera mode (from the match, not the arena id): no whole-district establishing view (the countdown opens on the fighter and glides in), a follow framing measured to keep about 5 tiles on every side at 740 x 360, a soft sector edge, raids that follow only when they do not fit the screen (the 17-wide raids on a 740 x 360 phone). The minimap shows only the sector, the fighter's surroundings and the route to the objective. The per-match GPU leak (42 skeleton bone textures + 4 geometries a start) is fixed. `scripts/campaign-perf.mjs` measures load, render, GPU, frame and AI cost per mission; baseline in `docs/measurements/campaign-guidance-expansion-baseline.md`. Details: docs/CAMPAIGN_CAMERA.md.

## Campaign world: campaign-only areas (branch `claude/wahala-cg-world`, from `0b89d09`; decisions WX1-WX9; not merged, not deployed)
Framework for campaign-only boards (`sim/arenas/campaign/`, `sim/mission/areas.ts`, `render/arenas/campaign/`; docs/CAMPAIGN_WORLD.md "How to add a campaign area"); Oshodi missions 1 and 2 on new boards (Orita Gate and the Dispatch Depot, 728 tiles; the Railside Streets, 854 tiles), the Oshodi boss bounded to the Rumble map's dispatch corridor. Remaining districts follow the same pattern.
- Fadeyi/Somolu campaign areas (branch `claude/wahala-cg-fadeyi`, decisions WF1-WF5): Toll Approach on the Kobo Toll Corridor (slip, checkpoint street, toll plaza corridor, tool-shed yard; 309 -> 697 walkable tiles) and Junction Run on the Somolu Side Routes (route office, back lanes, vehicle pound, Onipanu slip; 302 -> 731), both on the community kit (`KITS.fadeyiSomolu`); the boss stays on the whole Rumble map (WF5). Not merged, not deployed.

## Mushin campaign areas + the community campaign kit (branch `claude/wahala-cg-mushin`, from the integration branch at `77e128f`; decisions WM1-WM6; not merged, not deployed)
One community-district campaign kit (`render/arenas/campaign/communityKit.ts`; `campaignArena({ legend: communityLegend(L), cover: board.cover(L) })`) so Fadeyi/Somolu, Ebute Metta, Lagos Island and Lekki add a `KITS` line plus their data. Mushin missions 1 and 2 on new boards (the Ladipo side streets and the supplier yard, 684 tiles; the covered market, warehouses and service lane, 734 tiles); the Mushin boss stays on the whole Rumble map (WM6). Details: docs/CAMPAIGN_WORLD.md "Mushin".

## Lekki Phase 1 and the Ojuelegba finale on campaign areas (branch `claude/wahala-cg-lekki-finale`, from `662f8e2`; decisions WL1-WL10; not merged, not deployed)
Lekki's Gate Approach and Estate Sweep and the finale's Return to Ojuelegba and Hold the Junction each play on their own campaign-only board (834 / 854 / 821 / 863 walkable tiles against 225 / 402 / 218 / 190); Lekki through the community kit (plus a substation piece), Ojuelegba through its own cover builder (the Oshodi pattern); the Rumble Lekki and Ojuelegba maps and the finale boss unchanged (docs/CAMPAIGN_WORLD.md "Lekki Phase 1", "The Ojuelegba finale").

## Ebute Metta and Lagos Island campaign areas (branch `claude/wahala-cg-ebute-island`, from `662f8e2`; decisions WE1-WE8; not merged, not deployed)
Yard Approach on the Iron Lane Freight Yard (879 tiles), Ledger Row on the Ledger Lanes (831), Press Run on the Press Yards (736), each with 4 sub-areas, a sector gate and re-authored encounters, drawn with the community kit (`KITS.ebuteMetta`, `KITS.lagosIsland`; one backward-compatible kit option, `floor.extra`); both bosses unchanged (WE8). docs/CAMPAIGN_WORLD.md "Ebute Metta and Lagos Island".

- Classic raid enemy AI (branch `claude/wahala-cl-raid-ai`, from `514be88`; decisions RA1-RA7; docs/CLASSIC_RAID_AI.md; not merged, not deployed): raids run the campaign tactics layer without its combat model: deterministic routes derived from the board (loops round pillar blocks, corridor runs, beats, posts), sight / memory / short hearing, slower-than-player pace that planner and sim agree on, bounded pursuit, called waves; churn 31-66 -> 0 reversals per enemy-minute, corner ambushes on routes trap 100 / 72 / 25 % (Easy / Normal / Hard); every other match type byte-identical (`tests/raid-ai-isolation.test.ts`).
- Release integration (branch `claude/wahala-release-integration`, from `514be88`; decisions RI1-RI4; docs/QA_ENTRY.md): Classic raid AI + night lighting (`50666d2`) and the 18-character roster (`9ae45c6`) merged; one conflict (`scripts/campaign-perf.mjs`, both query hooks kept); the roster's restart-texture CI failure fixed at the cause (a re-dressed seat's skeleton leak, off-camera first draws); the loading screen waits up to 6 s for a match's on-demand models; temporary `?qaraid=` founder entry (no save writes).
- Classic raid combat correction (branch `claude/wahala-classic-combat-v2`, from `acaeae7`; decisions AM1-AM7; docs/CLASSIC_RAID_COMBAT.md): clockwork patrols, a chaser cap, slower and shorter pursuit, committed and escapable punches, fair calm generator vision, one blast kills an ordinary raid enemy; measured with a scripted ambusher (`scripts/raid-ambush.ts`) and the fair-fight player (`scripts/raid-live.ts`); acceptance tests A-F in `tests/raid-combat-acceptance.test.ts`.
- Classic combat correction v3 (branch `claude/wahala-classic-raid-v3`, from `ee939a3`; decisions CV1-CV7; docs/CLASSIC_RAID_COMBAT.md "v3"): calm raid guards are blind behind them and do not feel or punch a player at their back, laying a generator is silent on Easy / Normal, a blast catches an enemy on the tile it is still drawn on, an aware guard leaves a known generator's cross at once, the lieutenant shares the chaser cap and falls to fewer blasts on Easy / Normal, longer punch wind-ups on Easy / Normal; acceptance test G (rear approach); opening raid measured with `scripts/raid-first.ts`.
- Classic rear approach in the full raid (branch `claude/wahala-raid-rear`, from `b6b2367`; decision CV8): a calm guard's shoulder is seen (usual reaction), not felt at once, on Easy / Normal; `scripts/raid-rear.ts`, acceptance test H.
- Classic raid close rear approach, Normal (branch `claude/wahala-pi-campaign`, from `9491d92`; decision PI7; docs/CLASSIC_RAID_REAR.md; not merged, not deployed): a calm guard's own about-face / corner turn that reveals a player behind it is seen after `classicRaid.revealGraceTicks` (Easy 66, Normal 54, Hard 0), not felt at once; measured in the real raids with `scripts/raid-dwell.ts` / `raid-stalk.ts` / `raid-rear-full.ts`, `tests/raid-rear-reveal.test.ts`.
- Boss relay guards (branch `claude/wahala-pi-campaign`; decision PI8; docs/BOSS_JAMMER_PROTECTION.md; not merged, not deployed): Oshodi's marshal / blocker / escort defend the live dispatch relays on Normal (1) and Hard (2), none on Easy (the production fight bit for bit: `scripts/boss-trace.ts`); `scripts/boss-jammer.ts`, `tests/boss-relay-guard.test.ts`. Small measured effect, see the document.
- Player identification marker (branch `claude/wahala-player-marker`, from `ee939a3`; decisions PI1-PI6; docs/PLAYER_MARKER.md; not merged, not deployed): the local human now wears a contextual "YOU" tag drawn over bodies (subtle alone, larger and fully opaque with rivals within about 2 tiles), `original` / `indicator` (default) / `indicatorGround` switchable live; render-only, one sprite, `tests/render/player-marker.test.ts`, `scripts/player-marker-shots.mjs`.
- Founder Test Lab (branch `claude/wahala-testlab`, from `ee939a3`; decisions TL1-TL5; docs/TEST_LAB.md; temporary): `?testlab=1` replaces the menu with 7 Full Playtests and 7 Isolated Scenarios on the real modes, localStorage swapped for memory (only its feedback key is real), pass / needs improvement / failed notes with a copyable summary; supersedes `?qaraid=`; no sim or AI change.
- Occlusion readability and Sudden Death (branch `claude/wahala-visuals-sd`, from `b6b2367`; decisions OX1-OX5, SU1-SU2; render / UI only, no rule or collision change): a building that fades because it hides the fighter is now a restrained ghost (dither cap 0.88 -> 0.76, 0.62 when near) with its blocked tiles drawn on the ground (ochre rim, `QualityProfile.occlusionFootprints`), stronger as the fighter nears or pushes at it, eased smoothly; the Sudden Death title card moved into the HUD rail, times out on its own clock and goes with the match; a Rumble winner who is down when the match ends is drawn standing in the victory pose. Screenshots `docs/screenshots/occlusion/`.
- Test Lab round 2 (branch `claude/wahala-testlab2`, from `b6b2367`; decisions TL6-TL9; docs/TEST_LAB.md; temporary): the City Rumble test now reproduces a normal match (all bot levels incl. Rookie, sizes, modes, stage, duration, mixed roster, fighter; "Use Current Rumble Settings" reads the real saved settings read-only, exact configuration shown before Start; the old Easy mapping to Beginner was why it felt harder), Home is Tests Requiring Review (7, in order, three new: Lekki occluded buildings, Sudden Death test match, Classic rear ambush) plus a collapsed Completed Tests list, one-hit lethality is now an enemy-at-its-post scenario proven by play with the real bots, and the player-marker Ground style is visible (the switch itself always worked); no sim or AI change, defaults unchanged.
- Final core polish (branch `claude/wahala-final-polish`, from production `00eff0a`; decisions SDT1-SDT2, PM1, TB1-TB4; presentation and Test Lab only): the Sudden Death "central banner" was shared by normal play and the Test Lab (one component, top-centre over the board); the main timer now shows the sim's blast countdown labelled SUDDEN DEATH and the announcement is a brief rail card; Indicator + Ground is the permanent player marker (the Test Lab switch is retired); team viewers see SAFE (emerald dashed) and DANGEROUS (red + hazard hatch) blasts classified by the real damage rule, per generator owner, danger first on overlaps (`sim/systems/blastSafety.ts`, `tests/blast-safety.test.ts`, `e2e/team-blast.spec.ts`); the Test Lab queue is the five open checks plus the Team Blast scenes (`testlab/teamBlast.ts`).
- City Rumble online integration (branch `claude/wahala-online-integration`, from the mobile-performance release; docs/ONLINE_INTEGRATION.md; **not public, not deployed**): the authoritative Colyseus server and netcode from `claude/wahala-city-rumble-online-30w0rm` are in `server/` and `src/net/`; the real game UI (menu entry, room by invite code, lobby with humans and bots, loading, status chip, reconnect banner, results) drives the real match pipeline through `MatchController.startRemote`; local walking prediction with server reconciliation; configurable disconnect policy with human/bot stats split; two independent switches (build-time `WAHALA_ONLINE_ENABLED` + `WAHALA_ONLINE_URL`, run-time `?online`) with automated proof that a public build contains no online code and makes no network attempt; laptop + phones LAN setup (`npm run dev:online`, docs/CITY_RUMBLE_ONLINE_LOCAL.md) and a two-real-browser end-to-end (`npm run test:online-e2e`). Open before any live launch: hosting/TLS/region decision (founder), real-phone latency tests, per-IP limits, accounts and moderation, ranking/reward policy for bot-played time, scaling beyond one process.
- Post-integration visual review (branch `claude/wahala-pi-visual`, from production `9491d92`; decisions PIV1-PIV3; presentation only, not merged, not deployed): the main timer reads 0:00 once a Sudden Death round has a winner (the Test Lab had shown its dummy 9:2x match clock); the local fighter gets a translucent crowd silhouette where OTHER FIGHTERS (never walls or props) hide it, a live quality-ladder field (`crowdSilhouette`, off on the two Very Low rungs). Proof: `tests/ui/timer-ended.test.ts`, `tests/render/crowd-silhouette.test.ts`, `e2e/sudden-death-test.spec.ts`, `e2e/sudden-death.spec.ts`, `e2e/crowd-silhouette.spec.ts`; pictures and cost in `docs/screenshots/post-integration/` (`scripts/crowd-silhouette-shots.mjs`).
- Online server hardening (branch `claude/wahala-fu2-server`, from production `f7cf2ae`; decisions FU2S-1 to FU2S-11; docs/ONLINE_LIMITS_AND_SECURITY.md; **dormant, development-only, not public, not deployed**): QUICK PLAY has a Free-for-All / Team Rumble picker and public rooms are matched by mode (public settings belong to the server, public rooms are not joinable by code); the server enforces global room / playing-room / connection caps, a CPU-cost budget with a FIFO start queue, per-guest-session and per-address token buckets, idle-lobby expiry and an outbound-buffer cut-off, and answers `server_busy` / `rate_limited` / `room_unavailable` with retry times the entry screen words plainly; `/metrics` is absent in production without its token, `RUMBLE_TEST_FAST` is refused in production, `X-Forwarded-For` is believed only from `RUMBLE_TRUSTED_PROXIES`, a join by code answers one way, logs name rooms by a hash, reserved / impersonating nicknames are refused. Two Ops audits re-checked against the code (section 1 of the doc) and the same abuse probe run before / after. Reliability: the two-browser e2e failures were starved pages (software WebGL blocked a page's main thread for up to 83 s) plus a REAL server defect (a socket that dropped again before its join acknowledgement lost the seat for good), fixed with a regression test; the check now pins server and browsers apart, samples the server's load, runs a light profile, and has its own non-required CI job `online-e2e`; the 30 s reconnection expiry is proven with the real clock. A repeatable 30-minute soak (`npm run soak -- --duration 1800`) reports dropped ticks, event loop, CPU, post-GC memory, retained rooms, timers, sockets, listeners and the machine load (`docs/measurements/rumble-online/soak-30min.*`): heap stable, 0 of 233 rooms retained, handles flat, but resident memory creeps up (402 -> 423 MB over the thirds, unexplained, needs a 2-hour run); it ran on a machine loaded by other work, so its CPU figures are pessimistic. Not done, on purpose: hosting, TLS, a CDN, accounts, ranking, rewards, real-phone tests.
- Public offline UX, release checkpoint 1 (branch `claude/wahala-fu2-ux`, from production `f7cf2ae`; decisions FU2-1 to FU2-9; docs/measurements/fu2/README.md; not merged, not deployed): **Quick Start** is now an offline City Rumble Free-for-All (16 fighters, Rookie bots, 3:00, Ojuelegba Underbridge), not the old beginner Classic match, with the saved audio / controls / graphics / match setup untouched; Choose How to Play is City Rumble first (gold, widest), Quick Start, Junction Blast (secondary, unchanged and not renamed); Home has a **Music Data Saver** ON / OFF (auto) button that edits the same saved setting as Settings > Audio and says it saves music only; the arena the player is choosing is warmed into the cache at low priority on the setup / fighter screens (the model wait after Start fell from 4.7 s to 0.2 s on a throttled 4G, 36 s to 33 s on Fast 3G; off with Save-Data, Data Saver On, 2G, offline, `?noprefetch`; Play-screen warming left opt-in, `?prefetchplay`); the reported Data Saver lag in a 32-fighter match was investigated and not reproduced (no code path, 30 interleaved runs); the public build is checked to make no online or cross-origin request. Proof: `tests/app/quickMatch.test.ts`, `tests/ui/dataSaverShortcut.test.ts`, `tests/app/arenaPrefetch.test.ts`, `tests/render/warm.test.ts`, `tests/ui/menuScreens.test.ts`, `e2e/six-screen-ui.spec.ts`, `e2e/menu.spec.ts`, `e2e/model-loading.spec.ts`, `e2e/offline-cache.spec.ts`; tools `scripts/arena-load-measure.mjs`, `scripts/data-saver-lag-compare.mjs`.
- FU2 QA review (branch `claude/wahala-fu2-qa`, from production `f7cf2ae`; decisions FU2Q-1 to FU2Q-6; measurement, tests and docs only, no `src/` change): PI7's reveal grace in the night Records Vault is a delay of the torch reaction and not an exploit (docs/NIGHT_RAID_REAR_REVIEW.md); relay guards (PI8) are proven inert for every boss but Oshodi (docs/BOSS_RELAY_SCOPE.md, `tests/boss-relay-scope.test.ts`); boss acceptance table at 16 seeds (docs/BOSS_ACCEPTANCE_FU2.md, weak cells flagged for a separate balance pass); the 21-mission human acceptance plan (docs/CAMPAIGN_ACCEPTANCE_PLAN.md) and the six-item founder checklist (docs/FOUNDER_ACCEPTANCE_FU2.md; Quick Start and Music Data Saver items marked to be confirmed against their build). Nothing is human-verified by this branch.
- Final menu UX (branch `claude/wahala-menu-final`, decision QS1, `docs/STITCH_UI.md`): Home = QUICK START / PLAY / BREAK THE RING / LEARN TO PLAY (no Music Data Saver button), Choose How to Play = City Rumble + Junction Blast with separate setups, "Classic Blast" renamed JUNCTION BLAST in all player-visible text (internal ids unchanged), random seeded Quick Start (7 stages x FFA/Team x 24/32 fighters, Standard bots, 3 min). Proof: `tests/app/quickMatch.test.ts` (draw distribution, 28 stage x ruleset x roster builds, bots playing 24 / 32), `tests/ui/menuScreens.test.ts`, `e2e/six-screen-ui.spec.ts`, `e2e/menu.spec.ts`, `e2e/match-loading.spec.ts`.
- Player platform in the browser client (branch `claude/wahala-mp-client`; docs/PLATFORM_CLIENT.md; **private tests only, not public, not deployed**): in a server build made with `WAHALA_PLATFORM_URL` (flags `platform` / `platformEndpoint`, define `__WAHALA_PLATFORM__`) the Online City Rumble screens add platform guest identity (rotating tokens in `wahala.platform.v1`, memory fallback), nickname, friends by code, blocks, parties with invitations, the leader's host-ticket private room + code report and members joining with fresh single-use tickets, a VERIFIED tag, mute / block / report (local hide for guests), preset quick signals (room panels, HUD rail in a match). Unit / SSR tests only; no browser run; the default build provably contains none of it.
- Private multiplayer integration (branch `claude/wahala-private-multiplayer-v1`, decisions MP-PLAT, MP-SIG, MP-RM, MP-OK; `docs/PLATFORM_SERVER_LINK.md`, `docs/PLATFORM_CLIENT.md`, `docs/PLATFORM_LOCAL_TEST.md`, `docs/PLATFORM_BETA_REQUIREMENTS.md`; **not merged, not deployed, nothing public**): the match server verifies signed platform tickets (forged / expired / replayed / mis-scoped refused, guests unchanged, verified seats show the platform nickname and id), reports trusted results to the platform (server-signed, fire and forget) and relays the 21 preset signals through the platform's mute / block / restriction filter; the browser client has guest identity, nicknames, friends, party, one-private-room handoff, verified badge, mute / block / report, quick signals (online build only: the default bundle is unchanged). Proof: `server/test/platform*.test.ts`, `player-platform/test/integration.wired.test.ts` (also on PostgreSQL 16.15), `scripts/mp/restart-check.mjs`, `e2e/private-multiplayer.spec.ts` (`npm run test:private-e2e`, two real browsers). Real phones: not tested.

## Platform PostgreSQL suite count, reconciled (2026-11-26)

`player-platform` on real PostgreSQL 16.15 (`PLATFORM_TEST_DATABASE_URL`): **182 of 182 pass, 0 skipped, 0 failed** (14 files; `vitest --reporter=json`). The earlier "180 of 181" is explained: the platform branch's 181 tests included the two in `test/handshake.test.ts`, which ran against an UNMODIFIED match server. Once the match server started refusing tickets unless it is configured as a platform-linked server (decision MP-PLAT, "tickets are not accepted by this server: join as a guest"), the first of those two failed by design; running the old file unchanged against the current server reproduces exactly that, one failed and one passed. It was not a defect of the platform or the server: the test's premise (a ticket accepted by a server with no platform link) was the thing the integration removed. `handshake.test.ts` was replaced by `integration.wired.test.ts` (3 tests on a platform-linked server, including the rematch), so 181 - 2 + 3 = 182. Nothing is excluded or skipped; the wired test is gated by `describe.skipIf(!haveServer)` and `haveServer` is true when `server/` dependencies are installed (as in CI's server job and here). The exact output of the original 180/181 run was not kept, so the identification of the failing test rests on this reproduction, not on that log.

## Beta testing Control Centre (branch `claude/wahala-beta-control-centre-v1`, decisions CC-1 to CC-12; `docs/ops/CONTROL_CENTRE.md`; **not merged, not deployed, nothing public**)

Built on the founder-laptop tunnel (`npm run beta:tunnel`): a founder-only, loopback-only page to run the 2 / 4 / 8 / 16 / 32-human capacity tests (always 32 competitors) with no code change, rebuild or Docker restart between capacities.

* **Done and tested:** match-server control plane, presets and server-side validation, strict start with explicit recorded overrides, one active test match, consecutive matches in one room (`server/test/*`, `tests/ops/*`); platform test-session tickets; client join with no room code and the controlled lobby; opt-in telemetry; report and verdict model with configurable thresholds; Control Centre server (guards, testers, sampler, reports) and panel (98 checks against a mock server); headless harness; HudRail case-collision fix with a guard test; consecutive-match regression coverage for the CI run 358 report (no cause found, no fix claimed: FC-8).
* **Real-stack acceptance, simulated Cloudflare, real browsers on Linux:** `npm run test:control-centre-e2e` (results in `docs/measurements/control-centre/`; see the section "Acceptance results" in `docs/ops/CONTROL_CENTRE.md`).
* **Existing suite:** `npm run test:beta-tunnel-e2e` gives 53 of 54 here; the same 1 check (WebSocket upgrades counted, 3 against a threshold of 4) fails identically on the base commit `a53ff42`, so it is not a regression of this work (details in `docs/ops/CONTROL_CENTRE.md` section 15); the recorded 54 / 0 result was not overwritten.
* **Not done, so not claimed:** any physical phone, any remote human, real Cloudflare network, a Mac run of the launcher, real-person capacity at 8 / 16 / 32. The simulated-client runs are labelled SIMULATED and are not acceptance.

## Career Stage B: persistent XP and the first unlock (branch `claude/wahala-career-stage-b-v1`, closed beta only, not merged, not deployed)

Design, rules, migration, security, test procedure and the Stage A merge plan: `docs/CAREER_STAGE_B.md`.

* **Done and tested:** migration `0008_career.sql`; pure versioned rules (`career-beta-1`); `CareerService` (award inside the report transaction, summaries, equip, erase); routes `GET /v1/me/career`, `GET /v1/me/career/matches/{ref}`, `PUT /v1/me/career/banner`, `POST /v1/quick-play/ticket`; match-server provenance stamp, winner and per-seat measurements in the signed report; optional quick-play tickets behind `PLATFORM_QUICK_TICKETS` (default off); client CAREER tab, room card, post-match career panel, two original banners; quick-play ticket plumbing with a one-time retry without it.
* **Tests:** `player-platform/test/career*.test.ts` (rules, HTTP end to end incl. forged / duplicate / concurrent / bot-time / daily / repeat / guest), `integration.wired` and `integration.quick` (real match server), `server/test/careerFacts.test.ts`, `tests/ui/career-screens.test.ts`, controller and flow tests, `tests/career-isolation.test.ts`.
* **Real browser:** `scripts/career-shots.mjs` drives the real platform and the real platform-enabled client (`docs/screenshots/career-stage-b/`). Reports were signed by the script, not played in a 32-fighter match.
* **Beta-test readiness (CSB-8, CSB-9):** Career XP and quick tickets default OFF (`PLATFORM_CAREER_ENABLED` is now opt-in); compose wiring verified with `docker compose config` and `tests/ops/career-flags.test.ts`; launcher `--career-xp-test`, `backup`, `career-reset`; `Start WAHALA XP Test.command`; the founder test card is `docs/CAREER_STAGE_B.md` section 8. Tests: platform `config.test.ts`, `career.reset.test.ts`, `tests/ops/career-flags.test.ts`.
* **Not done, so not claimed:** a real two-human quick-play match through the Mac stack, a phone run, an account-upgrade button in the client, anti-collusion beyond the daily and repeat limits, Stage A merge, anything in production.

- Career & Arsenal, Stage A (branch `claude/wahala-career-arsenal-v1`, from production `10d0b263`; decisions CA1-CA8, `docs/CAREER_ARSENAL_STAGE_A.md`; not merged, not deployed, no pull request): the Fighter screen is now **Fighter & Loadout** with four named, saved, editable slots (local only; `wahala.loadouts.v1`); a **local-only** experimental generator arsenal (Standard / Quick-Fuse / Wide-Area) behind `?arsenal` or the Test Lab, switchable from the pause menu (also inside the Test Lab); measurement script and honest balance report (`docs/CAREER_ARSENAL_BALANCE.md`, no balance claimed); read-only hazard audit (`docs/CAREER_ARSENAL_HAZARDS.md`); design-only progression plan (`docs/CAREER_ARSENAL_PROGRESSION.md`). **Not implemented:** server-held loadouts or inventory, XP, mastery, unlocks, payments, premium currency, Battle Pass, any hazard rule change, online use of the variants. Proof: `tests/arsenal.test.ts`, `tests/arsenal-fairness.test.ts`, `tests/app/loadouts.test.ts`, `e2e/loadout.spec.ts`, `e2e/menu.spec.ts`.
- Career & Arsenal Stage A review preparation (same branch): `npm run preview:phone` (LAN preview of the offline build, `docs/CAREER_ARSENAL_PREVIEW.md`), an online-isolation test, a four-slot persistence e2e and nine phone landscape sizes, the HUD chip hidden in online matches, and a read-only oil-slide investigation (`docs/CAREER_ARSENAL_HAZARDS.md` sections 9-10, `scripts/oil-slide-audit.ts`). Generator numbers unchanged; no gameplay rule changed; nothing merged or deployed.
- Hazard visual polish (branch `claude/wahala-hazard-visual-polish-v1`, from the Stage A branch `25cc61c4`; decisions HV1-HV5, `docs/CAREER_ARSENAL_HAZARDS.md` section 11; render only, not merged, not deployed, no pull request): a fighter on oil no longer runs under a tilted body (the run clip is held off, the limbs fling and scrabble on top of the standing clip, grit and droplets kick up behind the heels), a pothole's stumble now lasts exactly the sim's daze and sinks the body into the hole, and both trap surfaces were redrawn (a lobed glossy slick with a wet rim and tyre tracks; a recessed pothole with a raised lip, sun-consistent shading and a spray-paint ring), with the live-trap ring violet for oil and orange for a pothole. `src/sim` and `server/` are untouched (trap rules, movement, collision, generators and damage unchanged). Not done: a hand-keyed `Slip` clip (needs the Blender asset pipeline). Also in this branch: `docs/CAREER_STAGE_B_PLAN.md`, the implementation-ready design for Career XP, mastery, server loadouts and unlocks (design only, nothing built, live multiplayer untouched).

- Learn to Play audit and overhaul (branch `claude/wahala-tutorial-ux-audit-v1`, from `claude/wahala-stitch-uiux-v1` @ `10d0b263`; decisions TU1-TU10; docs/WAHALA_COMPLETE_MENU_UX_AUDIT.md; not merged, not deployed, no sim, balance, campaign or multiplayer change): 24 lessons in 6 courses (was 23; the "20 lessons in 5 courses" line above is the original WE2 count). New third Beginner lesson `rumble-blast` teaches the City Rumble round blast and finishing it offers PLAY A MATCH; every lesson carries a rules badge (All modes / Junction Blast / City Rumble / Pilot); survival lesson needs three generators; Remote Detonator is taught as hold A (or B); the Gloves lesson is no longer called "Punch"; one name, Learn to Play; the lesson panel pins its controls on phone landscape (all at least 44 px). Verified by tests/tutorial/claims.test.ts and e2e/tutorial-ux.spec.ts. Not done: campaign lesson, Rumble scoring / Sudden Death / collapse lessons (founder decision).
- Final UI/UX refinement (branch `claude/wahala-ui-refinement-v1`, from `claude/wahala-tutorial-ux-audit-v1` @ `577ea866`; decisions UR1-UR12; docs/UI_REFINEMENT_V1.md; not merged, not deployed, no sim, balance, campaign-rule, multiplayer or art change): on short landscape phones the Results actions, the campaign map with its primary action, and the lesson panel's task instruction are all on screen; Match Setup shows mode, fighters and bot difficulty first; Ready's EDIT links are quiet; the Combat Test Lab picker is behind `?combatlab`; Home says what Quick Start is and calls the second button CHOOSE MODE; Choose Mode draws each game's blast shape; **Quick Start is temporarily Free-for-All only** (`QUICK_TEAM_ENABLED` in `src/app/quickMatch.ts`). The Fighter Builder / Career XP loadout UX is specified, not built.
