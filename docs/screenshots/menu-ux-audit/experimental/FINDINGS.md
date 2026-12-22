# Experimental branches: Fighter Builder, Career XP and hosted-beta guest entry (evidence audit)

Read-only audit, 21 December 2026. Nothing here is in the deployed public game. Every screenshot and claim is labelled with its branch and short commit. Screenshots from different branches were never combined. Files live next to this document in `stage-a/`, `stage-b/`, `hosted-beta/` and are named `<branchkey>-<shortsha>-<viewport>-<NN>-<screen>.png`. Viewports: `desktop` 1280x720, `phone844` 844x390 and `phone740` 740x360 (both touch + mobile emulation), device scale factor 1, Chromium with software WebGL (SwiftShader), `?debug&q=low&seed=7&noattract`.

Evidence tags: **[code]** file:line on that branch; **[browser]** observed in the real browser during this audit; **[measured]** from `getBoundingClientRect` / `getComputedStyle`; **[inferred]** reasoning, not observed.

## 0. Method limits that matter

- Stage A: fully real (production-style static build, no server needed).
- Stage B: real client build + **a real local dev instance of the Stage B player platform** (in-memory Postgres engine, `PLATFORM_MOCK_IDP=1`, `PLATFORM_CAREER_ENABLED=1`, 127.0.0.1:4601, started by me for this audit and stopped afterwards). XP was paid only through the platform's own signed match-report path (HMAC secret generated for the run), the same stand-in the repo's own `scripts/career-shots.mjs` uses because no match server was run. The lobby and results-panel shots use the repo's scripted `?fakeonline` room; for the results shots the fake room's "match did not start" overlay was removed from the DOM (as the repo's own script does).
- Hosted beta: **no server of any kind was started or contacted for this branch.** The client was built with a placeholder address (`beta.invalid`). Shots 01 and 02 are the real client with every request refused. All other hosted states (invite gate, signed-in entry, Quick Match open / busy / paused, tap result) are **real client code rendering mocked platform answers** (Playwright `route`): the JSON for sign-in and profile was proxied from the Stage B dev platform above (a different branch, used only for response shapes); `invite_required`, `/v1/quick-match` and `/v1/quick-match/ticket` were synthetic. Those shots are file-named `...mocked...`. No real Quick Match, lobby, ticket or match was observed.

## 1. Branch relationships

| Branch (short sha) | Ahead of production `10d0b263` | Contains production | Contains another of A/B/H/T? |
| --- | --- | --- | --- |
| A `claude/wahala-career-arsenal-v1` (`25cc61c`) | 3 commits | yes (merge-base `10d0b263`) | no |
| B `claude/wahala-career-stage-b-v1` (`b7526d2`) | 102 = shared stack of 100 + 2 | yes | no |
| H `claude/wahala-hosted-beta-foundation-v1` (`3d9d0b8`) | 103 = shared stack of 100 + 3 | yes | no |
| T `claude/wahala-team-combat-experiment-v1` (`11454a6`) | 106 = shared stack of 100 + 6 | yes | no |

`git merge-base --is-ancestor` for all 12 ordered pairs among A, B, H, T: **no branch is an ancestor of another** (exit 1 each). Merge-bases: A with B / H = `10d0b263` (production); B, H and T with each other = `364f1a46` (the "Mac first test" multiplayer-beta stack: 100 commits incl. the player platform, beta tunnel, Control Centre). So the brief's "each branches independently from production" is exactly true only for **A**. B, H and T each sit on the same 100-commit multiplayer-beta stack plus their own 2-6 commits. Consequences, from file lists: B has no `src/app/loadouts.ts`, `LoadoutPanel.tsx` or arsenal files (grep of `src/` for loadouts/arsenal is empty), so **B does not contain A's Fighter & Loadout screen**; B's `FighterScreen.tsx` is the production one. H contains neither Career nor loadouts (also stated in `docs/ops/HOSTED_GUEST_ACCESS.md`); B has no `player-platform/src/quickmatch`. T (read only, not built): touches `src/ui/RumbleHud.*`, `Minimap.tsx`, `src/ui/testlab/ExperimentSetup.tsx`, `TestLab.tsx`, `TestLabPause.tsx`, `src/sim/*`, `src/testlab/*` and 28 lines of `rumble.css`; **it touches no `src/ui/menu/*` file and nothing about loadouts or career** (`git diff 364f1a46 T --name-only | grep -iE "menu|loadout|career|arsenal"` is empty). Its UI surface is in-match HUD and the founder Test Lab only.

---

## 2. STAGE A: Fighter & Loadout (branch A, `25cc61c`)

### 2.1 How to reach it
- Flags: none needed for the screen. Experimental generator choices appear only with `?arsenal` on the URL **or** `?testlab=1` [code `src/app/arsenalFlag.ts:10-19`]. A normal player never sees them. (`?debug&q=low&seed=7&noattract&nobots` in my URLs are test helpers, not player flags.)
- Click path (test ids) [browser, 03 to 04 in the screenshots]: Home `home-play` -> Choose How to Play `home-classic` (Junction Blast) or `home-rumble` -> Match Setup, `menu-continue` -> **Fighter & Loadout** (`menu-fighter`). Four taps from Home. Alternatives: `setup-fighter` on the setup screen [code `SetupScreen.tsx:301`], or `edit-fighter` on Ready. **Quick Start (`home-quick`) bypasses the screen** but uses the active slot's fighter (and generator when `?arsenal`): observed Campus Queen + Quick-Fuse chip in a Quick Start Rumble (`...-13-quick-start-rumble-hud-arsenal-chip.png`). Not reachable in one obvious step.
- Ready screen (`...-07-ready-confirm.png`) lists Battle style, Arena, Fighter, Opponents, Bot level. It shows **neither the loadout name nor the generator** [browser; `ready-summary` text captured]. The Fighter row's Edit returns to this screen.

### 2.2 Factual capability table

| Feature | Works in real browser? | Evidence | Persistence | Consumed by gameplay? |
| --- | --- | --- | --- | --- |
| Four named slots | yes (Slot 1-4 tabs; names shown, fighter shown, no generator shown on tab) | [code `loadouts.ts:16` `LOADOUT_SLOT_COUNT = 4`]; shots 04-06 | `localStorage` key `wahala.loadouts.v1` (versioned JSON, repaired per slot) [code `loadouts.ts:18`]; also `wahala.settings.v1` for the mirrored fighter. Observed JSON after Save: `{version:1, slots:[{slot:0,name:"Corner Boy",fighter:"lekkiBoy",generator:"standard",secondary:"fighterMelee",look:"default"},...], active:2}` [browser]. **Browser-local only: no server, no account, not read by any online code** [code `arsenal-online-isolation.test.ts`; `startRemote` never reads it, `MatchController.ts:305-343`] | slot choice mirrors into `settings.character`, which is the existing fighter setting |
| Rename | yes, 16 chars, `<>` and control chars stripped | [code `loadouts.ts:19,68-77`]; shot 05 | same key | name is display-only |
| Select / switch slot | yes; leaving a slot autosaves its draft; last-used slot restored after reload (observed `active:2`, Campus Queen restored) | [code `loadoutActions.ts` `chooseSlot`] [browser] | same key | fighter yes (see next) |
| Fighter per slot | yes: Street Baller / Lekki Boy / Campus Queen (`CHARACTER_IDS`); defaults rotate per slot [code `loadouts.ts:51`] | roster `char-*` | same | **yes, plays**: confirmed in a Junction Blast and a Quick Start Rumble (`players[0].characterId`) |
| Generator configuration | Standard always; **Quick-Fuse and Wide-Area only with `?arsenal` / Test Lab** | [code `data/arsenal.ts:27-37`]: Standard fuse x1, Quick-Fuse fuse x0.6 range -1, Wide-Area fuse x4/3 range +1 max 2 down. Without the flag the screen shows "Standard Generator", buttons are absent, and a stored `wideArea` is **played as standard** (observed: 4 players, `arsenal:null` for all) | stored per slot | **yes, in local Classic and City Rumble only**, and only with the flag. Observed on the sim state after laying one generator: Quick-Fuse `timer:106 fuseTotal:108 range:1` (1.8 s), Wide-Area `timer:238 fuseTotal:240 range:3` (4 s), Standard `timer:178 range:2` (3 s), and flag-off with stored Quick-Fuse `timer:178 range:2`. Never in missions, raids, tutorial or online [code `systems/arsenal.ts:13-21`] |
| Secondary / tactical choice | **not a choice**: fixed to the fighter's melee, displayed as a fact (Punch / Daze Punch / Shove) | [code `loadouts.ts:26-28,98` forced to `'fighterMelee'`; nothing reads `loadout.secondary`] | stored but constant | no |
| Cosmetics (look) | **not a choice**: constant `'default'`; panel says "Standard look / Other looks are not available yet." (that sentence is hidden on phones, see U1) | [code `loadouts.ts:30-31`; `LoadoutPanel.tsx:213-217`] | stored but constant | no |
| Save / Copy to slot N / Reset / Undo changes | yes. **Copy overwrites the next slot with no confirmation**, Reset saves immediately and Undo is then disabled | [browser, `...-14-copy-to-slot-overwrites-slot-2-no-confirm.png`]: slot 2 "Keep Me" became "Source copy"; after Reset slot 2 = "Loadout 2" and `loadout-revert` disabled | same key | no |
| Pause-menu Generator test + HUD chip | yes with `?arsenal`: Standard / Quick-Fuse / Wide-Area buttons + "Bots use it too"; Rumble HUD chip "GEN Quick-Fuse - 1.8 s / You only"; Classic HUD has no chip | shots 12, 13 [code `ui/ArsenalLab.tsx`] | in-memory for the match (`arsenalLab`) | yes, same as above |
| Locked / unlocked options | **There is no lock system.** The only gate is the page flag (`arsenalEnabled()`). No XP, level or career unlock is read | [code `loadouts.ts` header comment "no stats, no levels, no unlock state"] | n/a | n/a |
| Career XP / unlock integration | none | [code; `docs/CAREER_ARSENAL_PROGRESSION.md` is design only] | n/a | n/a |
| Account persistence | none | [code] | n/a | n/a |

### 2.3 Experimental / incomplete / unimplemented (from code and `docs/CAREER_ARSENAL_STAGE_A.md` section 5)
- Generators are explicitly "Experimental · local matches only · never in online play" (that label is hidden on phones, U1). Wide-Area simulated win share is lower and was deliberately **not retuned** [docs `CAREER_ARSENAL_STAGE_A.md` section 8].
- Secondary ability and look are placeholders ("fixed facts"); the cosmetic catalogue `src/cosmetics` is data only, not rendered.
- No Classic HUD generator chip; pause menu is the switch. Test Lab has no dedicated entry (founder review list pinned by tests).
- Real career inventory is declared to need **server-authoritative persistence that does not exist**; `localStorage` loadouts "can be hand-edited" [docs section 5].
- So for an ordinary player today the four "loadouts" are four **named fighter bookmarks**; generator choice exists only for testers.

### 2.4 Usability, ranked (A). Measurements are `getBoundingClientRect` on the 844x390 / 740x360 touch viewports unless stated.

| # | Severity | Problem | Measurement / evidence | Screenshot | One-line fix direction |
| --- | --- | --- | --- | --- | --- |
| U1 | High (real) | Explanatory text is removed on phone landscape. Melee description ("A very fast jab: a 0.5 s daze.") and "Other looks are not available yet." are `display:none`; so is the "Experimental - local matches only - never in online play" label. Melee card shows only "PUNCH", Appearance shows only "STANDARD LOOK". | `fighter-skill p` and `loadout-look p` `display:none` at 844 and 740; `loadout-generator-local` `display:none`; desktop shows all three [measured; CSS `flow.css:1205-1212` (max-height 520 landscape), `:1245-1246`, `:1348-1350`] | `stageA-25cc61c-phone844-09-...quickfuse.png` vs `desktop-09` | keep the one-line warning visible |
| U2 | High (real) | The trade-offs of the chosen generator sit in a nested scroll panel that is clipped. Quick-Fuse: `mn-abil-col` scrollHeight 282 vs client 221 at 844 (314 vs 191 at 740); the 4th note ("You also have only 1.8 s to get clear") is cut at 844 and the notes are cut mid-sentence at 740. No scroll affordance seen. Page itself does not scroll (docScroll 0). | [measured] `s09col` log; Wide-Area 254/221 and 300/191 | `phone844-09`, `phone740-09`, `phone740-10` | shorten notes or use a details row |
| U3 | High (real) | The loadout is not confirmed anywhere before the match. Ready screen shows fighter only; no slot name, no generator. A tester who picked Quick-Fuse cannot see on Ready that it will be used. | `ready-summary` text has 5 rows, none is loadout/generator [browser] | `phone844-07-ready-confirm.png` | add loadout row |
| U4 | Medium (real) | Tap targets below 44 px: slot tabs 197x36 (844) / 171x36 (740); name field 36 high; Save 78x36 (54x36 when dirty); Copy 92x36; Reset 47x36; Undo 94x36; generator buttons 110x34 (844) and 92x34 (740); Back 78x40; Ready Edit buttons 54x36. 10-13 of 14-17 visible controls are under 44 px. Desktop: Copy/Reset/Undo 36 high, rest 40. In-match pause button 38x38 (measured; the branch does not change it, inferred). | [measured] resA-phone844.json / phone740.json | `phone844-04`, `phone740-08` | raise min-height to 44 |
| U5 | Medium (real) | Smallest text: 8.8 px ("Playable fighters - 3"), 9.6 px kickers, 9.92 px "Slot N"; 18-22 text nodes under 11 px and 25-33 under 12 px on the Fighter screen at both phone sizes (47-54 text nodes in total). | [measured] | `phone844-04` | raise to >=11 px |
| U6 | Medium (real) | Destructive actions without confirmation: "Copy to slot N" always targets the next slot (not selectable) and overwrites it; "Reset" is saved instantly and cannot be undone (Undo disabled). | [browser] see 2.2 | `phone844-14` | confirm or target picker |
| U7 | Medium (real) | Pause overlay overflows when the generator lab is open: scrollHeight 403 vs 390 (844) and 417 vs 360 (740); at 740 the lab's last line ("Bots use it too") starts at the very bottom (lab bottom 405 > 360). Checkbox input is 20x20. | [measured] `pauseLab`, scrollables | `phone740-12-pause-menu-generator-lab.png` | compact lab |
| U8 | Low | Four taps from Home and the screen hides behind "Play"; Quick Start never shows it. Title "Fighter & Loadout" but the loadout has one real option (fighter) for normal players. | [browser] | `phone844-01..04` | n/a (IA question) |
| U9 | Cosmetic | Slot tabs show name + fighter but not generator; nothing marks which slot is "active for Quick Start". | [browser] | `desktop-06` | n/a |

Not a problem: no horizontal/vertical page scroll on the Fighter screen at either phone size (docScroll 0, every control inside the viewport; repo test `e2e/loadout.spec.ts` also asserts this).

---

## 3. STAGE B: Career XP (branch B, `b7526d2`)

### 3.1 How it is turned on (all default OFF)
- **Client build flags** (build time): `WAHALA_ONLINE_ENABLED=true`, `WAHALA_ONLINE_URL=<ws(s) match server>`, `WAHALA_PLATFORM_URL=<http(s) platform>` [code `vite.config.ts:18-23`, `src/platform/flags.ts:130-148`] **and** the page opened with `?online` (or a `WAHALA_PRIVATE_BETA=1` build). Without them the Home screen has no online entry at all [browser: default build, `stageB-b7526d2-*-01-home-default-build-flags-off-no-online-entry.png`; `home-rumble-online` count 0 even with `?online`].
- **Platform (server) switch**: `PLATFORM_CAREER_ENABLED=1` or `true` else XP is not paid [code `player-platform/src/config.ts:126`; compose default `${PLATFORM_CAREER_ENABLED:-0}` `ops/beta/compose.yml:106`]; match server `PLATFORM_QUICK_TICKETS=1` for public quick play [docs `CAREER_STAGE_B.md` section 8]. A normal player or tester of the public site can never see any of this. How I enabled it: see section 0.
- Note: a code comment at `config.ts:58` still says "ON by default"; the actual parse at `config.ts:126` (and the comment on the line above it) is OFF by default [code].

### 3.2 What the UI shows and where
- Click path [browser]: Home `home-rumble-online` ("PLAY ONLINE", utility row, `HomeScreen.tsx:129`) -> Play Online entry (`menu-rumbleOnline`) -> the platform panel is **below** the name/room cards; scroll to the tab strip `pf-tab-you | pf-tab-career | pf-tab-friends | pf-tab-party` [code `PlatformPanel.tsx:752-782`] -> `pf-tab-career` ("CAREER L3" label once a level exists). The guest account is created automatically (`localStorage` key `wahala.platform.v1`: tokens only).
- Career tab (`CareerPanel.tsx`): player card (name, "Guest - Career", level badge), XP bar ("Level 3 - 50 / 125 XP", "75 XP to Level 4"), "Next unlock: Eko Night Lights at Level 5 (2 levels away, 225 XP to go)", banner list (2 banners, owned/locked/equipped, Equip / "Equipped - Remove"), "Recent XP" (up to 6 rows "Win +100 XP" / "Played +50 XP"), conditional daily-rate note, rules note, guest warning. Other places: player card with banner in the room lobby (`cr-room-card`), and a career panel under the match results ("+100 XP / 50 for playing + 50 for the win", level-up, "New banner unlocked - Equip now", or "PRACTICE MATCH - Career XP not awarded").
- Cosmetic UI that exists: banner **inventory** (the list), **preview** of the banner art on every row and on the player card after equipping, **equip / unequip**. Does not exist: any fighter skin, emote, generator skin; no preview of "how my card will look" before equipping other than the art; no inventory outside the Career tab.

### 3.3 Earning XP: code vs what the UI says
Code [`player-platform/src/career/rules.ts:56-72`, `:288-326`, `CAREER_RULES 'career-beta-1'`]: participation 50 XP, public win +50 (=100), private match = 50 % of participation **and never a win bonus** (so 25 XP flat, `:295`, `:323`; test `career.test.ts:165` "a private match pays half of participation and never the win bonus"); eligibility needs >= 2 distinct humans, match >= 60 s, controlled >= 45 s and >= 40 % of the match, >= 10 s of real input; leaving (bot controlling the seat at the end) pays 0; daily tiers 20 full / 40 half / then x0.1 per rolling 24 h; the same single opponent for a 4th match in 24 h pays x0.25. Level 3 = 200 XP, Level 5 = 475 XP, max Level 20. Observed [browser, real platform]: three public matches (win, loss, win) = 250 XP = Level 3 and the first banner; six = 550 XP = Level 5 and the second banner; practice (one human + bot) paid nothing and said so.
UI says (`CareerPanel.tsx:159-161`): "Closed beta rules (career-beta-1). Public matches pay full XP, private matches half. A match needs at least two real players; bots, test and practice matches pay nothing."
Gaps between the two: the UI omits the 60 s / 45 s control / 10 s input thresholds, the early-quit zero, the repeat-opponent reduction (only the daily rate note appears, and only after it applies), and "private half" is imprecise (a private win pays 25 vs 100 for a public win). **`docs/CAREER_STAGE_B.md` section 8 step D says "private winner +50, loser +25", which contradicts the rules table in the same file and the code/test (25 flat)**: [inferred] the founder test card is wrong for private winners; not tested here (no private room was played).

### 3.4 Persistence, backup, reset, unlock
- XP, level, unlocks and the equipped banner live **only on the platform's PostgreSQL** (`career_profiles`, `career_unlocks`, `xp_ledger`, `career_match_summaries`) [docs section 4]; the browser stores only guest tokens (`wahala.platform.v1`: `v, accessToken, accessExpiresAt, refreshToken, refreshExpiresAt`) [browser]. Observed: after Equip and a full page reload the tab still read "CAREER L3" and the banner stayed equipped [browser]. A guest's career is reachable only from that browser; the panel says so (`GUEST_CAREER_NOTE`).
- Backup / reset: **operator-only** CLI (`npm run beta:tunnel -- backup`, `career-reset --player "<name>" --apply --confirm "<name>"`) [docs section 8]; **no player-facing backup, reset or account-upgrade button** (docs section 11 item 5 says so).
- First cosmetic unlock: banner **Danfo Stripe at Career Level 3** (200 XP, "about 3 ordinary matches"); second: **Eko Night Lights at Level 5** [`banners.ts`, API observed `banner_danfo_stripe`, `banner_eko_nights`]. Cosmetic only; equipping an unowned banner is blocked by a DB foreign key.

### 3.5 Does B contain A's Fighter & Loadout? **No.** No `loadouts.ts`, `LoadoutPanel.tsx`, `arsenal*` in `src/`; B's own doc `CAREER_STAGE_B.md` section 10 says A is "not in this branch", the integration is a later plan, "no merge was attempted, so none of this is tested". No career data crosses into gameplay (`tests/career-isolation.test.ts`).

### 3.6 Capability table (B)

| Feature | Works in real browser? | Evidence | Persistence | Consumed by gameplay? |
| --- | --- | --- | --- | --- |
| Career tab (level, XP bar, next unlock) | yes (needs flags + platform) | shots 05-11 | server DB | no (`career-isolation.test.ts`) |
| XP from a finished match | yes via the signed report path (no match server run) | shots 07-13; API after 6 matches `level 5 xp 550` | server DB | no |
| Banners: list, locked/owned, equip/unequip | yes | shots 06, 08, 09, 10 | server DB (`equipped_banner`); survives reload [browser] | no (cosmetic) |
| Player card with banner in room lobby | yes, but only in the scripted `?fakeonline` room | shots 14-15 | server | no |
| Results career panel (XP why, level-up, Equip now, practice note) | yes, same fake-room caveat | shots 12-13 | server | no |
| Career OFF notice (`cr-off`) | **not observed** (platform was ON) | [code `CareerPanel.tsx`] | n/a | n/a |
| Platform unreachable | yes: entry still works, no tabs, a lone Retry button | shot `phone844-16-...unreachable-no-career-tab` | n/a | n/a |

### 3.7 Usability, ranked (B), measured on the screens B adds

| # | Severity | Problem | Measurement / evidence | Screenshot | Fix direction |
| --- | --- | --- | --- | --- | --- |
| C1 | High (real) | Career is buried: no Home entry; behind PLAY ONLINE, then the tab strip sits at the foot of the entry screen. `mn-body` scrolls 460 vs 327 (844) / 297 (740); tab top y=336 (844, vh 390) and y=336 (740, vh 360, so the 40 px tab is cut at the bottom edge until scrolled). | [measured] entryTargets | `phone844-03`, `phone844-04`, `phone740-03` | surface Career on Home/Results |
| C2 | High (real) | On phones the empty-state and loading sentences are hidden: `.ro-sub{display:none}` at `max-height:520px` [code `rumble.css:776-790`]. "No career matches yet. Play a match with at least one other real player to start earning XP." (`cr-recent-empty`) is `display:none` at 844 and 740 [measured]; "Loading your career..." (`cr-loading`) uses the same `ro-sub` class [inferred hidden too, not observed]; the "RECENT XP" header shows with nothing under it. Desktop shows it. | [measured] probeB2 | `phone844-05` vs `desktop-05` | show empty text |
| C3 | Medium (real) | Career panel is 618 px (new player) to 827 px (Level 5) tall inside a 327 / 297 px scroll body: 2-3 screens of scrolling; banners are below the XP bar and the Equip button is the 3rd screen. | [measured] panelH 618/734/827; scrollers | `phone844-05..08`, `phone740-10` | compress or paginate |
| C4 | Medium (real) | Tap targets: tabs You 51x40, Career 92-94x40, Friends 78x40, Party 65x40; Quick-play mode chips 116x40 / 118x40; Back 78x40. Banner Equip / Remove buttons are >= 44 high (not in the small list). Desktop: none under 44. | [measured] | `phone844-05` | 44 px tabs |
| C5 | Medium (real) | Rules text under-informs vs code (see 3.3). Rules note is 13.12 px and the guest warning (about 280 characters) is the last block, below the fold. | [measured] fonts; [code] | `phone844-11-career-tab-recent-xp-and-notes.png` | surface thresholds |
| C6 | Medium (observed, subjective) | When a banner is equipped, white nickname and "Guest - Career" text sit on the yellow/black stripes of the Danfo Stripe art, reducing legibility (no contrast ratio measured). Also a diagonal hairline crosses the default (no-banner) card in every viewport; intent not determined. | [browser] | `desktop-09`, `desktop-05`, `phone844-05` | check text plate |
| C7 | Low | Smallest text 9.6 px ("LV", "City Rumble" kicker) and 10 px (banner "WAHALA!" badge); 2-3 nodes < 11 px, 4-5 < 12 px in the career panel; results overlay has 39-40 nodes < 11 px of 248-250 (mostly the match table). | [measured] | `phone844-12` | n/a |
| C8 | Low | Results career panel sits under the match table; results overlay scrollHeight 834 vs 390 (844) and 884 vs 360 (740) and 960 vs 720 (desktop): the player must scroll to find their XP. | [measured] | `phone844-12`, `phone740-12` | move up |
| C9 | Info | The lobby player card is below the fold at both phone sizes (card top y=398 of 390; y=445 of 360). | [measured] roomcard | `phone844-14`, `phone844-15` | n/a |

---

## 4. HOSTED BETA: guest entry and Quick Match (branch H, `3d9d0b8`; client UI only)

### 4.1 What a guest needs
- Build flags (build time): `WAHALA_ONLINE_ENABLED=true`, `WAHALA_ONLINE_URL=wss://<beta host>`, `WAHALA_PLATFORM_URL=https://<beta host>`, `WAHALA_PRIVATE_BETA=1`; the repo script is `npm run build:beta` (requires a real https domain, `docs/ops/BETA_FRONTEND.md` section 1). With all four, **PLAY ONLINE appears on Home without `?online`** (`flags.ts:134-136`); without `WAHALA_PRIVATE_BETA`, `?online` is required; with none of the build flags the public game has no online UI [code + the default build behaviour observed in B's build]. The page lives on its own site (base `/`), not on the public Pages site.
- Access: `link` mode: open `https://<beta host>/#join=<code>` (the page reads the code, removes the fragment, uses it once for sign-up) [code `src/online/platform/joinLink.ts`; observed fragment `#join=wb-TESTLINK0001` -> `""` after entering]; `invite`: type the code in the "Invite code" form; `open`: nickname only [docs `HOSTED_GUEST_ACCESS.md`]. Those modes are server settings (`wahala-hosted.sh access ...`) and could not be observed.
- Click path [browser, mocked platform for states beyond 02]: Home `home-rumble-online` -> Play Online entry -> (maybe) invite form (`pf-invite-code`, `pf-invite-submit` "Join the beta") -> entry with **Quick Match card** (`pf-quick-card`: "Jump into a casual match", status, "Casual practice: no XP, rank or rewards.", button `pf-join-quick`). Card exists only when `phase==='ready'` and `GET /v1/quick-match` returns a state other than `off` [code `connected.tsx:86-114`, `controller.ts:334-336`]; a platform that answers 404 hides it [browser: `noquickCard 0`].
- In private-beta mode the entry hides Quick Play, Create room and Join with code [code `EntryScreen.tsx:114`], leaving only the name card, the fighter, and the platform panel.

### 4.2 Client states reached (what each shows)

| State | How reached | Real or mocked | Screenshot (pattern) |
| --- | --- | --- | --- |
| Home with PLAY ONLINE ("City Rumble - up to 32 fighters") | beta build, no `?online` | real client | `hosted-3d9d0b8-<vp>-01-home-private-beta-build-play-online-entry` |
| No server reachable | all requests refused | real client, no mock | `...-02-play-online-no-server-reachable`: phase `unavailable`, Retry does nothing visible (still `unavailable` after tap) |
| Invite gate; wrong code -> "That invite code was not accepted. Check it and try again." | platform answers `invite_required` | **mocked answer** | `...-03-...invite-code-gate-mocked-platform`, `-04-invite-code-refused-mocked-platform` |
| Signed in via `#join=` link; Quick Match open "3 of 16 players waiting. Bots fill the rest and it starts on its own." | mocked platform | **mocked** | `-05-entry-after-join-link-quick-match-open-mocked-quickmatch`, `-06-quick-match-card-scrolled-into-view-open` |
| Tap Quick Match, match server unreachable | mocked ticket, refused websocket | **mocked ticket** | `-07-after-tapping-quick-match-match-server-unreachable`: "Can't reach the online server. Check your connection and that the server address is right." with raw detail "Failed to fetch" |
| Busy: "Every casual match is busy right now. Try again in 30 seconds." (button disabled) | mocked | **mocked** | `-08-quick-match-busy-mocked-quickmatch` |
| Paused: "The host is running an organised test right now. Quick Match returns afterwards." (button disabled) | mocked | **mocked** | `-09-quick-match-paused-mocked-quickmatch` |

Hosted capability table

| Feature | Works in real browser? | Evidence | Persistence | Consumed by gameplay? |
| --- | --- | --- | --- | --- |
| Guest sign-up with invite / link | client code path yes; **server side not observed** | mocked shots 03-05; [code `controller.ts:361-396`] | tokens in `localStorage` | n/a |
| Quick Match card + button | client renders; **a real casual lobby never observed** | shots 05-09 | none (state polled from `GET /v1/quick-match`) | joins a server-created room with a 2-minute ticket (server) |
| Casual match gives XP | no: `xpAwarded: false`, `QUICK_MATCH_XP = 0`; branch has no Career code | docs `HOSTED_QUICK_MATCH.md`, [code `quickMatch.ts`] | n/a | n/a |
| Loadout / fighter | only the fighter chosen in the main game is sent with the ticket [code `syncFighter`, `controller.ts:714`] | not observed server-side | platform profile | server |

### 4.3 What could not be observed without a server
A real signed-in guest; real invite/link refusal; real Quick Match `open/busy/paused/off` text from a server; a Quick Match ticket and websocket join; the lobby, ready flow and the 25 s auto-start; the match; zero-XP behaviour; the Control Centre test card (`pf-test-card`, needs `GET /v1/test-session` open). These are covered only by the repo's own tests (`tests/ui/platform-screens.test.ts`, `server/test/quickmatch*.test.ts`, `ops/hosted/validate-hosted.sh`) which were not re-run.

### 4.4 Usability, ranked (H), screens reachable

| # | Severity | Problem | Measurement / evidence | Screenshot | Fix direction |
| --- | --- | --- | --- | --- | --- |
| Q1 | High (real) | **On phone landscape every status sentence is removed** by `.ro-sub{display:none}` at `max-height:520px` [code `rumble.css:776-790`]: the Quick Match status ("3 of 16 players waiting..."), "Casual practice: no XP, rank or rewards.", the busy and paused explanations, the invite note "This is a private beta..." and the outage message. Busy and paused therefore show **a disabled button with no reason**. Desktop shows all of it. | [measured] `pf-quick-status`, `pf-unavailable`, `pf-invite-note` `visible:false` at 844 and 740, `visible:true` at 1280 | `phone844-08`, `phone844-09` vs `desktop-08`, `desktop-09` | keep one line visible |
| Q2 | High (real) | **No server reachable = a bare "RETRY" bar with no message** on phones (message `pf-unavailable` is `display:none`); beside it an empty framed strip (the hidden right column). Retry leaves the same state. | [measured] retry 786x44 (844), 682x44 (740); phase stays `unavailable` | `phone844-02`, `phone740-02` | show the message |
| Q3 | Medium (real) | At 740x360 the Quick Match button (y 337-381) begins on screen but ends below the 360 px viewport; the screen scrolls (mn-body 533 vs 297). At 844x390 it fits (y 337-381). The card's own text is hidden (Q1) so the card reads as a title and a button. | [measured] quickOpen btn / cardRect | `phone740-05`, `phone740-06`, `phone844-06` | n/a |
| Q4 | Medium | After a failed join the screen says "Check ... that the server address is right" (developer wording for a guest) and prints the raw string "Failed to fetch". | [browser] | `phone844-07` | friendlier text |
| Q5 | Low | An empty framed bar occupies the top-right of the entry on phones in private-beta mode (right column hidden but its frame remains). | [browser] | `phone844-02..04` | n/a |
| Q6 | Info (good) | No control below 44 px on any hosted screen reached at 844 or 740 (Retry 44, Quick Match 44, Join the beta >= 44). Smallest text 9.6 px kicker; 1 node < 11 px, 5-7 < 12 px. | [measured] | n/a | n/a |

---

## 5. Things I could not verify
- Real Quick Match, real guest admission, any real server behaviour for the hosted branch (by instruction no server was started); the hosted `Join the test session` card.
- Career OFF notice, daily-rate notes, repeat-opponent notes and "Top level" states of the Career panel; private-match XP (documented 50 / 25 vs code 25 / 25 is [inferred] from code and a unit test, not played); level 20; account upgrade (UI does not exist).
- Stage B on a real touch phone (software-rendered Chromium only); real match-server reports (signed reports were sent by script).
- Colour contrast ratios (not measured); screen-reader behaviour; keyboard navigation of the new screens.
- Whether Stage A's nested scroll panel shows any scroll affordance on a real device (no indicator seen in screenshots).
- The effective **production** Fighter screen was not rebuilt for a side-by-side; differences to production are taken from `git diff 10d0b263 25cc61c -- src/ui/menu/FighterScreen.tsx` (the old "Public vehicles" fact card and "Ready again" melee meta were removed; "Choose fighter" / "Confirm fighter" became "Fighter & Loadout" / "Confirm loadout").
- Gameplay effect of loadouts beyond the generator sim values read from one laid generator per case (no match was played to its end).
- The `400` responses logged in Stage B results runs are the fake room asking for career data of the fake reference `fake`; they are an artefact of `?fakeonline`, not a product defect.
