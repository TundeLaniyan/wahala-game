# UI refinement v1 (decisions UR1-UR12)

Branch `claude/wahala-ui-refinement-v1`, from `claude/wahala-tutorial-ux-audit-v1` @ `577ea866`. A **targeted** refinement after
three independent reviews of the menu audit (docs/WAHALA_COMPLETE_MENU_UX_AUDIT.md). It keeps the visual identity, the
artwork, the game modes and the menu architecture: no screen was rebuilt and none was added. No simulation, combat balance,
campaign rule, multiplayer or art change. Not merged, not deployed.

Review evidence is committed on this branch (not on any session branch): `docs/screenshots/ui-refinement/before`, `.../after` and the
side-by-side sheets in `docs/screenshots/ui-refinement/comparison` (phone667 and phone844, before next to after). To try the
branch on a real phone with your Mac as the server, see `docs/PHONE_TEST.md` (`npm run phone`).

Every number below was measured in a real Chromium on the built app (`dist/`), not read from CSS. Screenshots: `docs/screenshots/ui-refinement/before`
(the previous build) and `.../after` (this build), 21 menu steps each at 844x390, 740x360, 667x375 and desktop 1280x720.

## 1. What changed, by screen

| Screen | Before (phone landscape) | After |
| --- | --- | --- |
| **Results** (UR1) | Rematch, Change Setup and Main Menu 1 to 2 screens down; the page scrolled. | All three on one 44 px row, in view at 844x390 (bottom 375), 740x360 (345) and 667x375 (360); the page does not scroll. Rematch is about twice as wide. Only the standings table scrolls, inside the card, with a pinned header. Score, rank, eliminations and standings unchanged. |
| **Campaign map** (UR2) | A tall column: the map, then the district, then the missions; the primary action and the mission Start were off screen. | Map on the left (fully visible, 184 to 214 px tall), a one-line "now" strip (district, next mission, objective), the district card and mission list on the right (scrolls inside its own column), the footer action ("Start Oshodi" / "Continue story") always in view. A mission's Start is on the first row. The selected district is kept when a mission is opened and when you come back from the briefing. Save data, mission selection and the briefing are untouched. |
| **Learn to Play panel** (UR3) | Verified on the final build: at 667x375 and 740x360 the practice instruction was cut off mid-sentence in the panel's scroll area. | Fits at 844x390, 740x360 and 667x375 for all 24 lessons (task 1 of every lesson measured). Pinned header and footer, 44 px buttons, the radial-blast lesson and the Play a Match off-ramp unchanged. No lesson wording changed. |
| **Match Setup** (UR5) | Mode, fighters, bot difficulty and the start button needed scrolling; arena cards had 2 to 3 line light descriptions. | Mode, fighters and the bot-difficulty slider (with its plain-language line) are in the first screenful at 844x390 and 667x375. "Same for all / Mixed roster" is a labelled "Advanced" row under the slider. Arena cards say "Late afternoon", not "Late afternoon, deep bridge shadow". "Review" is "Review match". Start match stays pinned. |
| **Ready** (UR6) | EDIT looked like five equal buttons beside the primary one; at 667x375 the last row was cut off; EDIT was 36 px tall. | EDIT is a quiet underlined link on a 44 px target; five rows, the rules and the fighter fit at 667x375; the fighter's name and ability sit on a darker scrim; START MATCH is the one lit control. |
| **Pause** (UR7) | Combat Test Lab (a development tool) was in every City Rumble Pause menu. | Hidden unless the page is opened with `?combatlab` (or `?testlab=1`). Functionality kept. |
| **Home** (UR8) | PLAY and LEARN TO PLAY competed with QUICK START (teal ring, bright orange). | QUICK START is the one lit button and says "Instant 3-minute City Rumble · offline". CHOOSE MODE (was PLAY) and LEARN TO PLAY are plain; LEARN is the smallest. BREAK THE RING and LEARN TO PLAY are still one tap away. |
| **Choose Mode** (UR10) | Two text cards; the difference in explosions was in a sentence. | Each card draws its blast shape (City Rumble: round; Junction Blast: a plus) with a label, a hover / focus lift, and the card for the current setting says "Selected". |
| **Campaign map, two Start buttons** (UR13) | The mission row said "Start" and the pinned footer said "Start Oshodi" / "Continue story". | They are the same action for the suggested mission (both open that mission's briefing; the match starts from the briefing's START MISSION). The row now says "Briefing"; the footer stays the single primary action. For any other row the two differ (the row opens that mission, the footer jumps to the story's next one), and the footer also opens the interim story, the finale and the ending. Mission behaviour is unchanged. |
| **First-visit card** (UR11) | See-through: the Home buttons read through its text. | Opaque panel. |

All layout changes are in `max-height` queries (UR4), so desktop and portrait layouts are what they were.

## 2. Measured results

| Check | 844x390 | 740x360 | 667x375 |
| --- | --- | --- | --- |
| Results: Rematch / Change Setup / Main Menu bottoms; button height; page scroll | 375 / 375 / 375; 44; 0 | 345 / 345 / 345; 44; 0 | 360 / 360 / 360; 44; 0 |
| Campaign: map height; "Start Oshodi" bottom; body scroll | 214; 384; 0 | 184; 354; 0 | 199; 369; 0 |
| Lesson panel: lessons whose task 1 instruction was clipped (of 24) | 0 | 0 | 0 |
| Match Setup: bot-difficulty slider in the first screenful | yes | yes | yes |

Desktop (1280x720): Results actions in view (bottom 592); the campaign column scrolls exactly as before (UR4, see section 5).

## 3. Quick Start is temporarily Free-for-All only (UR9)

Quick Start used to draw, at random, a Free-for-All or a Team Deathmatch City Rumble (50 / 50), 24 or 32 fighters, Standard bots,
3 minutes, a random Rumble stage. Until Squad Skirmish (the team mode) is approved it always draws **Free-for-All**. The
stage and the roster of any seed do not move (the Team draw is still taken, then overridden), the 3 minutes, difficulty and
24 / 32 roster are unchanged, and Team Deathmatch is still one tap away in Choose Mode > City Rumble. To restore it: set
`QUICK_TEAM_ENABLED = true` in `src/app/quickMatch.ts` (the snapshot and the Free-for-All tests then change back). The
`?debug&quickplan=<stage>:team:<n>` override keeps working. Tests: `tests/app/quickMatch.test.ts` (50), the `Quick Start`
test in `e2e/six-screen-ui.spec.ts`.

## 4. Choose Mode: the arena picker was compared, not replaced (UR5)

The City Rumble picker is a sideways rail of seven stage cards plus a detail card. A carousel would show one stage at a
time (the founder's "Select Arena" feedback was that the choice must be in front of the player), cost a tap per stage and hide
the "Special rule" flag. The rail, with shorter descriptions and the full detail kept for the selected stage, was kept.

## 5. Remaining usability problems (not fixed, on purpose)

- **Desktop campaign** (1280x720): the map and the district card are two columns but the screen scrolls (the card is 1000 px
  tall). The primary action is in view. Changing this is a desktop redesign, outside this brief.
- **Desktop Results with "All N fighters" open** grows the card and the page scrolls (the actions are below the fold until
  you scroll). Phones are fixed (the table scrolls inside the card).
- **Lesson panel at 667x375** keeps the "Tips & controls" row and the task list partly below the fold of its scroll area: the instruction is always fully visible, the rest scrolls.
- Garbled lettering on shop signs inside the 3D art and the arena preview pictures was **not touched**: it is in the models and the generated pictures, and the brief allows a fix only where it is safe. No safe CSS-level fix exists.
- Team Deathmatch is not offered by Quick Start (UR9).

## 6. Visual consistency (UR11)

Only faults visible in the 667x375 screenshots were fixed: the see-through first-visit card; Ready's cut-off last row and
clipped fighter line; the demo's "Skip demo" label cut at the left edge; EDIT and Learn buttons below 44 px. Subtitle contrast
on Choose Mode and Ready is raised by the scrim and the lighter ability text.

## 7. Eventual Fighter Builder and Career UX requirements (documented, **not built**)

Today **no menu offers a loadout**, and none should until the pieces below exist. State of the experimental branches (not merged):
Stage A `claude/wahala-career-arsenal-v1` has four loadout slots kept in browser `localStorage` (no account), the generators
need `?arsenal`, and the secondary and look choices are placeholders. Stage B `claude/wahala-career-stage-b-v1` has Career XP in the
server database with two banners and is not combined with Stage A. Neither is a completed multiplayer loadout experience.

When they are joined, the screens must meet these requirements:

1. **Four account-backed loadouts.** Slots 1 to 4 per account, stored on the server, restored on any device; the active loadout is one tap from Ready and shown on Ready.
2. **Clear states, one vocabulary.** Every item is exactly one of: *Active* (in the loadout in use), *Equipped* (in a slot, not the active one), *Owned* (unlocked, not placed), *Locked* (not yet earned). Each state has a text label, an icon and a colour, never a colour alone.
3. **Approved tactical options only.** The picker lists only options the founder has approved for the mode being played; an option that would change combat balance does not appear until approved. Junction Blast and City Rumble show their own approved lists.
4. **Visible unlock requirements.** A locked item says what unlocks it ("Reach Career level 6") and shows progress toward it; there is no unexplained padlock.
5. **Server-validated ownership.** The client never decides what is owned: the server checks ownership and slot contents when a match is created, and rejects an invalid loadout with a plain message (the menu then shows the last valid one).
6. **Cosmetic preview and equip flow.** Preview the cosmetic on the fighter without equipping; "Equip" is a separate button; a cosmetic never changes how the fighter plays and is labelled so.
7. **Phone touch sizes.** Targets of at least 44 px, the active loadout and Start Match visible without scrolling at 667x375, a loadout list that scrolls inside its panel, and no text smaller than the Ready screen's.
8. **Honest labelling.** Offline, guest and Quick Start matches say "Loadouts apply to online matches" (or whatever is true then); a placeholder slot is never shown as a feature.

**Dependencies before any of this can ship:** an approved Squad Skirmish and Career design; merging Stage A and Stage B on a
common data model; server persistence for loadouts and ownership with validation; an account system for the public build
(the public game is offline and account-free today); an approved list of tactical options and their balance; and the
cosmetic art. None of these is part of this branch.

## 8. Validation

See the delivery report for the exact results of the unit, browser, typecheck, lint, build and CI runs. New or extended tests:
`tests/app/quickMatch.test.ts`, `tests/ui/menuScreens.test.ts` (short arena lines, blast shapes, selected card),
`tests/testlab/params.test.ts` (`?combatlab`), `e2e/six-screen-ui.spec.ts` (Home labels, Choose Mode, Quick Start FFA, Results
and Campaign at three phone sizes), `e2e/combat-lab.spec.ts` (hidden by default, shown with the flag).
