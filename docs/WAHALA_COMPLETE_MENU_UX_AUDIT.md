# WAHALA! complete menu UX audit and Learn to Play overhaul (evidence package)

Branch `claude/wahala-tutorial-ux-audit-v1`, from production `claude/wahala-stitch-uiux-v1` @ `10d0b263` (the deployed build is `d164e456`, one docs commit behind). 21 December 2026. Not merged, not deployed, no pull request. No change to combat balance, generator rules, campaign rewards, multiplayer or the `src/sim` engine. Decisions are TU1 to TU10 in `docs/DECISIONS.md`.

**How to read the evidence tags.** `[browser]` = seen in a real Chromium run on this branch's build; `[measured]` = from `getBoundingClientRect` or computed style; `[code]` = file and line on the named branch; `[inferred]` = reasoning, not observed. Nothing is marked verified that was only read.

**Method limits.** Chromium with software WebGL (SwiftShader), device scale factor 1, touch + mobile emulation for the phone sizes, no real phone. The "production" screens below were captured from this branch's build, which is production plus the tutorial and wording changes described in Part A. Those changes touch only Learn to Play (its list, panel, first-visit card, Settings wording); every other screen in the tour is unchanged production. The results screen was staged (all rivals set to eliminated by the test hook, so it shows a Sudden Death draw), so its headline is not a typical result; its layout is real.

---

## 0. Evidence index

| What | Where | Branch / commit |
| --- | --- | --- |
| Production menu tour, 21 screens x 3 sizes (desktop 1280x720, phone 844x390, phone 740x360) | `docs/screenshots/menu-ux-audit/production/<size>-<NN>-<screen>.jpg` | this branch (production `10d0b263` + Part A) |
| Tutorial before / after (first-visit card, lesson 1 demo, lesson 1 practice; 4 sizes, plus portrait demo) | `docs/screenshots/tutorial-ux/before/` and `.../after/` | before = `10d0b263`; after = this branch |
| New lesson 3, phone and desktop, real controls, "Lesson complete" + PLAY A MATCH | `docs/screenshots/tutorial-ux/after/rumble-blast-*.jpg` | this branch |
| Fighter Builder (Stage A) screens, 40 | `docs/screenshots/menu-ux-audit/experimental/stage-a/stageA-25cc61c-*.png` | `claude/wahala-career-arsenal-v1` @ `25cc61c` only |
| Career XP (Stage B) screens, 46 | `.../experimental/stage-b/stageB-b7526d2-*.png` | `claude/wahala-career-stage-b-v1` @ `b7526d2` only |
| Hosted-beta guest entry and Quick Match screens, 27 | `.../experimental/hosted-beta/hosted-3d9d0b8-*.png` | `claude/wahala-hosted-beta-foundation-v1` @ `3d9d0b8` only |
| Experimental findings in full (capability tables, measurements, limits) | `docs/screenshots/menu-ux-audit/experimental/FINDINGS.md` | the three branches above |
| Reviewer briefs | `docs/UX_REVIEW_BRIEF_CHATGPT.md`, `docs/UX_REVIEW_BRIEF_GEMINI.md` | |

**No screenshot from one experimental branch is shown beside another.** Stage A (Fighter Builder) and Stage B (Career XP) are not in each other's branch, so there is no build in which a player can see both (section B7).

### Branch map (verified with `git merge-base --is-ancestor`)

- Deployed production = `claude/wahala-stitch-uiux-v1` @ `d164e456`. `main` is an "Initial commit" only; nothing real is on it.
- Stage A (`career-arsenal-v1`, 3 commits) branches from production `10d0b263`.
- Stage B (`career-stage-b-v1`, 102 ahead), hosted beta (`hosted-beta-foundation-v1`, 103 ahead) and team-combat (`team-combat-experiment-v1`, 106 ahead) each sit on the same 100-commit multiplayer-beta stack plus 2, 3 and 6 commits of their own. No one of them contains another. Stage B does **not** contain Stage A's Fighter & Loadout screen. Team-combat touches no menu, loadout or career file.

---

# PART A: Learn to Play (tutorial) audit and overhaul

## A1. The 23 lessons audited (before) and what the audit found

Method: the full text of every lesson was dumped from source and read against the sim config; every lesson's real blast mode, generator capacity and range was probed by running its practice board; the first-visit and lesson flows were driven in a real browser at 5 sizes; the panel geometry was measured.

### Major problems (ranked)

| # | Severity | Problem | Evidence |
| --- | --- | --- | --- |
| T1 | **High** | **The beginner path teaches a different game from the one Home starts.** QUICK START is always an offline City Rumble (round blast, start capacity 2, range cap 5, crates drop nothing). 16 of the 23 lessons ran Junction Blast (plus-shaped blast, capacity 1 to 6, range 2 to 8, crates drop pickups). "Escaping the blast: turn a corner, the diagonal is safe" and "The plus-shaped reach: never diagonal" are actively **wrong** in a City Rumble. | [measured] per-lesson probe of `game`, `blastMode`, capacity, range; `src/sim/modes.ts` `BLAST_RULE_BY_GAME`; `docs/DECISIONS.md` QS1 |
| T2 | **High** | **No lesson explained the round blast.** The City Rumble lessons (Last Player Standing, Free-for-All, Team) ran on radial rules silently. | [code] |
| T3 | **High** | **Lesson controls fell off phone screens.** On the panel at 844x390 Skip lesson was below the fold (panel overflowed 68 px); at 740x360 and 667x375 Restart, Pause, Skip and sometimes Exit were out of reach without scrolling (overflow 143 and 175 px). Buttons were 25 to 32 px tall (project rule: 44 px). Desktop was fine. | [measured] before / after table below; `docs/screenshots/tutorial-ux/before/` |
| T4 | Medium | The Last Player Standing lesson's second task said "place two generators at once" but City Rumble already starts with capacity 2, so it completed **without** the reward it was meant to teach. | [code] `modes.ts` `done: >= 2`; capacity probe |
| T5 | Medium | The Remote Detonator lesson said "hold B" only, but **hold A is the primary** (decision OJ2); its own demo caption said "HOLD A (or B)". | [code] `tricks.ts` vs `hints.ts` |
| T6 | Medium | The lesson "Punch (Mechanic Gloves)" collided with the fighter's Button B Punch (Street Baller) / Daze Punch (Lekki Boy) / Shove (Campus Queen). A beginner could not tell a pickup from a fighter ability. | [code] |
| T7 | Medium | One feature, four names: Home "Learn to Play"; first-visit card "Training Academy"; list heading "Training Academy"; Settings "Academy narration". | [browser] `docs/screenshots/tutorial-ux/before/*-01-first-visit.jpg` |
| T8 | Medium | The first-visit card promised no length and the first lesson list gave no sense of "what is enough for a first match". | [browser] |
| T9 | Low | The green destination marker is a tiny faint dot at phone scale on a dark board. | [browser] before shots |
| T10 | Low | Extra Socket / Petrol facts gave only the Junction Blast numbers (6 and 8); City Rumble reaches 3 and 5. | [code] vs `config.ts` |
| T11 | Info | Portrait: a designed "Turn your phone sideways" overlay covers the lesson and its controls. That is intended (play needs landscape) and was left alone. | [browser] `before/portrait-02-lesson1-demo.jpg` |
| T12 | Info | `docs/DECISIONS.md` WE2 says "20 lessons in 5 courses"; the real count was 23 in 6, now 24 in 6. | [code] |

What was already right: the Academy's architecture (real engine, scripted demo, human practice checked by sim events, retry from checkpoints, forward only when completed or skipped), skip/restart/exit, progress persistence in `wahala.academy.v1`, no experimental feature taught (Squad Skirmish, Hold the Junction, alternative generators, online loadouts appear in no lesson), the fighter-melee fact ("Punch / Daze Punch / Shove") and that the panel never overlaps the board (0 px at every size, panel about a quarter of the width).

### Lesson inventory after this branch (24 lessons, 6 courses)

Badge = what the player now sees on the row and panel. "All modes" lessons were checked by `tests/tutorial/claims.test.ts` to run the same under both blast shapes or to make no shape claim.

| # | Course | Lesson (id) | Badge | Tasks | Audit result after changes |
| --- | --- | --- | --- | --- | --- |
| 1 | Beginner | Moving & turning (`move`) | All modes | 3 | Correct: joystick / keys, markers, turn-on-the-spot. Instruction wording is long on touch (left; tests reference it). |
| 2 | Beginner | Button A: place a generator (`place`) | All modes | 3 | Fact now says crate pickups are Junction Blast only. |
| 3 | Beginner | **City Rumble: round blasts (`rumble-blast`) NEW** | City Rumble | 2 | Demo then practice on real Last Player Standing rules (same radial blast and Rumble economy as Free-for-All); a dummy on the diagonal a plus can never reach; finishing offers PLAY A MATCH. |
| 4 | Beginner | Escaping the blast (`escape`) | Junction Blast | 3 | Correct for Junction Blast; text now says so. |
| 5 | Beginner | The plus-shaped reach (`cross`) | Junction Blast | 1 | Same. |
| 6 | Beginner | Shelter: pillars & crates (`safety`) | Junction Blast | 5 | Same. |
| 7 | Generators | Extra Socket (`multiple`) | All modes | 2 | Fact gives both numbers (Junction Blast up to 6; City Rumble 2, reaching 3). |
| 8 | Generators | Petrol: a longer blast (`range`) | All modes | 2 | Both numbers (8 along each arm; round up to 5). |
| 9 | Generators | Square Blast (`square`) | All modes | 2 | Unchanged. |
| 10 | Generators | Okada & Armour (`protection`) | All modes | 5 | Unchanged. |
| 11 | Generators | Kick (Football Boots) (`kick`) | All modes | 3 | Unchanged. |
| 12 | Generators | **Mechanic Gloves: send it flying** (`punch`) | All modes | 3 | Renamed; says the gloves are a pickup, not Button B. |
| 13 | Generators | Disarm (Kill Switch) (`disarm`) | All modes | 3 | Unchanged. |
| 14 | Generators | Generator Pass (`pass`) | All modes | 3 | Unchanged. |
| 15 | Generators | **Remote Detonator (hold A or B)** (`remote`) | All modes | 4 | Title, objective, task and failsafe text corrected; new `{holdA}` hint token (touch and keyboard wording). |
| 16 | Combat | Button B: hit (`melee`) | All modes | 3 | Fact added: your generators do the eliminating; a hit only controls a rival (holds, staggers or pushes). Never teaches that melee replaces a generator elimination. |
| 17 | Combat | Button B: your vehicle (`vehicle`) | All modes | 3 | Unchanged. |
| 18 | Junction Blast | Wahala Crush (`crush`) | Junction Blast | 2 | Tagged. |
| 19 | City Rumble | Last Player Standing (`survival`) | City Rumble | 2 | Second task now needs **three** generators; wording "you start with two; the Extra Socket gave you a third". |
| 20 | City Rumble | Free-for-All: respawns (`deathmatch`) | City Rumble | 3 | Tagged. |
| 21 | City Rumble | Team Deathmatch (`team`) | City Rumble | 2 | Tagged. |
| 22 | Advanced | Agbero: bait and blast (`trap-agbero`) | Pilot | 4 | Tagged "Pilot · not a match rule". |
| 23 | Advanced | Bottle Thrower: the corner (`trap-thrower`) | Pilot | 3 | Same. |
| 24 | Advanced | The hidden generator (`trap-hidden`) | Pilot | 2 | Same. |

Every lesson still has: objective, a real-engine demo, the player's own practice with marked targets, per-task praise, mistake tips, unlimited restarts from checkpoints, Skip lesson, Exit, and progress saved on this device.

## A2. Changes implemented (decisions TU1 to TU10)

1. **New third Beginner lesson `rumble-blast`** (TU1). Demo: a generator in open ground, "everything inside the red circle burns, diagonals too", the dummy on the diagonal is caught, "in Junction Blast a plus would have missed it". Practice: stand on the marked tile, place, run clear and catch the target (task 1); then place one and leave the circle on your own (task 2). Finishing it shows "Lesson complete! That is enough for a first match: play one now, or keep learning." and a **PLAY A MATCH** button that leaves the lesson and starts the same offline Quick Start as Home (`commands.playFirstMatch`). Nothing forces it.
2. **Beginner order is now move, place, rumble-blast, then three Junction Blast lessons** (TU1) and the Beginner blurb says "Three short lessons are all a first match needs; then Junction Blast basics."
3. **Every lesson names its rules** (TU2): `All modes` / `Junction Blast` / `City Rumble` / `Pilot · not a match rule` badge on list rows and in the lesson panel; Junction-only facts say "In Junction Blast".
4. **Wrong or misleading text fixed** (TU3 to TU5): survival task needs three; Remote Detonator is hold A or B; Gloves renamed; melee fact added; Extra Socket and Petrol give both numbers.
5. **One name, Learn to Play** (TU6): first-visit card ("New here? Learn to Play starts with three short lessons: move, drop a generator and dodge a City Rumble blast. You can skip it and come back any time."), list heading, Home tile sub ("Short lessons"), Settings ("Lesson narration"), list button ("Start learning / Continue learning / Learn again"). The first-visit card stays optional with a Skip.
6. **Lesson panel keeps its controls on screen** (TU7): pinned header (lessons list, progress, Exit), scrolling middle, pinned footer (Again / Pause / Your turn or Restart / Pause, previous, Skip lesson). Every button is 44 px tall. On very short phones (height up to 420 px) the goal line is hidden (the demo caption and task carry it), and on panels narrower than 760 px the demo's Again and Pause show their icon only (with aria-labels), so nothing is clipped.
7. **Destination marker easier to see** (TU8, render only): stronger fill and ring plus an expanding ripple.
8. **Facts are tested, not trusted** (TU9): `tests/tutorial/claims.test.ts` and `e2e/tutorial-ux.spec.ts` (section A4).

### Before / after, lesson panel on phones (`[measured]`, `getBoundingClientRect`, Playwright, lesson 1 practice)

| Size | Panel overflow before to after | Controls out of reach before | Smallest button before to after |
| --- | --- | --- | --- |
| desktop 1280x720 | 19 px to 0 | none | 27 px to 44 px |
| phone 844x390 | 68 px to 0 | Skip lesson, previous | 25 px to 44 px |
| phone 740x360 | 143 px to 0 | Exit, Lessons, Restart, Pause, Skip, previous | 25 px to 44 px |
| phone 667x375 | 175 px to 0 | the same six | 25 px to 44 px |

Panel over the board: 0 px before and after at every size (it never covered playable tiles). Screens: `docs/screenshots/tutorial-ux/before/` and `.../after/`.

## A3. Beginner learning-flow improvements (what the player now experiences)

1. First visit: a short card with a time promise and an equal-size Skip. 2. Lessons 1 to 3 are all a first match needs, and the third is in the mode Quick Start plays. 3. Each lesson shows goal, demo, then the player does it, with the target marked and praise on success. 4. After lesson 3 the player is offered a match, immediately. 5. Everything else (Junction Blast basics, power-ups, tricks, combat, mode rules, traps) is in Learn to Play, labelled by the rules it belongs to. 6. A returning player is never forced into anything; progress and skips are remembered.

## A4. Verification

| Check | Result |
| --- | --- |
| Baseline on `10d0b263` before any change | typecheck 0; lint 0; 354 test files, **5500 tests passed** (11 skipped); build 0 |
| New / changed unit tests | `claims.test.ts` (badge vs real blast mode of every demo and practice; plus-only claims only under Junction Blast; numbers in text vs config: fuse, Extra Socket 6/2/3, Petrol 8/5, remote failsafe, gloves reach, Crush time, survival capacity; fighter attack names; melee never replaces generator eliminations; gloves lesson not titled "Punch"), `practice.test.ts` (rumble-blast solution; survival needs three), `demos.test.ts` (round blast catches the diagonal dummy and the same geometry under `plus` misses it), `controller`, `progress`, `legend`, `academyModel` |
| Real browser | `e2e/tutorial-ux.spec.ts`: Exit, Lessons, Restart, Pause, Skip, previous, Again and Your turn fully on screen and >= 43.5 px tall at 844x390, 750x336, 740x360, 667x375 in demo and practice; lesson 3 driven with the real touch controls (mobile project) and keyboard (desktop project) through both tasks to "Lesson complete" and PLAY A MATCH, which starts a Quick Start; naming and badges |
| Full gates on the final tree | `npm run typecheck` 0; `npm run lint` 0; full `vitest run`: 354 files, **5538 tests passed**, 1 failure that was only the Academy-digest pin gaining the new lesson (the 23 existing lessons' digests unchanged; pinned in `tests/raid-ai-isolation.test.ts`, then 2/2 passed); `npm run check:static` passed; Prettier clean on every line this branch changed (two files, `src/tutorial/index.ts` and `src/ui/HowToPlay.css`, already had unrelated Prettier differences on `10d0b263`; untouched); browser: `tutorial-ux`, `tutorial`, `onboarding`, `academy-tactics`, `menu`, `six-screen-ui` specs on the mobile and desktop projects: **56 passed, 18 skipped (project-specific), 0 failed** |
| Portrait | The designed "Turn your phone sideways" overlay covers lessons (screenshot only; whether the demo keeps running behind it was not checked) |

Not done, and why: a **campaign lesson** (the campaign already teaches in-mission through briefing screens, an objective HUD with counts, pins, an edge compass, a raid brief overlay "DESTROY 3 MARKED CARGO", walk-through checkpoints and HUD tags GO TO / HOLD / DEFEAT / ESCAPE / RETURN, per `docs/MISSION_GUIDANCE.md` and `docs/CHECKPOINT_CLARITY.md`) and lessons for **City Rumble scoring, results, Sudden Death, the collapse warning and temporary pickups** (the in-match HUD and results screen carry these; a lesson for them is a content decision, section 10 item 2). Portrait was left as the intended rotate overlay.

---

# PART B: Menu UX audit

## B1. The real user flow (production, phone landscape; every step is a screenshot)

Test ids in brackets. Screens named in the file `<size>-<NN>-<name>.jpg`.

1. **Home** (`01 home-first-visit-card`, `02 home`): four buttons: QUICK START ("RANDOM CITY RUMBLE"), PLAY ("CITY RUMBLE · JUNCTION BLAST"), BREAK THE RING ("STORY CAMPAIGN"), LEARN TO PLAY; Settings and Sound icons bottom left. A first-visit card appears once, with START TUTORIAL and SKIP TO MENU.
2. **Quick Start** (`18 in-match-quick-start`): one tap, no setup, an offline City Rumble: Free-for-All or Team Deathmatch (random), 24 or 32 fighters, Standard bots, 3 minutes (decision QS1). The pause card in the tour shows "Team Deathmatch · 16 v 16 · 3 min" with 32 fighters.
3. **PLAY** (`03 play-choose-how-to-play`): two cards, City Rumble (first, gold) and Junction Blast.
4. **Match Setup** (`04 setup-city-rumble`, `07 setup-junction-blast`): arenas, mode (Free-for-All / Team Deathmatch / Last Player Standing), fighters 8 to 32, bot difficulty (same for all or mixed roster), START MATCH and REVIEW.
5. **Fighter** (`05 fighter-select`): three playable fighters with melee name, cooldown and effect.
6. **Ready to Fight** (`06 ready-city-rumble`): five editable rows and a match-rules list, START MATCH.
7. **Story campaign** (`08 campaign-start-card` with difficulty, `09 prologue`, `10 map`, `11 district-selected`, `12 mission-brief`): district map, current-mission strip, district card with its three sections, START OSHODI.
8. **Learn to Play** (`13 list`, `14 lesson-1-demo`, `15 lesson-1-practice`): six sections, rows with badges, lesson panel beside the live game.
9. **Settings** (`16`, `17`): Audio, Controls, Access tabs.
10. **Pause** (`19`, `20`): Resume, Restart, Controls, Settings & Sound, Exit Match, plus the Combat Test Lab block. **Results** (`21`): the staged draw.

Not captured: the Exit-match confirmation ("Leave this match?"), the campaign in-mission HUD and the campaign results/rewards screens (not reachable without playing a mission to its end; they are covered by `e2e/campaign-*.spec.ts`).

## B2. Issues in the production menus, ranked

Severity: **High** = a real player on a phone is blocked or misled; **Medium** = friction or misread; **Low** = polish.

| # | Sev | Issue | Evidence |
| --- | --- | --- | --- |
| M1 | High | **Story Campaign on phone landscape: the map is mostly below the fold.** The current-mission strip takes a quarter to a third of the screen; the map and district card show as a ~150 px strip. Tapping a district scrolls the page to the mission list and the map disappears entirely at 740x360, so the player has no map and a half-cut list. | [browser] `phone844-10`, `phone740-10`, `phone740-12` vs `desktop-10` |
| M2 | High | **The Combat Test Lab is in every local City Rumble's pause menu** (levels "Junction+", "Balanced", "Arcade", "Maximum Punch · Playtest extreme"), directly under Exit Match. At 740x360 it begins at the bottom edge and its explanation is cut off. It is gated only by "local City Rumble, not a mission or raid", not by a flag (`CombatLabPauseSection` returns null only if `combatLabAvailable()` is false). A new player in their first pause sees test tooling. | [browser] `desktop-19`, `phone740-19`; [code] `src/ui/CombatLab.tsx:35-37`, `MatchController.ts:642` |
| M3 | Medium | **Results: the three actions (Rematch, Change setup, Main menu) are below the fold at 844x390** (the art column takes 40 % of the width and the table the rest). The player must scroll to leave. (Staged draw, but the layout is the real one.) | [browser] `phone844-21` vs `desktop-21` |
| M4 | Medium | **Match Setup on phone: three of the seven arenas, the bot-difficulty control and the second CTA row compete for 390 px**; Bot difficulty is below the fold. Two CTAs ("REVIEW" and "START MATCH") with no hint what Review does (it opens Fighter then Ready). | [browser] `phone844-04`, `desktop-04` |
| M5 | Medium | **Naming of the mode difference is thin on the Choose How to Play cards.** City Rumble: "Open 3D arenas. Generators, special attacks and rival fighters." Junction Blast: "Grid battles. Cross-shaped explosions. Tactical generator action." Neither says the first has round blasts and elimination power-ups, the second plus blasts and crate pickups, which is exactly what Learn to Play now teaches. Large empty space in each card. | [browser] `desktop-03` |
| M6 | Medium | **Learn to Play sections mix two ideas** (by mode: "Junction Blast 0/1", "City Rumble 0/3"; by topic: "Generators 0/9", "Combat & Specials"), and "Advanced Training" holds the pilot trap lessons next to a Sudden Death test button. Badges (this branch) reduce the harm; the grouping is unchanged. | [browser] `desktop-13` |
| M7 | Medium | **Quick Start's result is unknowable before pressing it**: "RANDOM CITY RUMBLE" does not say it is random in mode and size, 3 minutes, bots. The detail appears only in the pause card. | [browser] `02 home`, `19 pause-menu` |
| M8 | Low | Bot labels differ between flows: setup "Rookie · First match: slow, hesitant, never boxes you in" (default), Quick Start "Standard bots", Ready "ROOKIE (ALL BOTS)". A first-timer chooses Quick Start and meets Standard bots. | [browser] `04`, `06`, `19` |
| M9 | Low | Jargon on Ready: "Level on kills: sudden death between the leaders". | [browser] `06` |
| M10 | Low | The lesson list's primary button read "START TRAINING" under the "Learn to Play" heading (screenshots show it; fixed on this branch to "Start learning"). | [browser] `13` |
| M11 | Low | **Docs drift:** `docs/SIX_SCREEN_UI.md` still describes Choose How to Play with three cards including Quick Start; the build has two (QS1 moved Quick Start to Home). | [code] vs [browser] `03` |
| M12 | Info (good) | Home: four buttons, each >= 44 px, no overlap, clear hierarchy; Fighter and Ready read cleanly at 844x390; Fighter text names Punch / Daze Punch / Shove consistently with the tutorial; no page-level horizontal scroll on any captured screen. | [browser] |

### Specific confusing text (collected)

"RANDOM CITY RUMBLE" (Home); "REVIEW" next to START MATCH (Setup); "Level on kills: sudden death between the leaders" (Ready); "Standard bots" (Pause) vs "Rookie" (Setup); "Public vehicles · Button B with a voucher · Any vehicle · Not tied to a fighter" (Fighter); "Playtest extreme" / "Junction+" (Pause > Combat Test Lab); "START TRAINING" under "Learn to Play" (fixed); "Classic Blast" (the founder brief and internal ids) vs "Junction Blast" (every player-visible string since QS1).

### Missing vs hard-to-find

- **Missing:** a one-line difference between City Rumble and Junction Blast on the choice cards; the stated length and size of Quick Start before pressing; any Career / profile / loadout surface in the public game (none exists in production); a campaign lesson and Rumble results / Sudden Death lessons.
- **Hard to find (exists):** the Combat Test Lab (visible, but unlabelled as a tester tool, section M2); the Sudden Death test (inside Learn to Play > Advanced Training); Music Data Saver (Settings > Audio only, by decision QS1).

## B3. Comparison with the six-screen design goals (`docs/SIX_SCREEN_UI.md`)

| Goal screen | Status on production | Gap |
| --- | --- | --- |
| 1 Main Menu | Met: gold primary, dark secondary, orange Learn, icons bottom left, three heroes | Concept key art not supplied (documented there) |
| 2 Choose How to Play | Met, now two cards (QS1) | Doc still says three (M11); card text thin (M5) |
| 3 Match Setup | Met on desktop | Phone landscape crowded (M4) |
| 4 Story Campaign | Met on desktop | Phone landscape map and mission list (M1) |
| 5 Learn to Play | Met; badges and Beginner path added here | Section grouping (M6) |
| 6 Pause / Exit | Met | Test Lab block in the pause (M2); Exit confirmation not captured |

## B4. Recommendations, grounded in the existing UI (not a redesign; each needs a founder yes)

1. **Campaign phone landscape (M1):** on screens shorter than 420 px, collapse the current-mission strip to one line and keep the map visible when a district is selected (select = highlight + a compact list, not a scroll away). Pure CSS / layout inside `CampaignMap`.
2. **Hide the Combat Test Lab from the public pause menu (M2)** behind `?testlab=1` or a Settings > Accessibility tester toggle, matching how Sudden Death Test is labelled "Testing tools · not lessons". The lab stays for founders.
3. **Results (M3):** on short screens pin the action row (Rematch / Change setup / Main menu) like the lesson panel footer now is.
4. **Setup (M4):** rename REVIEW to "Choose fighter" (or merge it into START MATCH's secondary), and on short screens collapse the arena grid to a horizontal strip so Bot difficulty is visible.
5. **Choice cards (M5):** add one line each: "Round blasts: diagonals burn. Power-ups come from eliminations." and "Plus-shaped blasts. Crates hide pickups."
6. **Quick Start sub-label (M7):** "RANDOM CITY RUMBLE · 3 MIN" (the text is already generated from real values, FU2-3).
7. **Learn to Play grouping (M6):** two top sections, "First match" (the three lessons) and "More", with the mode badge doing the rest. Optional; the badges already remove most of the harm.
8. **Fix the doc drift (M11).**

## B5. Suggested final navigation architecture (a proposal for review, not built)

```
Home
 ├ QUICK START (3 min, random)         ── one tap to a match
 ├ PLAY ─ City Rumble | Junction Blast ─ Setup ─ (Fighter / Loadout) ─ Ready ─ Match
 ├ BREAK THE RING (Campaign)           ─ Map ─ District ─ Mission brief ─ Mission
 ├ LEARN TO PLAY                       ─ First match (3) | More
 ├ (future) CAREER / PROFILE           ─ level, cosmetics, loadouts   [only when server persistence exists]
 └ Settings · Sound
Pause: Resume · Restart · Controls · Settings · Exit        (testers' tools behind a flag)
```

The only structural additions are a future Career/Profile entry and a first-class home for loadouts; both exist today only in experimental branches (B7). Nothing else moves.

## B6. Production versus experimental: exact differences

| | Production (`10d0b263`, deployed `d164e456`) | Stage A `25cc61c` (Fighter Builder) | Stage B `b7526d2` (Career XP) | Hosted beta `3d9d0b8` |
| --- | --- | --- | --- | --- |
| Fighter screen | "Choose fighter": 3 fighters, melee name / cooldown / effect | "Fighter & Loadout": 4 named slots | production screen (no loadouts) | production screen |
| Loadout slots | none | 4 slots: name + fighter; stored in this browser's `localStorage` (`wahala.loadouts.v1`) | none | none |
| Generator choice | none | Standard always; Quick-Fuse (1.8 s) and Wide-Area (4 s) **only with `?arsenal` or Test Lab**; local Junction Blast and City Rumble only | none | none |
| Secondary / tactical choice | fighter's own melee | **not a choice**: fixed to the fighter's melee, shown as a fact | none | none |
| Cosmetics | none | **not a choice**: constant "Standard look"; text says others are not available | banner **inventory, preview, equip** (2 banners: Danfo Stripe at Level 3, Eko Night Lights at Level 5) | none |
| Career XP / level | none | none | yes: XP, level, unlocks; **server database only** (browser keeps guest tokens) | none (`QUICK_MATCH_XP = 0`) |
| Needs | nothing | nothing for the screen | build flags + `?online` + server `PLATFORM_CAREER_ENABLED=1` | build flags + a hosted server |
| Public | yes | no | no | no |

## B7. Fighter Builder and Career XP: exact status

**Fighter Builder (Stage A).** Four saved loadouts per browser. A loadout is today a name and a fighter. Generator choice exists only behind `?arsenal` / Test Lab; with the flag off a stored Quick-Fuse or Wide-Area is played as Standard. Secondary and look are fixed placeholders. Saving, switching (autosave of the previous slot, last slot restored after reload), copy-to-next-slot and reset work, with two usability faults (Copy overwrites with no confirmation; Reset cannot be undone). **Persistence is browser `localStorage` only: no server, no account, not read by any online code** (`arsenal-online-isolation.test.ts`; `startRemote` never reads it). The Ready screen never shows which loadout or generator will be used. **Career XP does not feed it: there is no lock system, no level or unlock is read.** See `FINDINGS.md` section 2 for the capability table, the generator values observed in a real match (1.8 s / 3 s / 4 s fuse) and nine ranked usability problems (text hidden on phones, clipped note panel, no confirmation, tap targets of 34 to 36 px).

**Career XP (Stage B).** Real and working against a local copy of Stage B's platform: Career tab (level, XP bar, next unlock, banner list with equip), a player card with the equipped banner, a results career panel. XP is paid by the server from a signed match report (participation 50, public win +50, private match half of participation and no win bonus, practice and bot-only matches nothing). **XP, level, unlocks and the equipped banner live only in the server database**; they survived a page reload in the test. All of it is off by default and invisible to the public game. **Stage B does not contain Stage A**, so the two cannot be seen together, and no merge was attempted. One factual conflict in the repo: `docs/CAREER_STAGE_B.md` step D says a private winner gets +50, but the code and its unit test pay 25. Not played to confirm; flagged for the founder. Details and nine ranked problems (career buried behind PLAY ONLINE, empty-state text hidden on phones, 2 to 3 screens of scrolling, rules text omitting thresholds): `FINDINGS.md` section 3.

**Hosted beta guest entry.** Client UI only; no server was started, so a real Quick Match was never observed. States beyond "no server reachable" use mocked platform answers and are file-named `mocked`. On phone landscape every status sentence is hidden by `.ro-sub{display:none}` (max-height 520 px), so a busy or paused Quick Match is a disabled button with no reason and a dead connection is a bare Retry bar. `FINDINGS.md` section 4.

## B8. What was not verified

Real phones; real server behaviour for the hosted beta; the Career OFF notice; private-match XP played for real; colour contrast ratios; the exit-match confirmation and campaign in-mission screens on this build; a campaign lesson (does not exist); Stage A and Stage B on one build (impossible without a merge). Section B2 screenshots are of Chromium with software rendering, which draws 3D scenes more slowly and slightly differently from a phone GPU.

---

# 9. Reviewer briefs

## 9.1 ChatGPT: navigation, information architecture, onboarding, cognitive load, motivation, competitive UX

See `docs/UX_REVIEW_BRIEF_CHATGPT.md`.

## 9.2 Gemini: visual hierarchy, mobile-landscape readability, menu presentation, character art consistency, loadout appearance

See `docs/UX_REVIEW_BRIEF_GEMINI.md`.

# 10. Founder decisions

1. **Approve or change** the recommendations B4.1 to B4.8 (none is started; no second redesign without your approval).
2. **Tutorial scope:** do you want a campaign lesson and lessons for City Rumble scoring / results / Sudden Death / collapse warning / pickups, or is in-mission guidance enough?
3. **Combat Test Lab in the public pause menu (M2):** hide behind a flag, or keep?
4. **Stage A and Stage B:** which merges first? They are independent; Fighter Builder's loadouts need server-side persistence that does not exist before they mean more than "four fighter bookmarks".
5. **Private-match XP:** +25 flat (code and test) or +50 winner / +25 loser (the Stage B test card)?
6. Whether the "Pilot" trap lessons should stay in public Learn to Play at all.
