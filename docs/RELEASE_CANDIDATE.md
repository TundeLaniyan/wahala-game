# WAHALA! release candidate: execution plan and inventory

The one consolidated plan for the release candidate. Decisions are RC1... in `docs/DECISIONS.md`. Nothing here is on the public site: the publishing branch is still `claude/wahala-stitch-uiux-v1`, and only the founder releases to it.

## 1. What was integrated

| Branch | Head | What it brought | State in the release candidate |
| --- | --- | --- | --- |
| `claude/wahala-stitch-uiux-v1` (production) | `10d0b263` | the public offline game | base |
| `claude/wahala-hosted-beta-foundation-v1` | `3d9d0b8c` | hosted Docker stack, guest Quick Match, hosted Control Centre, admin gate. Contains Mac first test, Control Centre (draft PR 2), tunnel, final private beta, private multiplayer, backend ops and player platform | merged |
| `claude/wahala-career-stage-b-v1` | `b7526d2f` | server-side Career XP, levels, two banners | merged |
| `claude/wahala-team-combat-experiment-v1` | `11454a6a` | Squad Skirmish, Hold the Junction, lockout profiles | merged |
| `claude/wahala-hazard-visual-polish-v1` | `666b8adb` | hazard visuals; contains Career & Arsenal Stage A (`25cc61c4`), the four loadout slots | merged |
| `claude/wahala-ui-refinement-v1` (draft PR 3) | `367874ae` | tutorial rework, short-phone menus, Free-for-All-only Quick Start | merged |

Not merged, on purpose: `gh-pages` and the two `backup/*` branches (published builds); `ccr-*`, `wahala-city-rumble-online-30w0rm`, `wahala-all-arenas-vehicle-generators-v1`, `wahala-city-rumble-researched-arenas-v1`, `wahala-vehicles-arenas-v4` (earlier drafts whose finished work reached production by another route); `determined-planck-84l1sa` (comparison pictures only). Every other branch is already an ancestor of the release candidate. No branch was deleted or force-pushed.

## 2. Feature matrix

Labels: **TESTED** = complete and tested by machine. **AWAITING HUMANS** = complete, needs real people or real phones. **LIMITED** = works, with the limitation named. **BLOCKED** = needs something outside the repository. **NOT DONE**.

| Area | State | Evidence and limits |
| --- | --- | --- |
| City Rumble Free-for-All, 32 fighters | TESTED | unchanged rules; root suite and browser shards in CI |
| Junction Blast (nine arenas) | TESTED | unchanged rules; same |
| Quick Start (offline, Free-for-All only) | TESTED | `e2e/six-screen-ui.spec.ts`; never draws a team mode |
| Squad Skirmish (4 x 4) and Hold the Junction (4 v 4), offline | AWAITING HUMANS | `e2e/team-modes.spec.ts`, `tests/team-combat.test.ts`; nobody has played them for fun yet |
| The same two modes online (private rooms) | AWAITING HUMANS | real-socket tests (16 and 8 seats, equal results, rematch) and a two-browser Squad match with a dropped connection |
| Same-target lockout (`balanced`) with rollback (`baseline`) | AWAITING HUMANS | server flag `RUMBLE_TEAM_LOCKOUT`, `wahala-hosted.sh lockout`; team modes only |
| 21-mission campaign | TESTED | `npm run campaign-chain`: from an empty save to the end on Easy, Normal and Hard, three seeds each, 9 of 9 complete. A scripted player, not a person. The Lagos Island boss was won only by the strong planner, never by the human-like script; Ikenna Wayside needed 2-5 attempts on five of the nine (none on Easy) |
| 18 characters (3 heroes, 7 bosses, 8 enemies) | LIMITED | all 18 are real skinned models in the game (22 bones, 13-16 animations). They are clearly simpler than their reference sheets, and no approved sheet for Street Baller is in the pack |
| Online: guest, Quick Match, party, private rooms, reconnect, bot takeover, rematch | AWAITING HUMANS | server and platform suites, hosted rehearsal, a real browser through the hosted stack |
| Guest recovery code | TESTED | `player-platform/test/recovery.test.ts` and the hosted phone check |
| Google / Apple sign-in | BLOCKED | the server side exists; needs the founder's developer credentials |
| Career XP, levels 1-20, two banners | TESTED | only server-reported matches pay; off by default on the hosted beta (`career on`) |
| Fighter Builder: four loadouts, saved to the account, six outfit looks | TESTED | offline looks are preview only; the experimental generators never leave the device |
| Shop | LIMITED | catalogue and ownership exist; there is no price, charge or payment processor |
| Test Centre (2 / 4 / 8 / 16 / 32 people) | AWAITING HUMANS | `test:control-centre-e2e`: 87 of 87 checks, two real browsers on one machine, and SIMULATED runs at 2, 4, 8, 16 and 32 clients. Every real size is NOT TESTED until people play it |
| Hosted beta | BLOCKED | rehearsed on the real Docker images; needs a rented machine and a domain |
| Audio | LIMITED | originals ship on the founder's own authorisation, which is **not** a legal clearance; track `pixabay_496406` was never supplied and is skipped |
| Tutorial and menus on short phones | TESTED | 844 x 390, 740 x 360, 667 x 375 in emulated browsers, not on real phones |

## 3. Found and fixed during integration

- **The hosted page could never have started.** Its scripts were sent as `text/plain` and browsers refuse that. Every earlier check passed because none opened a browser (RC13).
- Hold the Junction placed teams by eliminations instead of zone points (RC9).
- Friendly fire could follow a host from Team Deathmatch into Squad Skirmish, where its switch is hidden (RC8).
- The match server's socket library had a known denial-of-service hole (RC19).
- Quick Match was stamped as paying XP by one branch and refused by another (RC4); private wins paid the wrong rate (RC5).

## 4. Release and rollback

Nothing here is public. The public site is built only from `claude/wahala-stitch-uiux-v1`.

1. **Offline release:** merge the release pull request into `claude/wahala-stitch-uiux-v1`. CI then tests and publishes. The public build has no online code (`npm run check:static`).
2. **Undo it:** revert the merge commit on that branch; CI publishes the previous game. Saves are compatible both ways: new fields are optional.
3. **Hosted beta:** `docs/ops/HOSTED_BETA.md` section 3 on a rented machine, then `wahala-hosted.sh check`. Later versions: `wahala-hosted.sh update` (it takes a backup, builds, migrates, checks, and goes back by itself if the check fails), then `build-web` for the new page.
4. **Undo a hosted update:** `wahala-hosted.sh rollback`; if the update added a database migration, the old version refuses to start until you also run `restore FILE --yes` with the backup taken before it. Then `build-web` from the old commit.
5. **Undo only the shorter lockout:** `wahala-hosted.sh lockout baseline`.

## 5. Known open points

- `e2e/audio.spec.ts` (FC-6): on some CI runners one frame of the second match blocks the page for over two minutes. Not reproduced here (about 3 s) and never seen on a player's device, but not explained either; the next failure names the script (RC20).
- A new arena's first frame blocks for a few seconds on slow graphics hardware while its shaders are built. The loading screen is up, but it freezes.
- Boss fairness for a person is open: only Oshodi's boss winds up visibly before his close attack; the Ebute Metta boss's shove lands after 4 ticks (67 ms). Measured, not changed (`docs/CAMPAIGN_ACCEPTANCE_PLAN.md` section 5).
- Story gaps left for the founder: the Landlord is not in the prologue although the story plan puts him there, and Bayo appears without an introduction.
- Capacity is unknown: no rented server has been measured, and simulated clients on a shared container are not evidence.
- No person has played this build. No physical phone has run it.
