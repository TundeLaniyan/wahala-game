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
| 21-mission campaign | TESTED | `npm run campaign-chain`: from an empty save to the end on Easy, Normal and Hard, three seeds each, 9 of 9 complete. A scripted player, not a person. The human-like script now beats the Lagos Island boss first time in all nine; Ikenna Wayside (Ebute Metta) took 2-4 attempts on Normal and Hard, one on Easy, and two Hard runs needed the strong planner |
| 18 characters (3 heroes, 7 bosses, 8 enemies) | LIMITED | all 18 are real skinned models in the game (22 bones, 13-16 animations). They are clearly simpler than their reference sheets, and no approved sheet for Street Baller is in the pack |
| Online: guest, Quick Match, party, private rooms, reconnect, bot takeover, rematch | AWAITING HUMANS | server and platform suites, hosted rehearsal, a real browser through the hosted stack |
| Guest recovery code | TESTED | `player-platform/test/recovery.test.ts` and the hosted phone check |
| Google / Apple sign-in | BLOCKED | the server side exists; needs the founder's developer credentials |
| Career XP, levels 1-20, two banners | TESTED | only server-reported matches pay; off by default on the hosted beta (`career on`) |
| Fighter Builder: four loadouts, saved to the account, six outfit looks | TESTED | offline looks are preview only; the experimental generators never leave the device |
| Shop | LIMITED | catalogue and ownership exist; there is no price, charge or payment processor |
| Test Centre (2 / 4 / 8 / 16 / 32 people) | AWAITING HUMANS | `test:control-centre-e2e`: 87 of 87 checks, two real browsers on one machine, and SIMULATED runs at 2, 4, 8, 16 and 32 clients. Every real size is NOT TESTED until people play it |
| Hosted beta | BLOCKED | rehearsed on the real Docker images; needs a rented machine and a domain |
| Audio | LIMITED | one final soundtrack (RC29): eight WAHALA! songs and 47 voice clips, both AI-generated and credited in the game; every board has music, tested in a real browser. Not legally cleared, and nobody has compared the songs with existing music (`docs/AUDIO_CLEARANCE.md`) |
| Tutorial and menus on short phones | TESTED | 844 x 390, 740 x 360, 667 x 375 in emulated browsers, not on real phones |

## 3. Found and fixed during integration

- **The hosted page could never have started.** Its scripts were sent as `text/plain` and browsers refuse that. Every earlier check passed because none opened a browser (RC13).
- Hold the Junction placed teams by eliminations instead of zone points (RC9).
- Friendly fire could follow a host from Team Deathmatch into Squad Skirmish, where its switch is hidden (RC8).
- The match server's socket library had a known denial-of-service hole (RC19).
- The intermittent "second match freezes" CI failure (FC-6) came from the test's own debug call, not the game (RC20).
- A crate could fall on a mission's objective and silently block it for minutes (RC22); two bosses punched faster than anyone can react (RC24); Ebute Metta's countdown ran to the wrong moment (RC25).
- Quick Match was stamped as paying XP by one branch and refused by another (RC4); private wins paid the wrong rate (RC5).

## 4. Release and rollback

Nothing here is public. The public site is built only from `claude/wahala-stitch-uiux-v1`.

Founder policy of 31 December 2026: no further GitHub-hosted CI (RC31). Follow `docs/DEPLOYMENT_HANDOVER.md`; the short form:

1. **Offline release:** merge the release pull request with `[skip ci]`, build and check locally, publish to `gh-pages` by hand (handover, section 2). The public build has no online code (`npm run check:static`).
2. **Undo it:** publish the tagged previous site again and revert the merge commit (handover, section 2). Saves are compatible both ways: new fields are optional.
3. **Hosted beta:** `docs/ops/HOSTED_BETA.md` section 3 on a rented machine, then `wahala-hosted.sh check`. Later versions: `wahala-hosted.sh update` (it takes a backup, builds, migrates, checks, and goes back by itself if the check fails), then `build-web` for the new page.
4. **Undo a hosted update:** `wahala-hosted.sh rollback`; if the update added a database migration, the old version refuses to start until you also run `restore FILE --yes` with the backup taken before it. Then `build-web` from the old commit.
5. **Undo only the shorter lockout:** `wahala-hosted.sh lockout baseline`.

## 5. Known open points

- A new arena's first frame blocks for a few seconds on slow graphics hardware while its shaders are built. The loading screen is up, but it freezes.
- Ebute Metta on Hard still beats the human-like script in about half its attempts, mostly with the script's own generators. The unreadable punch and the missing timer are fixed (RC24, RC25); whether the rest is fun needs a person.
- Three story lines (the Landlord and Bayo, RC23) are provisional and await the founder's reading.
- **Audio rights:** the originals rest on the founder's authorisation (AU5), not on a licence or legal clearance. Two risks stay open: no similarity check was made for the eight songs, and the voice model (and the voice of six clips) is not recorded. The former Pixabay files are out of the game but still in the public repository's archive folder. Details: `docs/AUDIO_CLEARANCE.md`.
- **Listening:** nobody has yet listened to the new arena assignments on a phone. Third Mainland Checkpoint is the weakest fit (`docs/AUDIO_RELEASE.md`, section 2).
- Capacity is unknown: no rented server has been measured, and simulated clients on a shared container are not evidence.
- No person has played this build. No physical phone has run it.
