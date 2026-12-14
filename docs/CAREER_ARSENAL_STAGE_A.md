# Career & Arsenal, Stage A: Fighter & Loadout builder and the local Generator test lab

_Branch `claude/wahala-career-arsenal-v1`, from production `10d0b263` (the Pages publish branch). **Not merged, not deployed, no pull request.** It does not touch the multiplayer beta lineage (`claude/wahala-mac-first-test-v1`) or production._

Stage A is the first **functional** milestone only: a saved-loadout screen, a local-only generator comparison, the measurements to judge it, a read-only hazard audit and a design for the progression that comes later. Related files:

| File | What it holds |
| --- | --- |
| `docs/CAREER_ARSENAL_BALANCE.md` | method, measurements and honest limits of the generator comparison |
| `docs/CAREER_ARSENAL_HAZARDS.md` | read-only audit of arena hazards and the smallest high-value upgrade |
| `docs/CAREER_ARSENAL_PROGRESSION.md` | design only: Career XP, mastery, equipment, server-verified rewards, cosmetics |

## 1. Audit of what existed (production `10d0b263`) and what is reused

| Area (the brief) | Finding | Reuse / new |
| --- | --- | --- |
| Fighters and modes | Three archetypes (Street Baller, Campus Queen, Lekki Boy; `CHARACTER_IDS`), chosen in `GameSettings.character` (`wahala.settings.v1`). Modes: Junction Blast (Classic), City Rumble (FFA/Team), campaign, raids | **Reused unchanged.** No fighter is invented; animations are untouched |
| Generator configuration and effects | `config.generator`: fuse 180 ticks (3 s), base range 2 / max 8, capacity 1 (Classic) or 2 (Rumble), max 6 / 3, flame 36 ticks. Every `Generator` already stores its own `range` and `timer` at placement (`tryPlaceGenerator`) | Reused. **New:** a per-seat delta (`Player.arsenal`) and a per-generator `fuseTotal` so the render and audio know a non-standard total |
| Pickups and melee | Pickups raise capacity / range / speed; each fighter has one melee fact shown from the sim registry | Reused. Melee is shown as a fixed fact in the builder (not editable) |
| Campaign upgrades | "Generator Parts" apply to the human seat of field and boss missions through `Player.loadoutBonus` (`src/sim/systems/loadout.ts`) | Untouched. Loadouts do not enter a mission (`arsenalAllowed`) |
| Rumble streak rewards | QUICK HANDS (3), VEHICLE GENERATOR (5), GLOBAL KNOCKDOWN (7) | Untouched. QUICK HANDS does **not** lift the Wide-Area limit (tested) |
| Progression and cosmetics | `src/progression` (placeholder tables, never affects play) and `src/cosmetics` (data only, not rendered; its own `Loadout` type) | Reused as the vocabulary. The new type is named `FighterLoadout` to avoid the collision |
| Accounts and multiplayer validation | Beta only: clients send input / ready / host settings, never a loadout, generator, range or capacity; the server builds the match from its own settings and seed; no XP / rank / reward column exists | **Nothing online reads a loadout**; see section 6 |
| UI and match setup | Six-screen flow (Home, Choose How to Play, Fighter, setup, …), Quick Match, saved match settings | The Fighter screen is extended in place; Quick Match and saved settings are untouched |
| Arena hazards | Pothole (0.6 s daze) and oil (2 forced tiles) floor traps only | Read-only audit, `docs/CAREER_ARSENAL_HAZARDS.md`; no rule changed |

## 2. What is genuinely implemented

**Fighter & Loadout screen** (`src/ui/menu/FighterScreen.tsx`, `LoadoutPanel.tsx`; `src/app/loadouts.ts`, `loadoutActions.ts`)
- Exactly **four** saved slots, each with: display name, fighter, generator configuration, secondary ability (fixed: the fighter's melee), look (fixed: standard).
- Select a slot, rename (16 characters, control characters and `<>` stripped), change fighter / generator, **Save**, **Duplicate** (copies into the next slot), **Reset** (back to the slot's default) and **Revert**. Switching slot or leaving the screen autosaves the draft. The last-used slot is restored on the next visit.
- Mobile landscape first: the page does not scroll at 844x390, 667x375 or 915x412 in the normal build (tested, `e2e/menu.spec.ts`, `e2e/loadout.spec.ts`).
- Honest about gaps: "Other looks are not available yet"; no equipment is shown that does not exist.
- The chosen fighter still goes through `settings.character`, which stays authoritative; the active slot mirrors it. A returning user's active slot overrides the stored fighter on start-up.
- Quick Match, saved match settings and the two action buttons are unchanged. No new gameplay button.

**Experimental generator arsenal, local only** (`src/sim/data/arsenal.ts`, `src/sim/systems/arsenal.ts`)

| Generator | Fuse | Range | Limitation | Plain-language trade |
| --- | --- | --- | --- | --- |
| Standard | 3.0 s | base | none | the baseline every fighter and every online match uses |
| Quick-Fuse | 1.8 s (x0.6) | 1 tile less | none | rivals have less time to escape, kick or disarm it, and chains start sooner; you must be close, it is easy to dodge sideways, and you have less time to get clear |
| Wide-Area | 4.0 s (x4/3) | 1 tile more | 2 down at a time | covers corridors and crossings; a slow fuse gives rivals time to run, kick or disarm it, and only two can be down even with spare sockets |

The text shown to the player is generated from these numbers (`src/ui/menu/arsenalText.ts`), so the screen can never disagree with the rules.

How they are applied: when a generator is laid the seat's spec scales its fuse, shifts its range (clamped 1..max) and may cap how many are down. Nothing else changes: collision, blast shape, Kill Switch, flame chaining, kicking, remote detonation, sudden death and the warning lane are the existing code paths. The warning lane is drawn for the last 100 ticks of any fuse, so it is **no shorter** for Quick-Fuse (tested: the predicted lane equals the burning area for all three kinds).

The AI reads the seat's own fuse and range when it judges danger (`src/ai/analysis.ts`), so bots do not walk into a Quick-Fuse blast as if it were standard.

**Where to switch and compare** (section 4) and **where it is blocked**:
- Hidden unless the link has `?arsenal` or the Test Lab is open (`src/app/arsenalFlag.ts`). Without it only Standard is offered and a stored experimental choice is **played as Standard**.
- Applied only by the app, between ticks, in a local Classic or Rumble match (`arsenalAllowed`: no mission, no raid). A mission, raid, tutorial or any online match is byte-identical to production (tested).
- `startRemote` (online) never reads the loadout book.

**Test Lab / pause lab** (`src/ui/ArsenalLab.tsx`)
- Pause menu: three buttons (Standard / Quick-Fuse / Wide-Area) with the exact trade in plain language, plus "Bots use it too".
- A HUD chip names the generator in Rumble (not yet in the Classic HUD).
- Test Lab: no entry was added (the founder's review list is pinned by tests). Inside `?testlab=1` the arsenal is on, so the pause menu of any match started from the existing Junction Blast or City Rumble entries has the Generator section.

**Measurements** (`scripts/arsenal-balance.ts`, `tests/arsenal*.test.ts`): see `docs/CAREER_ARSENAL_BALANCE.md`. They show the variants are playable and not clearly dominant against these bots. **They do not prove competitive balance** and that claim is not made.

## 3. Decisions (CA1-CA8; also in `docs/DECISIONS.md`)

| ID | Decision |
| --- | --- |
| CA1 | Loadouts live in their own key `wahala.loadouts.v1`, not in settings or the campaign save; a damaged file is repaired slot by slot, never thrown away whole |
| CA2 | `settings.character` stays the single authoritative fighter; the active slot mirrors it, so Quick Match, saved settings and the campaign see no change |
| CA3 | The experimental generators are gated by `?arsenal` or the Test Lab; a stored choice is ignored (played Standard) when the gate is closed |
| CA4 | The sim receives a generator only through `setSeatArsenal`, guarded by `arsenalAllowed` (local, no mission, no raid); a seat without it is byte-identical to production |
| CA5 | The three generators are deltas on existing rules (fuse scale, range delta, an active cap); nothing in collision, blast shape, warnings, sudden death or controls is varied |
| CA6 | The variants are measured with the existing sim and bots, never described as balanced; Wide-Area was retuned once (maxActive 1 -> 2, fuse x1.5 -> x4/3) after a first run showed it clearly weaker |
| CA7 | Online (`startRemote`, server) never reads a loadout; beta/test matches must not award progression, which needs a signed `source` on the match record before any XP exists (`CAREER_ARSENAL_PROGRESSION.md`) |
| CA8 | No hazard rule, payment, premium currency, Battle Pass or server XP is implemented in Stage A |

## 4. How the founder uses it

**Switch between the four saved loadouts:** Home, Play, then the Fighter & Loadout screen. Tap slot 1-4 at the top (the last-used slot is selected). Tap the name to rename it, pick a fighter, tap **Save**. Tapping another slot saves the draft first. **Confirm loadout** continues to match setup; the confirmed slot is remembered after a reload.

**Compare the three generators locally:**
1. Open the game with `?arsenal` added to the link (or open the Test Lab).
2. On Fighter & Loadout choose a slot and a generator (the trade is listed under the buttons).
3. Start a Junction Blast or City Rumble match (or open `?testlab=1` and start the existing Junction Blast / City Rumble entries).
4. Pause: the Generator section switches Standard / Quick-Fuse / Wide-Area for the rest of the match, and "Bots use it too" gives the bots the same one.

## 5. Limits and honest caveats

- Loadouts are **local only** (`localStorage`). They are a draft, not an inventory: a player can edit the file by hand. Real online career inventory requires **server-authoritative persistence** (the server owns the record of what a player has and what a match may use, and the match server receives the entitlement from the platform, never from the client). See `CAREER_ARSENAL_PROGRESSION.md`.
- Only the generator and the fighter are editable. The secondary ability and look are fixed and shown as such.
- The Classic HUD has no generator chip yet; the pause menu is the switch.
- Bots estimate another seat's fuse from the seat's own configuration; they are approximate.
- Per-arena balance numbers are noisy at the match counts used.

## 6. Online, beta and the multiplayer validation session

Nothing in Stage A is reachable from online play. The online entry (`startRemote`) never reads `wahala.loadouts.v1`; clients send no loadout; the server builds the match itself. A trial merge with `claude/wahala-mac-first-test-v1` is recorded in the final report. This branch does not alter that branch.

## 7. Quality gates

Typecheck, lint, format, unit tests, build, static checks and the loadout / menu browser tests; the results are in the final report and the commit message of the branch tip. Stage A stops here: no online economy, no avatar editor, no mass character assets.

## 8. Review preparation (after the first delivery)

- **Phone preview:** `npm run preview:phone` serves this checkout's offline build to phones on the same Wi-Fi; exact steps, limits and the (not set up) hosted alternative are in `docs/CAREER_ARSENAL_PREVIEW.md`. It never touches the public site, `gh-pages` or the beta checkout.
- **Generator numbers are unchanged for the playtest:** Standard 3.0 s; Quick-Fuse 1.8 s, range -1; Wide-Area 4.0 s, range +1, two down at once. Wide-Area's lower simulated win share is recorded, not retuned, until people have played it (`docs/CAREER_ARSENAL_BALANCE.md`).
- **Fixed in this pass:** the two Test Lab review entries are removed again (the founder's review list of five is pinned by `tests/testlab` and `e2e/testlab.spec.ts`, which CI caught); the HUD chip could keep showing a local configuration inside an online match (now hidden, and `startRemote` resets the lab state).
- **Added checks:** `tests/arsenal-online-isolation.test.ts` (no online / server source mentions the arsenal or the loadout book; `Player.arsenal` has one writer; `startRemote` neither applies nor keeps a configuration; the chip is hidden online), an e2e for four slots with distinct names, fighters and generators surviving a reload plus copy and reset, and nine phone landscape sizes (667x375 to 932x430) with and without `?arsenal`.
- **Hazard follow-up (read only):** oil-slide animation plan and the forced-slide-into-blast investigation are sections 9 and 10 of `docs/CAREER_ARSENAL_HAZARDS.md`; the measurement is `scripts/oil-slide-audit.ts`. No hazard rule changed.

