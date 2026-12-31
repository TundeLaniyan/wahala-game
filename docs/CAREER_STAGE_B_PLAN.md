# Career Stage B: Career XP and unlocks — implementation plan

Status: **design only. Nothing in this document is built, and no live multiplayer code was changed.** It follows
`CAREER_ARSENAL_PROGRESSION.md` (the Stage A design note) and replaces its section 8 sketch with a plan grounded in the code
that exists on 2026-12-17. File and line references are to the `claude/wahala-career-arsenal-v1` tree (`25cc61c4`) unless a
line says "beta lineage", which means `origin/claude/wahala-mac-first-test-v1` (`364f1a46`, read with `git show`, not
checked out, not touched).

Product rules this plan must keep (from the founder brief):

* More tactical **choices**, never permanent competitive **superiority**. Level, mastery and money buy no damage, speed,
  armour, range, fuse, capacity or any other number the simulation reads.
* The three fighters stay the launch archetypes. The starter generator stays competitively viable and is always owned.
* The experimental generators (Quick-Fuse, Wide-Area) are **not approved for online** and are not unlocks.
* Campaign upgrades (`CampaignSave.upgrades`) never reach multiplayer.
* Paid cosmetics change appearance only. No shop and no payment provider are built in Stage B.

---

## 1. What exists today (verified in the code)

| Area | State | Where |
| --- | --- | --- |
| Online match authority | **Implemented.** The server runs the real sim (`createGame`/`tick`/`createBot`), picks the seed, builds the result itself, accepts only input, ping, resync, ready and host-only start/rematch/settings. | `server/src/core/RumbleMatch.ts:1-12,224,523-558`; `server/src/rooms/RumbleRoom.ts:342-422`; `src/net/publicState.ts:16` (`SECRET_KEYS`) |
| Result content | **Implemented.** matchId, tick, winner, `stateHash`, per seat name/isBot/team/placement/kills/deaths/assists, and for human seats the bot-time split (`botKills`, `autopilotSeconds`, `absentSeconds`, `controlledByBotAtEnd`). Personal numbers count human-controlled ticks only. | `src/net/protocol.ts:145-186`; `RumbleMatch.attributeStats` `:468-495` |
| Result persistence | **Missing.** Results are broadcast and kept in RAM for ~10 minutes. | `RumbleRoom.finishMatch` `:629-641`, `RESULTS_LINGER_MS` `:68` |
| Player identity on the match server | **Missing.** `onAuth(_token, options)` ignores the token; the only per-player id is the room's `sessionId`; `gid` is an in-memory rate-limit key. | `RumbleRoom.ts:153`; `src/net/client/connection.ts:40-52`; `server/src/core/guard.ts:214` |
| Accounts, sessions, tickets, Postgres, entitlements | **Exist only on the beta lineage**, not in this tree: `players` (guest/registered, immutable uuid), `profiles`, `identity_links`, `sessions`, `matches`, `match_participants`, `catalog_items` (CHECK `affects_gameplay = false`), `orders`, `test_sessions`; Ed25519 120 s match tickets; HMAC-signed `started`/`finished` reports. | beta lineage `player-platform/migrations/0001..0007`, `player-platform/src/{handoff,matches,commerce}/`, `server/src/core/platform.ts` |
| Source of a match (public / private / test / simulated) | **Missing everywhere.** The beta `finished` report carries no source; `matches` has no source column; `test_sessions` is keyed by room code (a fragile join). | beta lineage `0004_matches.sql`, `0007_test_sessions.sql`, `RumbleRoom.reportToPlatform` |
| `ProgressionProfile` (xp, level, rank, `unlocked`) | **Placeholder.** A local, hand-editable JSON in `wahala.progression.v1`; written only by the mock online path, not by ordinary play; "PLACEHOLDER TUNING" tables (20 xp per match, +50 win, 8/kill, 4/assist, halved against all bots). | `src/progression/{types,reducers,tables,persist}.ts`; `docs/PROGRESSION.md`; `src/online/mock/progress.ts:24-37` |
| Mastery | **Missing.** Design only. | `CAREER_ARSENAL_PROGRESSION.md` section 4 |
| Cosmetic catalogue / ownership | **Placeholder.** 23 fictional items, ownership computed from the local profile, nothing renders it. | `src/cosmetics/catalogue.ts:262-278` |
| Campaign progression | **Implemented, local.** `CampaignSave` v2 with rewards, unlocks, upgrades (Generator Parts, capacity/range levels) in `wahala.campaign.v1`; upgrades apply to campaign missions only (`PlayerSetup.loadoutBonus` is ignored unless the match is a mission). | `src/campaign/types.ts:346-384`; `src/sim/types.ts:846-851` |
| Kill-streak rewards | **Implemented, in match only.** 3 kills QUICK HANDS, 5 VEHICLE GENERATOR, 7 GLOBAL KNOCKDOWN, earned per life, lost on death; no per-match log reaches a result. | `src/sim/config.ts:2420-2429`; `src/sim/systems/streaks.ts` |
| Fighter selection online | **Implemented.** `characterId` is sent once at join/create and checked against the 3 ids; an unknown id silently becomes the first. No mid-lobby change message and no entitlement check (all three are free). | `server/src/core/options.ts:281-284`; `src/sim/data/characters.ts:41` |
| Stage A loadouts | **Implemented, local only.** Four slots in `wahala.loadouts.v1`; the file header already says a real inventory must be server-held and never read from this record. | `src/app/loadouts.ts:9-12,17-18,36-45` |
| Loadout / arsenal on the wire | **None, and pinned.** | `tests/arsenal-online-isolation.test.ts` (5 tests) |
| Beta / test-room identification | **None in this tree.** Usable signals today: per-seat `isBot`, room privacy, count of human seats. | `RumbleRoom.ts:99-107,180-186,718` |
| Replay / re-verification of a server match | **Missing for the real server.** The sim is deterministic and the server hashes state, but it stores no seed and no input log; replay exists only in the mock. | `src/online/mock/match.ts:41,251-252,383`; `RumbleMatch.flush` `:499-519` |
| Hosting | **Designed, not provisioned.** Dockerfile + nginx edge compose exist for the stateless match server; no database anywhere; costs in `docs/ops/HOSTING_COSTS.md` are unverified estimates. | `ops/docker/Dockerfile`, `ops/compose/compose.edge.yml`, `docs/ops/HOSTING_ARCHITECTURE.md` |

Pins that Stage B must change **deliberately, in the same commits as the code that needs them** (never loosen silently):
`server/test/requirements.test.ts:180-268` (no fs/db/account import in `server/src`, no reward words on the wire, `ResultsMsg`
keys listed verbatim) and `tests/arsenal-online-isolation.test.ts` (no equipment word anywhere in `src/net`, `src/online`,
`server/src`).

---

## 2. Rules turned into constraints that fail a build

| # | Rule | Enforced by |
| --- | --- | --- |
| R1 | No competitive number depends on career state. | The only career data allowed in a match is a validated **equipment id** inside `PlayerSetup`; the sim never receives level, XP, mastery or ownership. Test: the same seed, arena and seats with a level-1 and a level-100 profile give byte-identical `canonicalHash` over a full match (extends `tests/core.test.ts` style). |
| R2 | Equipment is a sidegrade. | An `equipment_catalog` row needs `approved_online = true`, set only by a migration that cites a balance record; a script (`scripts/equipment-balance.ts`, from `scripts/arsenal-balance.ts`) must show each item inside a win-share band (proposal: 25% ± 3 points over 4-seat mixed lobbies with a confidence interval) before that migration is accepted. Wide-Area (19.2% in `docs/CAREER_ARSENAL_BALANCE.md`) and Quick-Fuse (23.6%) do **not** pass that band today, so **no experimental generator ships**. |
| R3 | The starter is always owned and viable. | `default_owned = true` rows cannot be deleted or revoked (DB trigger); a test asserts a profile with no grants can fill every slot; the balance script keeps Standard in the reference position. |
| R4 | Nothing sold changes a rule. | Reuse beta `catalog_items.affects_gameplay = false` CHECK. Add `equipment_catalog.purchasable boolean NOT NULL DEFAULT false CHECK (purchasable = false)`: equipment can be earned, never bought. Cosmetics and equipment are different tables so a price row cannot reference equipment (FK to `catalog_items` only). |
| R5 | Campaign never reaches online. | Career grants are keyed by `source_kind` (`match` / `mastery`), never `campaign`. `loadoutBonus` stays ignored unless `mission`. Test: `startRemote` and the ticket path have no reference to `upgrades`/`loadoutBonus` (extend the isolation test). |
| R6 | Test and simulated matches earn nothing. | Section 7: signed `source`, DB `CHECK`, reducer refusal and a "test cannot create a reward row" test at both layers. |
| R7 | The client is never trusted. | XP, mastery, ownership and loadout validity are computed server-side from server-held rows; the client displays them. The local `wahala.progression.v1` and `wahala.loadouts.v1` are never imported into server records (they may be offered as draft names, see 6.4). |
| R8 | Online results stay free of reward fields on the **match server**. | The match server keeps sending only facts (placement, kills...). Rewards are computed by the platform from the signed report, so `requirements.test.ts` "no reward words on the wire" keeps its meaning. |

---

## 3. Architecture decision

**Recommended: career state lives in the player platform (Postgres), computed from the match server's signed `finished`
report. The match server stays stateless and only gains (a) a signed `source` field and (b) the ability to accept a
platform-validated equipment id in a ticket.**

Why not the other shapes:

* **Persist inside the match server** (SQLite/Postgres in `server/`): contradicts the stateless design recorded in
  `docs/ops/HOSTING_ARCHITECTURE.md` ("no database ... a restart ends matches"), makes every game-server deploy a data
  migration, mixes untrusted-load hot path with money-adjacent records, and the match server has no identity.
* **Client-submitted results/XP**: R7 forbids it; the client cannot be trusted with anything that unlocks.
* **Keep local-only progression**: it is hand-editable (`persist.ts` "repaired, not signed"), so it can never gate anything
  that matters in multiplayer. It stays as an offline convenience with no online meaning.

Hard dependency: the platform exists only on `origin/claude/wahala-player-platform-v1` and descendants (beta lineage).
Stage B cannot ship until that lineage is merged by whoever owns it. **This plan does not touch it.** To avoid being blocked,
Milestone 0 is a pure, I/O-free module that both the platform and the tests import (the same pattern the server uses for
`matchResultFrom`).

Components and owners of change:

```
 client (src/)            match server (server/)             platform (player-platform/, beta lineage)
 ───────────────          ─────────────────────             ───────────────────────────────────────
 sign in / guest   ───►   (unchanged)                        identity, sessions, tickets (exists)
 edit loadouts     ───────────────────────────────────────►  loadouts API + validation  (NEW)
 join with ticket  ───►   verify ticket, read claims        ◄ ticket now carries equipment ids (NEW)
 play              ───►   sim + results (exists)
                          reportToPlatform(finished+source) ► matches.source + career reducer (NEW)
 results screen   ◄───────────────────────────────────────  GET /career/matches/:id summary (NEW)
```

---

## 4. Data model (platform migrations after `0007_test_sessions.sql`)

All tables follow the platform's existing conventions: uuid player id, `timestamptz`, CHECKs for the rules, append-only
history, idempotency keys.

```sql
-- 0008_match_source.sql  (milestone M1: the gate everything else depends on)
ALTER TABLE matches ADD COLUMN source text;
UPDATE matches SET source = 'unknown' WHERE source IS NULL;          -- legacy rows can never earn
ALTER TABLE matches ALTER COLUMN source SET NOT NULL;
ALTER TABLE matches ADD CONSTRAINT matches_source_chk
  CHECK (source IN ('public','private','test','simulated','unknown'));
ALTER TABLE matches ADD COLUMN human_seats int, ADD COLUMN verified_humans int;   -- from the signed report

-- 0009_career_xp.sql
CREATE TABLE career_profiles (
  player_id      uuid PRIMARY KEY REFERENCES players (id),
  xp_total       bigint NOT NULL DEFAULT 0 CHECK (xp_total >= 0),
  level          int    NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 100),   -- derived from xp_total, cached
  curve_version  int    NOT NULL,
  updated_at     timestamptz NOT NULL
);
CREATE TABLE xp_ledger (                      -- append-only; the truth. career_profiles is a cache of SUM(amount)
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id    uuid NOT NULL REFERENCES players (id),
  match_id     text NOT NULL REFERENCES matches (id),
  match_source text NOT NULL CHECK (match_source IN ('public','private')),   -- a test/simulated/unknown row CANNOT exist
  reason       text NOT NULL CHECK (reason IN ('participation','placement','kills','assists')),
  fighter      text NOT NULL,
  amount       int  NOT NULL CHECK (amount > 0),
  rules_version int NOT NULL,
  created_at   timestamptz NOT NULL,
  UNIQUE (player_id, match_id, reason)         -- idempotency: replaying a report never pays twice
);
CREATE TABLE career_match_summaries (          -- what the results screen shows; one row per (player, match)
  player_id uuid NOT NULL REFERENCES players (id),
  match_id  text NOT NULL REFERENCES matches (id),
  eligible  boolean NOT NULL,
  denied_reason text CHECK (denied_reason IS NULL OR denied_reason IN
    ('source','too_few_humans','bot_controlled','too_short','daily_cap','duplicate','suspended')),
  xp_awarded int NOT NULL DEFAULT 0,
  level_before int NOT NULL, level_after int NOT NULL,
  PRIMARY KEY (player_id, match_id)
);

-- 0010_mastery.sql
CREATE TABLE fighter_mastery (
  player_id uuid NOT NULL REFERENCES players (id),
  fighter   text NOT NULL CHECK (fighter IN ('streetBaller','lekkiBoy','campusQueen')),
  mastery_xp bigint NOT NULL DEFAULT 0 CHECK (mastery_xp >= 0),
  rank int NOT NULL DEFAULT 0 CHECK (rank BETWEEN 0 AND 20),
  PRIMARY KEY (player_id, fighter)
);                                             -- fed by the same xp_ledger rows; rewards are cosmetic titles/banners/looks only

-- 0011_equipment_and_loadouts.sql
CREATE TABLE equipment_catalog (               -- static data, shipped by migration, never edited at runtime
  id            text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9._-]{2,63}$'),
  slot          text NOT NULL CHECK (slot IN ('generator','secondary')),
  name          text NOT NULL,
  default_owned boolean NOT NULL DEFAULT false,
  unlock_rule   jsonb,                         -- e.g. {"kind":"level","value":5} or {"kind":"mastery","fighter":"lekkiBoy","rank":3}
  approved_online boolean NOT NULL DEFAULT false,   -- true only via a migration citing a balance record (R2)
  balance_ref   text,                          -- docs/evidence/... path of the win-share run
  purchasable   boolean NOT NULL DEFAULT false CHECK (purchasable = false),   -- R4
  CHECK (approved_online = false OR balance_ref IS NOT NULL),
  CHECK (default_owned = false OR approved_online = true)
);
CREATE TABLE equipment_grants (                -- ownership; the only source of truth for "can use this"
  player_id uuid NOT NULL REFERENCES players (id),
  item_id   text NOT NULL REFERENCES equipment_catalog (id),
  cause     text NOT NULL CHECK (cause IN ('level','mastery','event')),
  cause_ref text NOT NULL,                     -- e.g. the xp_ledger id or "level:5"; makes grants idempotent
  granted_at timestamptz NOT NULL,
  PRIMARY KEY (player_id, item_id)
);
CREATE TABLE player_loadouts (                 -- four named slots per account (Stage A shape, server-held)
  player_id uuid NOT NULL REFERENCES players (id),
  slot      int  NOT NULL CHECK (slot BETWEEN 1 AND 4),
  name      text NOT NULL CHECK (length(name) BETWEEN 1 AND 16),
  fighter   text NOT NULL CHECK (fighter IN ('streetBaller','lekkiBoy','campusQueen')),
  generator text NOT NULL REFERENCES equipment_catalog (id),
  secondary text NOT NULL REFERENCES equipment_catalog (id),
  look      text NOT NULL DEFAULT 'default',   -- cosmetic id, validated against catalog_items entitlements
  version   int  NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (player_id, slot)
);
-- a loadout may only reference items the player owns; enforced in the service AND by a trigger that re-checks equipment_grants.
```

Note `equipment_catalog` at launch holds only the starter items (`gen.standard`, `sec.fighterMelee`), both `default_owned`
and `approved_online`. **Stage B ships with zero non-default equipment.** The unlock machinery is built and tested against
fixture rows; real items arrive only after the balance gate in R2 passes. That is what keeps "unlocks are choices, not power"
true on day one.

---

## 5. Service surface and validation rules

Platform, signed service-to-service (existing `serviceAuth`, HMAC, replay-safe) — **called by the match server only**:

* `POST /internal/v1/matches/finished` (exists on the beta lineage) gains required fields `source` (`public`|`private`|`test`|`simulated`), `humanSeats`, `verifiedHumans`, `rulesHash`. Missing or unknown source is stored as `unknown` and never earns.
* The reducer runs in the same transaction as the match insert; `UNIQUE (match_id)` on `matches.id` plus `UNIQUE (player_id, match_id, reason)` make a replayed or duplicated report a no-op.

Platform, player-facing (existing session auth, rate limited):

* `GET /v1/career/me` → level, xp_total, xp to next, mastery per fighter, owned equipment ids.
* `GET /v1/career/matches/:matchId` → the player's own `career_match_summaries` row (404 for anyone else's).
* `GET /v1/loadouts` / `PUT /v1/loadouts/:slot` (name 1-16 chars NFKC-checked with the existing nickname rules; fighter in the 3 ids; generator/secondary must be owned **and** `approved_online`; `If-Match: version` for optimistic concurrency). A rejected `PUT` returns the exact failing field; nothing is "repaired silently" server-side (the local Stage A file repairs, the server refuses).
* `POST /v1/match-ticket` (exists) now embeds the **active** loadout: the server re-validates ownership at mint time and puts `fighter`, `generator`, `secondary` into the signed claims. The match server uses only those claims; it still ignores any client-supplied equipment option (`parseJoinOptions` keeps dropping unknown keys).

Match server (minimal changes):

1. Add `source` to `reportToPlatform` payloads. Source is **decided by the server process, not by the client**: `private` when the room was created with `private`, `public` for quick play, `test`/`simulated` when `attachTestSession` / the founder's control-centre created the room, `simulated` also when `RuntimeConfig.fast` or a bot-only fill. Default if anything is unclear: `test`.
2. `PlayerSetup` gains `equipment?: {generator: string; secondary: string}` populated only from verified ticket claims, mapped through one table `EQUIPMENT_TO_SIM` that today contains only `gen.standard`.
3. `arsenalAllowed` becomes online-aware (`GameState.online` flag or a `setup.arsenalAllowed` parameter) so "the isolation test is the only thing keeping it out" stops being true. Amend `tests/arsenal-online-isolation.test.ts` from "no equipment word in server code" to "the server applies equipment only through `EQUIPMENT_TO_SIM`, whose values are exactly the `approved_online` rows".

Validation rules that apply everywhere (service and tests): ids match `^[a-z0-9][a-z0-9._-]{2,63}$`; unknown fighter/item → 422 with the field name; slot outside 1-4 → 422; body ≤ 2 KiB; per-player write rate limit; every mutation writes an `audit` row (the platform already has `audit.ts`).

---

## 6. XP, mastery, unlocks and the loadouts in detail

### 6.1 XP rule (founder numbers pending)

Awarded **once per (player, match)**, only if the match passes every eligibility gate in 6.2. Placeholder numbers (keep the
existing `src/progression/tables.ts` shape, but computed server-side from `placement`/`kills`/`assists` in the signed report):
participation 20, placement 10/6/3 for top 3, kills 4 each capped at 8 per match, assists 2 each capped at 6, **no win bonus
larger than participation** (so winning is rewarded but does not snowball), level n needs a flat-ish curve (the placeholder
`100(n-1)+25(n-1)(n-2)` is steep; a founder decision). All constants live in one versioned table (`rules_version`) so a
change never re-prices history. **Level never changes any match rule (R1).**

### 6.2 Eligibility gates (anti-farm)

A participant earns only if all of:

1. `matches.source IN ('public','private')` (R6) and the player is a verified account (guest accounts qualify, see 6.6).
2. `verifiedHumans >= 3` for `public` and `>= 2` for `private`, counting only seats with `isBot = false` **and**
   `controlledByBotAtEnd = false` **and** `absentSeconds` below 50% of the match. This kills the documented farm vector
   (a public room starts 30 s after one human joins with 31 bots, `PUBLIC_WAIT_SECONDS = 30`, decision PIS1).
3. The player was human-controlled for at least 40% of the match and at least 45 s (`autopilotSeconds`, `absentSeconds`
   exist in the result for exactly this).
4. Duplicate protection: `UNIQUE (player_id, match_id, reason)`, and `matches.id` is the server's id
   (`<ROOM>-<n>` plus nonce on the beta lineage), so a repeated report is idempotent.
5. Anti-grind caps, all in the reducer and all visible in `denied_reason = 'daily_cap'`: XP from `public` matches
   diminishes after 20 matches per rolling 24 h (100% then 50% then 0% after 40); a pair of accounts that appears together in
   more than N private matches per day is flagged, not punished (collusion analysis exists on the beta lineage as
   `PLATFORM_COLLUSION_ANALYSIS`; the reducer only needs `(a, b, count)` queries).
6. A `suspended` account earns nothing and keeps history.

Kills are not paid per kill beyond the cap because the server already refuses to count replacement-bot kills toward a
human (`attributeStats`); a player who leaves and lets a bot play earns nothing for the bot's time.

### 6.3 Fighter mastery

Mastery XP = the same eligible ledger rows, credited to the fighter used in that match (`xp_ledger.fighter`). Ranks 0-20 on
a slower curve. Rewards are **cosmetic only** (title, banner, fighter look) plus eligibility for *tactical* equipment on that
fighter later (R2 permitting). No mastery rank changes a number. Playing a fighter in a rated-ineligible match gives no
mastery.

### 6.4 Equipment ownership and unlocks

Ownership is rows in `equipment_grants`, granted by the reducer in the same transaction as the XP that crossed the
threshold (`cause_ref` = the ledger id, so a grant is idempotent). The client shows locked items with their rule and a
preview but **cannot** equip them (the `PUT /v1/loadouts` check). Content rule: an unlock must be a **different choice with a
trade-off**, never a strictly better version. Candidate classes that already exist in the code: generator variants (the
Stage A arsenal, after R2), a secondary slot (currently fixed `fighterMelee`), kill-streak reward preference (the 3/5/7
rewards today are fixed in `config.streaks.loadout`; letting a player pick which of the three reward kinds they prefer is a
future tactical choice, needs its own balance pass). The four loadout **slots** themselves are free for everyone (Stage A
already gives four; gating slots would be convenience-for-money creep).

### 6.5 Four named loadouts tied to the account

`player_loadouts` is the server copy of Stage A's `LoadoutBook`. Client behaviour:

* Signed in: the Fighter & Loadout screen reads `GET /v1/loadouts` and writes `PUT`; `wahala.loadouts.v1` becomes an
  offline cache and the working draft only. Stage A's `repair` logic stays for the cache; the server never trusts it.
* First sign-in with an existing local book: offer one "Copy my local loadouts" action that sends **names and fighters
  only** to `PUT /v1/loadouts/:slot`. The local `generator` value is ignored (forced to the starter) because experimental
  generators are not online-approved and local ownership is meaningless.
* Offline / guest-without-platform: unchanged Stage A behaviour, local only.

### 6.6 Guests and cross-device persistence

The platform already models `players.kind IN ('guest','registered')` with an immutable uuid and an `upgraded_at` on
upgrade (`0001_identity.sql`), refresh-token sessions, and `identity_links` (google/apple/mock). Policy:

* A guest is a real player row: career, mastery, equipment and loadouts persist for that uuid on that device (the refresh
  token lives in the client; losing it loses the guest, which the sign-in screen says plainly).
* Upgrading a guest to registered **keeps the uuid**, so all career rows move with it with no data copy.
* Cross-device = sign in with the linked provider on the second device; the same uuid, the same rows. There is no merging of
  two different accounts in Stage B (a rare, abusable operation; deferred to support tooling).
* Local `wahala.progression.v1` is never imported (R7).

### 6.7 Post-match summary

The server computes it (6.2 outcome included) and the results screen asks `GET /v1/career/matches/:matchId` shortly after
`MSG.results`: shows `+xp`, level up, mastery rank, newly owned items, or the plain reason XP was not awarded ("This match had
too few real players"). Offline and test matches show nothing about XP. Because the report is asynchronous the screen shows
"Calculating..." for up to a few seconds and degrades to "Career update unavailable" without blocking play.

### 6.8 Future cosmetic purchases and entitlements

Out of scope to build; the design only has to not close the door:

* The beta lineage already has `catalog_items` (`affects_gameplay = false` CHECK), `orders` (idempotency keys, one open order
  per player per item) and a sandbox-only provider. Stage B adds **nothing** to those tables.
* A future purchase flow ends in an `entitlements` row written server-side after the **store's** receipt is verified
  (Apple/Google server APIs), never from a client claim. `look` in `player_loadouts` is validated against entitlements at
  `PUT` and again at ticket mint.
* Renderer work (`src/cosmetics` is data only and nothing draws it) is a prerequisite and is cosmetic-only by construction:
  the same `FighterIdentity` path (`src/assets/fighterIdentity.ts`) that already keeps 32 seats visually distinct.
* Because competitive equipment is `purchasable = false` by schema (R4), no purchase can ever deliver a gameplay item.

---

## 7. Blocking beta, test and simulated matches from real progression

The beta lineage's own docs record the gap: the `finished` report has no source, `matches` has no source column, and
`test_sessions` joins by room code. The fix is layered so any one layer failing still protects the ledger:

1. **Source is stamped by the match server process** (section 5): it knows if a room came from the founder's control centre
   (`attachTestSession`), a private room, quick play, `RUMBLE_TEST_FAST`, or a bot-only fill. Unknown => `test`.
2. **The report is signed** (HMAC, existing `PlatformLink.report`); the platform refuses an unsigned or replayed report, so a
   client cannot invent `source: 'public'`.
3. **`matches.source` is NOT NULL with a CHECK**; legacy rows are `unknown`.
4. **The reducer refuses** any source other than `public`/`private` and records `denied_reason = 'source'`.
5. **The ledger itself refuses**: `xp_ledger.match_source CHECK IN ('public','private')`. A buggy reducer cannot write a
   test row because the database rejects it.
6. **Tests**: (a) unit: every non-earning source yields zero ledger rows; (b) integration: replay a `finished` report with
   `source: 'test'` and again with a missing source, assert no `xp_ledger`, `fighter_mastery` or `equipment_grants` row and a
   `career_match_summaries` row with `eligible = false`; (c) a property test over random reports asserting `SUM(amount)` equals
   the reducer's pure output.
7. **Bots as a signal, not a source**: 6.2's `verifiedHumans` gate covers the case where a real public room is mostly bots.

The founder's internal beta stays fully testable: `test` matches run the whole reducer in "dry run" and return what *would*
have been awarded (`eligible=false, dry_run_xp=N`) so the pipeline can be validated end to end without paying anything.

---

## 8. Files to change, by milestone

| Area | Files |
| --- | --- |
| Pure career rules (M0) | new `src/career/{types,rules,eligibility,curve}.ts`; keep `src/progression` untouched at first; tests `tests/career/*.test.ts` |
| Match server (M1, M5) | `server/src/rooms/RumbleRoom.ts` (source stamp, `reportToPlatform`), `server/src/core/platform.ts` (payload type), `server/src/core/RumbleMatch.ts` (`PlayerSetup.equipment` mapping), `server/src/core/options.ts` (keep unknown-key drop), `src/net/protocol.ts` (ticket claim types only; `ResultsMsg` unchanged), `server/test/requirements.test.ts` (amend pins deliberately), `tests/arsenal-online-isolation.test.ts` (amend as in section 5) |
| Platform (M1-M5, beta lineage) | `player-platform/migrations/0008..0011`, new `src/career/{service,reducer}.ts`, `src/routes/career.ts`, `src/routes/loadouts.ts`, `src/matches/service.ts` (call reducer), `src/handoff/signer.ts` (ticket claims) |
| Client (M3-M6) | `src/app/loadouts.ts` (server-backed mode), `src/app/loadoutActions.ts`, `src/ui/menu/LoadoutPanel.tsx`, a new `src/ui/online/rumble/CareerSummary.tsx` in the results screen, `src/online/server/{adapter,http}.ts` (career + loadout calls), `src/app/rumbleOnlineSession.ts` |
| Docs | `docs/DECISIONS.md` (CB1-CB8 proposed below), `docs/PROGRESSION.md` (mark local profile offline-only), `docs/ops/HOSTING_ARCHITECTURE.md` (add the platform + Postgres), `docs/IMPLEMENTATION_STATUS.md` |

---

## 9. Milestones

**M0 - Pure career rules (no infrastructure, 3-4 days).** `src/career/`: XP rule, eligibility gates, curve, mastery, grant
rules as pure functions over a `FinishedReport` type; exhaustive unit and property tests (idempotent replay, monotone level,
source refusal, bot-farm refusal, cap behaviour). Exit: all gates of 6.2 covered by named tests. Runs in root vitest, so CI
already protects it.

**M1 - Source flag end to end (the smallest *useful* slice, 3-5 days).** Match server stamps `source`; platform stores it
(`0008`), refuses unknown; no XP yet. Exit: a test-session match and a private match produce different stored sources; the
"test cannot reach a reward path" test exists (and fails if the CHECK is dropped). This is useful on its own because it makes
the already-running beta data trustworthy.

**M2 - Server XP ledger and summary (1 week).** `0009`, reducer, `GET /career/me`, `GET /career/matches/:id`. Exit: replayed
reports pay once; all `denied_reason` paths covered by integration tests against PGlite (`player-platform/src/db/pglite.ts`
already exists for tests).

**M3 - Results screen shows career (3-4 days).** `CareerSummary` in the online results; "Calculating..." and failure states;
no gameplay effect. Browser test with the real server + platform harness (`scripts/online-e2e.mjs` pattern).

**M4 - Mastery (3 days).** `0010`; cosmetic rewards only; UI badge on the fighter card.

**M5 - Server loadouts and equipment machinery (1-1.5 weeks).** `0011`, loadout API, ticket claims, match-server mapping with
only starter items; client reads/writes server loadouts; local book becomes a cache. Exit: R1 byte-identity test and R3 starter
viability test pass; equipment grants work against **fixture** items in tests only.

**M6 - First real unlock (gated on the founder).** Only if a candidate passes the R2 balance band in
`scripts/equipment-balance.ts` and the founder approves, ship it as a migration with `balance_ref`. If none passes, Stage B is
complete with cosmetics/mastery only, which is a valid outcome of "choices, not power".

**M7 - Hardening (3-4 days).** Rate limits, audit rows, a DB-restore drill, privacy/deletion (tombstone keeps history, XP
rows keep `player_id` with SET NULL like `match_participants`), the "level 1 vs level 100" nightly determinism check.

Totals: M0-M5 are about 4-5 engineer-weeks if the platform is already merged; add the platform merge and hosting work below
if it is not.

---

## 10. Tests required

Unit (root vitest, `tests/career/`): XP arithmetic per reason and cap; level curve monotone and bounded; eligibility matrix
(source x verified humans x human-time x duplicate x daily cap x suspended); idempotent replay (apply the same report 5 times,
same totals); mastery credited to the played fighter only; grant idempotence; the `FinishedReport` parser rejects extra,
missing and oversize fields (mirror the existing `ResultsMsg` exact-keys test).

Integration (platform, PGlite): schema CHECKs actually reject a `test` ledger row, a purchasable equipment row, a loadout
referencing an unowned item, a `default_owned` row that is not approved; concurrent duplicate reports; legacy `unknown`
matches never earn; account deletion keeps match rows and removes identity.

Match-server (`server/test`, real sockets, CI job `server`): a `test`-created room reports `source: 'test'`; a ticket's
equipment claim is the only thing that reaches `PlayerSetup`; a join option named `generator` or `equipment` is ignored; the
results payload still has exactly the pinned keys; `requirements.test.ts` amended to allow only the platform report module.

Determinism (root): level 1 vs level 100 and starter vs every `approved_online` item produce valid, equal-length matches; with
only starter items the canonical hash is identical (R1). `tests/arsenal-online-isolation.test.ts` amended, not removed.

Browser (Playwright, optional online job today, make it part of the gate once M3 lands): sign in as guest, finish a short
private match, see `+XP`; finish a `test` match, see no XP; switch device profile (new context + provider link), see the same
level and loadouts; edit a loadout offline then online and see the server copy win.

---

## 11. Infrastructure and cost implications

* A **Postgres** database and the **player-platform** service must be hosted; today neither exists. Estimates only (the cost
  docs state no figure was read from a primary price page): a small managed Postgres plus one platform container is roughly
  $15-40 per month on top of the match server's $24-90 per month soft-launch estimate in `docs/ops/HOSTING_COSTS.md`.
  Verify with real quotes before committing.
* Data volume is small: one `matches` row, up to 32 `match_participants`, up to four `xp_ledger` rows per human per match.
  A million matches is on the order of single-digit GB. Backups (daily snapshot plus point-in-time recovery) become a real
  requirement the moment XP exists, which the stateless server never had.
* Latency: results reach the platform asynchronously; the match server must never block a tick or the results broadcast on the
  platform (existing `PlatformLink.report` is fire-and-retry; keep that).
* New secrets: platform signing key (exists), service HMAC secret (exists), database URL; handled by the existing
  `docs/ops/SECRETS.md` pattern. The GitHub Pages build still contains no online code (`scripts/check-static-build.mjs`);
  career UI must stay behind the same compile-time gate.
* The `online-e2e` CI job is optional today; once XP exists it should join the gate or progression regressions can merge
  unseen.

---

## 12. Founder decisions and technical blockers

Decisions needed (none is made here):

1. XP numbers and the level curve (the placeholders are not tuned; no curve is "set").
2. Counts: minimum verified humans per source (proposed 3 public / 2 private) and the daily cap shape.
3. Whether replacement-bot time counts and whether leaving forfeits (open since `docs/CITY_RUMBLE_ONLINE.md` section 8 and PIS7;
   the plan assumes: no credit for bot time, 40% human-control minimum).
4. Whether private matches earn XP at all (they are the easiest to farm with friends).
5. Whether any experimental generator is ever to be an unlock (it needs a balance pass first; none passes the proposed band).
6. Guest policy: can a guest earn career at all, or only registered accounts? (Plan assumes yes, uuid preserved on upgrade.)

Technical blockers (facts, no workarounds invented):

1. The platform (accounts, Postgres, tickets) is not in the production line; Stage B needs it merged. It belongs to the
   multiplayer beta lineage and was not modified here.
2. No `source` exists on any report or table (M1 fixes it).
3. The real match server keeps no input log and no stored seed, so a disputed result cannot be replayed; XP rests on the signed
   server report alone. (Mitigation if needed later: store seed + input log per match, which has a storage and privacy cost.)
4. `server/test/requirements.test.ts` and `tests/arsenal-online-isolation.test.ts` currently forbid exactly what Stage B needs;
   each amendment must be reviewed as a policy change, not a test tweak.
5. No renderer consumes `src/cosmetics`; cosmetic rewards cannot be visible until that exists.
6. `arsenalAllowed` is not online-aware (section 5, item 3).
7. No deployed backend, hostname, TLS or database exists; M2 onward needs hosting decisions.

Proposed decision records (to add to `docs/DECISIONS.md` when the founder approves): CB1 career state lives in the platform,
not the match server; CB2 the match server stamps and signs the match source and the platform refuses unknown sources;
CB3 XP is computed only from signed server reports; CB4 equipment is earned, never sold, and needs a recorded balance band
before it is `approved_online`; CB5 level and mastery never enter the simulation; CB6 guests are real players and upgrades keep
the uuid; CB7 local progression and local loadout books never become server data; CB8 Stage B ships with starter equipment only
unless a candidate passes the balance gate.
