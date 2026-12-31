# Career Stage B: persistent XP and the first unlock

Status: first vertical slice, **closed-beta only, not merged, not deployed**. Branch `claude/wahala-career-stage-b-v1`, built on the
multiplayer beta foundation `claude/wahala-mac-first-test-v1` (tip `364f1a46`). Nothing here touches the beta branch, production, or
the single-player rules (`src/sim` and `src/ai` are unchanged; `tests/career-isolation.test.ts` fails if career ever leaks into them).

## 1. What a player gets

* A **Career level (1 to 20)** and XP that live on the player platform's PostgreSQL, per player account (a guest is an account).
* XP is paid **only by the platform, from the match server's signed report of a finished match**, never from anything the browser sends.
* Two original WAHALA! player-card banners: **Danfo Stripe** (Level 3) and **Eko Night Lights** (Level 5). Cosmetic only.
* A **CAREER tab** on the Play Online screen (level, XP bar, banners owned / locked, next unlock, recent XP, daily-rate note, guest note),
  the player's **card with the equipped banner in the room lobby**, and a **career panel under the results table** (XP earned and why,
  level, progress, level-up, new-banner toast with "Equip now", next milestone; or "PRACTICE MATCH - Career XP not awarded." and the like).
  The existing match report is unchanged.
* Screenshots of the real stack: `docs/screenshots/career-stage-b/` (section 9).

## 2. Rules, versioned (`player-platform/src/career/rules.ts`, `CAREER_RULES.version = 'career-beta-1'`)

Every number is in that one object, validated at start-up (`validateRules`), stored with each award (`rules_version`), and overridable in
tests. A new version is a new object; old ledger rows keep the version they were paid under.

| Rule | Value |
| --- | --- |
| Levels | 20. XP gaps 100, 100, 125, 150, 175, 200, 225, 250, 275, 300, 325, 350, 375, then 400 x 6. Level 3 = 200 XP, Level 5 = 475 XP, Level 20 = 5 000 XP |
| Participation | 50 XP |
| Win bonus | +50 XP, so a win pays 100: exactly 2x participation (cap `winMultiplierCap = 2`, enforced and tested) |
| Private matches | half of the public rate: a win 50, anything else 25 (`career-beta-2`, decision RC5; `career-beta-1` paid no private win bonus) |
| Eligibility | at least 2 distinct human players, match length >= 60 s, the player in control >= 45 s and >= 40 % of the match, active input >= 10 s |
| Early quit | a seat a bot controls at the end (the player left for good) pays 0 (`earlyQuitFactor`, configurable) |
| Bot time | control seconds = duration - autopilot - absent; time a bot played the seat is not counted, so a partial-bot seat is judged only on what the human did. The 30 s reconnect grace is the match server's own and is not changed: a seat that came back inside it keeps its control |
| Daily (rolling 24 h, shared by public and private) | matches 1-20 full rate, 21-40 x 0.5, 41+ x 0.1 (a documented conservative tail, never an abrupt stop) |
| Repeat opponents | the same other human for a 4th match in 24 h pays x 0.25, only when **every** other human in the match is such a repeat |
| One human + bots | practice: 0 XP, and the panel says so |

A first banner therefore takes **3 ordinary matches** (win, loss, win = 250 XP): measured in the screenshots run.

## 3. Where XP comes from: provenance and the signed report

1. The match server (`server/src/core/matchSource.ts`) stamps each match `public`, `private`, `beta_test` or `simulated` (test-fast mode and
   simulated test evidence are `simulated`; a Control-Centre test session is `beta_test`). It fails closed: anything else is not stamped.
2. It reports `started` and `finished` to the platform with the existing HMAC-signed, timestamped, 5-minute-skew internal calls, now carrying
   `source`, the winner, and per human seat the measured `autopilotSeconds`, `absentSeconds`, `activeSeconds` and `drops` (`RumbleMatch.seatMeasurements`).
   The client results message is byte-for-byte unchanged (a pinned test).
3. The platform (`MatchService.finishedOnce`) verifies the signature, the tickets (every named player was ticketed for that room, or, for a public
   match, holds a **quick-play ticket** issued in the last 2 h), then in **one transaction** records the match and calls
   `CareerService.awardForMatch`. Missing, unknown or contradictory `source` (started vs finished) becomes `unknown`, and `unknown`,
   `beta_test` and `simulated` never pay (they still get a summary row saying why).
4. The first `finished` report wins. A duplicate (even a concurrent one) returns before any XP code runs.

## 4. Database (`player-platform/migrations/0008_career.sql`, additive, forward-only, checksummed)

* `matches`: + `source` (default `'unknown'`, CHECK), `winner_seat`, `winner_team`, `is_draw`. `match_participants`: + `autopilot_seconds`,
  `absent_seconds`, `active_seconds`, `drops`. Existing rows are kept (they read as `unknown`, so no old match can ever pay).
* `career_profiles(player_id PK, xp_total, rules_version, matches_awarded, equipped_banner, ...)`, one row per player, locked `FOR UPDATE`
  (in id order) while a match is paid.
* `career_unlocks(player_id, item_id)` primary key = **a banner is granted at most once**; `level_at_grant`, `match_id` record why.
* Composite FK `career_profiles(player_id, equipped_banner) -> career_unlocks(player_id, item_id)`: **equipping an unowned banner is impossible
  at the database level**, not only in the API.
* `xp_ledger(player_id, match_id, reason, amount > 0, rules_version, source IN ('public','private'), factors jsonb)` with
  `UNIQUE (player_id, match_id, reason)`: the idempotency key. Never updated or deleted by the app.
* `career_match_summaries(player_id, match_id, ...)` `UNIQUE (player_id, match_id)`, `CHECK (eligible OR xp_awarded = 0)`: the per-match
  outcome the results panel reads, including every no-XP reason.
* The old no-XP test on `matches` / `match_participants` still passes: the new columns there are measurements and provenance, not points.
  XP lives only in the new tables.
* Rollback: the migration is forward-only like all of them. Career XP is **off unless `PLATFORM_CAREER_ENABLED=1`**: with it off, payment stops
  at once (matches are still recorded, summaries say "career off"). Data is erased with the account (`DELETE ... CASCADE`, tested). Test
  progress is reset only with the controlled `career-reset` command (section 8), never by deleting rows by hand.

## 5. API (documented in `player-platform/openapi.yaml`, enforced by the openapi test)

| Route | Auth | Notes |
| --- | --- | --- |
| `GET /v1/me/career` | player | level, XP, progress, banners (owned / locked / equipped), next unlock, 10 recent outcomes, today's rate |
| `GET /v1/me/career/matches/{ref}` | player | the player's own outcome of one match by room reference (404 until processed) |
| `PUT /v1/me/career/banner` | player | body `{bannerId}` only (strict: no xp / level key is accepted); unowned 403, unknown 404 |
| `POST /v1/quick-play/ticket` | player | single-use, 120 s ticket for a public match, room `*Q` |
| `POST /internal/v1/matches/started`, `.../finished` | HMAC | existing, extended fields; the only way XP can be earned |

## 6. Server security and XP validation (what is and is not covered)

Covered, each with a test: forged or missing `source`; a bad, tampered or stale signature; a client call to the internal routes; a player who
was never ticketed; a public match without quick tickets; duplicate and concurrent duplicate reports; ledger and summary uniqueness; client-supplied
XP / level / unlock fields (rejected by strict validation); equipping an unowned banner (API and FK); a stolen guest id on upgrade (409);
bot seats can never carry a player id; account erasure; the kill switch; daily tiers and the roll of the window; repeat opponents.

**Residual risks, stated plainly**

* **Collusion with a second account.** Two accounts that play each other 3 times a day, then switch partners, can still farm. The repeat rule
  slows one pair; the daily tiers cap the total; invite-only beta accounts keep it small. There is no input log or replay verification.
* **A leaked match-server HMAC secret** can mint any report. The secret is in a Docker secret, never the browser; rotate it if exposed.
* **Quick play in the hosted beta** is closed (`RUMBLE_REQUIRE_TICKET=1`). `PLATFORM_QUICK_TICKETS=1` opens it **to ticketed, invited accounts
  only** (a quick ticket is only issued to a signed-in player). It is an explicit operator choice and defaults off (`0` in the compose files).
* Timing windows are measured by the server's own ticks, not by the browser, but "active input" is a held direction or button: a script holding
  a key counts. It is a floor, not an anti-cheat.

## 7. Guests

A guest may earn XP: it is an account row like any other. Linking is the existing `identity.upgrade` path: the **same player id** gets a verified
Google / Apple identity, so Career follows automatically; if that provider identity already belongs to another account the call is refused (409)
and nothing is merged. A client can never supply a player id to link (tested). **The risk:** a guest's tokens live only in one browser's local
storage and the page's server address (the founder-laptop tunnel URL) is the origin, so clearing site data, switching device or browser, or a new
tunnel address starts a **new guest with no way back**. The CAREER tab and the results panel say so, and tell the player to sign in with an account.

## 8. Founder XP test card (closed beta, two real humans)

**Switches (both default OFF).** `PLATFORM_CAREER_ENABLED` (platform) and `PLATFORM_QUICK_TICKETS` (match server) are wired through
`ops/beta/compose.yml` as `${...:-0}`. A normal start, `docker compose up`, or an old `export` in your shell leaves **both at 0**: the launcher
removes them from its environment unless you pass `--career-xp-test`. After start-up the launcher reads each service's own log line
(`Career XP: ON|OFF`, `quick-play tickets ACCEPTED|NOT accepted`) and **stops the stack** if they disagree with what you asked for. The same two
lines are in `docker compose logs platform` / `rumble`. Control Centre matches are `beta_test` and pay 0 whatever the switches say.

Use **one tunnel session for the whole test**: a new tunnel address is a new browser origin, so a new guest with no career (section 7).
Data on the laptop survives a stop; the browser's guest does not survive a new address.

All commands run in Terminal in the project folder (`cd` to it first). Allow 15-25 minutes the first time (the images build).

**Back up (1 minute) once step A works, and again before step C if people have already played.** The stack must have been started once, so the first backup comes after A.

```bash
npm run beta:tunnel -- backup
```

It writes a verified dump to `ops/beta/tunnel-state/backups/` and fails loudly if no new file appeared. Nothing is deleted. (The stack also takes its own backups while it runs.)

**A. Check the multiplayer stack with two humans (normal start, XP OFF).**

```bash
npm run beta:tunnel -- --hide-credentials
```

(or double-click `Start WAHALA Test.command`). Wait for the banner **THE TEST IS RUNNING** and the line `Career XP: OFF`. In the Control Centre use **Testers > Copy invitation** for the second person. Both of you open your own link, enter your invite code, and reach the lobby. Stop here if this does not work: nothing else matters yet.

**B. Control Centre `beta_test` match pays 0.** Control Centre > **2-Player Test**, play it to the end. Both players open CAREER: XP is **0**, no ledger row. (It still shows as "test match, Career XP not awarded".)

**C. Switch Career XP and public quick play ON.** Stop (`npm run beta:tunnel:stop`, wait for `STOPPED`), then start the XP test:

```bash
npm run beta:tunnel -- --hide-credentials --career-xp-test
```

(or double-click `Start WAHALA XP Test.command`). The window shows **CAREER XP TEST MODE: ON** and `Career XP is ON and quick-play tickets are accepted`. Everyone needs the **new** private links and codes from the Control Centre (new address, new guest, 0 XP: expected). Do not stop again until step G is done.

**D. Play one eligible private match and one eligible public match.** Two humans, both on a phone or laptop, both signed in with the invite code.
Private: one creates a **party/private** room, the other joins; play at least 60 s with real input (do not idle, do not leave). Public: both press **Quick Play** (a second human can take up to 30 s to match); play to the end.
Expect: private winner **+50**, loser **+25**; public winner **+100**, loser **+50**. The results screen shows the XP and why.

**E. Level and XP persist.** Refresh both browsers (and close/reopen the tab on one). CAREER shows the same total and level. Refreshing the results page must not pay again.

**F. Level 3 and the banner.** Keep playing eligible matches (a win and a loss in public is 150; three public matches is about 250 with a win) until **Level 3** (200 XP). The toast offers **Danfo Stripe**; tap **Equip now**. Open your player card in the lobby: the banner is shown. Refresh: it is still equipped. (Repeat opponent: a 4th match against the same human inside 24 h pays x0.25, so vary opponents if you can; this is by design.)

**G. Nothing extra is ever paid.** (1) One human alone against bots: PRACTICE, **0 XP**. (2) Leave a match early: **0 XP**. (3) Refresh the results page several times: the total does not change. (4) A Control Centre `beta_test` match again: **0 XP**. (5) Check the records:

```bash
docker compose -p wahala-tunnel -f ops/beta/compose.yml -f ops/beta/compose.tunnel.yml --env-file ops/beta/tunnel-state/tunnel.env exec -T db psql -U wahala -d wahala -c "SELECT player_id, match_id, reason, amount FROM xp_ledger ORDER BY id DESC LIMIT 20;"
```

(read-only; you may skip this if the screens agree). Duplicate signed reports are proven by automated tests, because a person cannot send one.

**H. Switch rewards off and stop.**

```bash
npm run beta:tunnel:stop
```

Wait for `STOPPED: the tunnel is closed...`. The **next normal start** (`npm run beta:tunnel -- --hide-credentials`, no `--career-xp-test`) has Career XP OFF again: matches are recorded and no XP is paid. Earned XP is kept. Then check: `docker ps` shows no `wahala-tunnel` container, `pgrep -l cloudflared` prints nothing.

**What to send back:** a note of the XP each player saw per match, the match code of each, whether the level and banner survived the refresh, and `npm run beta:tunnel:status`. Never send the `ops/beta/tunnel-state` folder (it holds secrets and the tester list).

### Reset a test account (controlled, never raw SQL)

**Do not delete from `career_profiles` by hand** (it would orphan the ledger and unlocks and let the next report disagree with history). There is a controlled reset for one **named test account**:

```bash
npm run beta:tunnel -- career-reset --player "Ada"
```

This is a **dry run**: it prints the account, its XP, level, banners and ledger, whether the records agree, and changes nothing. To really reset it:

```bash
npm run beta:tunnel -- career-reset --player "Ada" --apply --confirm "Ada"
```

`--confirm` must be the exact display name. Before anything changes the launcher takes and verifies a backup. The reset runs in **one transaction** (it rolls back if anything is left behind): the equipped banner is cleared first (ownership constraint), then the account's unlocks, ledger rows and match summaries are deleted and the profile is set to 0 XP; an audit event `career.reset` is written. The matches themselves are **never** touched, so an old signed report can never be paid again after a reset (tested). Other players are untouched. The reset only ever acts on one player id; it will not run on a name that matches more than one account. The stack must have been started once so its state exists. A reset itself has no undo command: the backup just taken is the safety copy, and putting it back is a manual `pg_restore` job (the drill for the hosted beta is in `docs/ops/BETA_SECURITY_AND_RECOVERY.md`; the laptop launcher has no automatic restore, and `--reset-data`, which wipes **everything**, is not a way to reset one account). Nothing here ever runs destructive SQL on its own.

### What proves each eligibility rule

| Rule | Evidence |
| --- | --- |
| Two real authenticated sessions produce an eligible match | `player-platform/test/career.test.ts` (signed report, two ticketed players), `integration.wired`, `integration.quick` (the real match server) |
| Public quick play pays only when explicitly enabled | `server` refuses quick tickets unless `PLATFORM_QUICK_TICKETS=1` (`integration.quick`); platform `config.test.ts` (career switch off unless `1`/`true`); `tests/ops/career-flags.test.ts` (compose default 0) |
| Private matches pay 50 %, no win bonus | `career.test.ts` (private pays 25, no win bonus) |
| `beta_test` and `simulated` always pay 0 | `career.test.ts` (source matrix), `server/test/careerFacts.test.ts` |
| Missing, contradictory or untrusted source fails closed | `career.test.ts` (forged / missing / started-vs-finished mismatch pay 0) |
| A duplicate signed report cannot duplicate XP or an unlock | `career.test.ts` (duplicate and concurrent), `career.reset.test.ts` (a repeat after a reset earns nothing), DB `UNIQUE (player, match, reason)` |
| Career off means nothing is paid | `career.test.ts` (`PLATFORM_CAREER_ENABLED=0`), `config.test.ts` |
| Reset is safe | `career.reset.test.ts` (8 tests) |
| Compose flags | `tests/ops/career-flags.test.ts` runs `docker compose config` for the default and the on states |

The XP calculations are unchanged from the approved `career-beta-1`.

Not proven here: a real two-human quick-play match through the Mac stack and Cloudflare, and a phone. What **was** proven: the real platform and real client in a real
browser (section 9), the real match server's report and ticket path in automated tests, and all rule cases.

## 9. Screenshots

`docs/screenshots/career-stage-b/`, produced by `scripts/career-shots.mjs` against the **real platform** (in-memory Postgres engine), the **real
platform-enabled client build** and a real browser. XP in those shots was paid by the platform's own signed-report path: the script signs reports
with the real HMAC secret, standing in for the match server, because a script cannot play a full 32-fighter match. The results-panel shots
(06-08) use the game's scripted test room (`?fakeonline`) for the room itself; the panel's data comes from the real platform. In those three
the game's own "match did not start" overlay (a fake-room artefact) was removed from the DOM so the panel is visible.
01 new player, 02 after two matches, 03 Level 3 banner unlocked, 04 banner equipped (player card), 05 Level 5 and the second banner,
06 results with level-up and unlock, 07 after "Equip now", 08 practice match: no XP.

## 10. Stage A (four loadouts) integration plan

Stage A (`claude/wahala-career-arsenal-v1`, `25cc61c4`) is **not** in this branch and is not merged into the multiplayer server. Career
here is independent of loadouts: it keys on the player id and a banner id, and no gameplay data crosses. Later merge, in this order:
(1) merge Stage B first (it is the smaller, server-side change); (2) rebase Stage A's client menu on it; (3) bring the four loadouts into the
server only as a **server-side inventory** (`career_unlocks.item_id` already generalises, banners are `banner_*`, a loadout would be `loadout_*`)
with a server-validated choice in the room, never a client-claimed one; (4) experimental generators stay local-only. Conflict areas to expect:
`src/ui/menu`, `src/app/settings.ts` and the Fighter screen. No merge was attempted, so none of this is tested.

## 11. Outstanding decisions

1. Open public quick play in the hosted beta (`PLATFORM_QUICK_TICKETS=1`)? Default off; needs the founder's call per test.
2. Whether Career XP should count **Team Rumble** wins (today: the player's team winning is a win) and a draw (today: participation only).
3. Level 20 reward after the two banners (nothing yet; the next-unlock line says "more rewards are coming").
4. Real anti-collusion (input-log or replay audit) before any value beyond a cosmetic hangs off XP.
5. Account upgrade UI: the server path exists; the client has no "sign in to keep this guest" button yet, only the warning text.
6. Whether the hazard-polish branch and Stage A are merged before or after this branch.
