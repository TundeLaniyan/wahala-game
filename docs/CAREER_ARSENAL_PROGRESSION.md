# Career progression: next-stage design (DESIGN ONLY) — Career & Arsenal Stage A

_Nothing in this document is implemented. Stage A ships local loadouts and an experimental, local-only generator comparison; it has **no XP, no mastery, no unlocks, no inventory, no payments, no premium currency, no Battle Pass and no server-side progression.** This file is the practical plan for the next stage, written from an audit of production (`10d0b263`) and the multiplayer beta branch (`claude/wahala-mac-first-test-v1`, read only)._

## 1. What exists today (audit)

| Area | State | Where |
| --- | --- | --- |
| Local progression profile | XP, level (max 100), rank points, seasons, `unlocked` cosmetic ids, 20-match history; pure, idempotent `applyMatchResult`. **All tables are placeholders.** It never affects local play and is recorded only when an online surface (mock or server) is active. Fully editable in `localStorage` (repaired, not signed) | `src/progression/*`, `docs/PROGRESSION.md`, key `wahala.progression.v1` |
| Cosmetic catalogue | 24 fictional items, kinds `fighterSkin / vehicleCosmetic / finisher / emote / banner`, unlock rules (default / level / rank / wins / season / event / campaign). **Not rendered by the game.** Has its own `Loadout` type (equipped cosmetic ids) | `src/cosmetics/*` |
| Campaign upgrades ("Generator Parts") | Parts derived from best stars; levels bought are the only stored value (`CampaignSave.upgrades`, capacity and range, two levels each); applied to the human seat of field and boss missions only via `Player.loadoutBonus` | `src/campaign/upgrades.ts`, `src/sim/systems/loadout.ts` |
| Beta accounts / matches | `player-platform/` (identity, sessions, friends, parties, commerce, test sessions) and `server/` (Colyseus). Match results are reported **by the match server** (HMAC-signed) and stored per participant; **"No XP, rating, rank or reward column exists (tested)"**; reward policy is open (decision PIS7) | beta ref only |
| Commerce | Catalogue synced from `src/cosmetics`; `affects_gameplay = false` is a CHECK; `purchasable` defaults false; entitlements exist; sandbox provider only; the profile loadout is refused unless validated against entitlements | beta ref `docs/PLATFORM_COMMERCE.md` |
| Online validation | Clients send only input and room/ready messages; no loadout, generator, range or capacity field exists in any client message; the server builds the match from its own settings and seed | beta ref `server/src/core/options.ts`, `src/net/protocol.ts` |
| **Stage A loadouts** | Four named local slots in `wahala.loadouts.v1`: name, fighter, generator configuration, secondary (fixed), look (fixed). Local only | `src/app/loadouts.ts` |

**Not present anywhere:** mastery, an inventory, per-fighter stats, a gameplay-affecting loadout in non-campaign modes, a generator-skin cosmetic kind (the commerce catalogue has a `generator_skin` category but the game has no such asset).

## 2. Principles (keep from Stage A)

1. **No baseline power from level.** Level, mastery and purchases never change a number the simulation reads (fuse, range, capacity, speed, melee). Unlocks widen **choice** and **expression**, and every choice that touches a rule must be one a new player could be handed for free in a fair test and not dominate (the Stage A measurement protocol, `docs/CAREER_ARSENAL_BALANCE.md`).
2. **Server decides, client displays.** Anything that grants, spends or equips must be a server record; the local file is a cache and a draft.
3. **Cosmetics never change a rule, hitbox or readability.** A cosmetic cannot hide a blast lane, a warning or a fighter's silhouette class.
4. **Beta and test matches never award real progression** (section 7).

## 3. Career XP

- XP and level become server records computed by a **new module that reads the existing `matches` / `match_participants` rows** (the beta platform's own stated plan, decision PIS7). Inputs already exist: placement, kills, deaths, assists, human-controlled time, bot flags. `MatchResultInput.rated` and `vsBots` already exist in `src/progression/types.ts`.
- Level only gates **what you may select** (section 5), never power. Show level as identity and a roadmap, not as stats.
- Anti-farm: no XP for a match with no verified human opponent; diminishing XP for repeat private-room pairs (the platform collusion analysis, `docs/PLATFORM_COLLUSION_ANALYSIS.md`); idempotent on `matchId` (already the case).
- Replace the placeholder tables only after the founder sets the curve; keep them out of client code.

## 4. Fighter mastery

- One mastery track per **combat archetype** (Street Baller, Campus Queen, Lekki Boy): fed by credited eliminations, assists and clean matches **as that fighter** (the server already knows `characterId` from the join option).
- Mastery unlocks are **cosmetic and informational only**: looks for that archetype (the loadout `look` field is already reserved and separated from the archetype), emotes, a stats page. It must not unlock a stronger melee: the three attacks are tuned against each other (`tests/combat-attacks.test.ts`).
- Needs: a `fighter_mastery` table keyed by account and archetype, a server-side reducer, and the separation of "look" from "archetype" in the renderer (the Stage A data model keeps the field; the renderer work is the large cost).

## 5. Equipment unlocks and previews

- **Equipment** = a choice that changes a rule (a generator configuration, later a tactical item). Each must pass the balance protocol before it can be unlocked, and each is **offered at every level** once earned, with the same numbers for everyone.
- The Stage A generators (Quick-Fuse, Wide-Area) are **experiments, not unlocks**. If any graduates, it is added to `ARSENAL` with its measured numbers and a decision entry, and enters competitive play only by a ruleset decision, never by a client flag.
- **Unlock preview:** a locked item shows its real numbers (taken from the same data the game plays by, as `ui/menu/arsenalText.ts` does) and its unlock condition, with a "try in practice" option that uses the **local-only** path. Never show a locked item as selectable, never invent stats.
- **Entitlement check at the door:** the pre-match screen offers only what the account's server record contains; the match server re-validates it (section 6).

## 6. Inventory, pre-match entitlements and server-verified rewards

- **Inventory:** server table `inventory(account_id, item_id, source, granted_at, revoked_at)`, reusing the beta `entitlements` shape. Sources: `default`, `level`, `mastery`, `campaign`, `season`, `purchase`, `grant`. Local loadouts reference **item ids only**; a loadout slot is a draft until the server accepts it.
- **Loadouts online:** a server record per account (four slots), validated on save against the inventory. The beta profile already has a `loadout jsonb` guarded by `setLoadoutValidator` (currently refuses any non-empty loadout): wire that validator to the inventory instead of adding a second path.
- **Pre-match entitlement:** the ticket the platform signs for a match carries the **validated** loadout (fighter, equipment ids). The match server builds each seat's `Player` from the ticket, **never from a client message** (today no client message can carry one; keep it so). The client's loadout screen is only a request.
- **Rewards:** granted by a server job that reads the match server's own signed `finished` report (placement, kills, human-controlled time). Rewards are **idempotent per `matchId`**, and a reward grant writes an audit row. The client may display the result; it can never submit one (already true in the beta).
- **Offline play:** stays offline and unrewarded online. The local profile remains a local trophy case; it never syncs into the server record.

## 7. Beta and internal test matches must not award progression

Audit finding: the beta marks test rooms only inside the match server (`TestSession`, `_test`), and **the flag is not sent to the platform** (`reportToPlatform` has no test or source field; `matches` has no such column; the `test_sessions` join by room code is fragile). Required before any reward exists:

1. Add a signed `source` (`public | private | test | simulated`) to the server's `started` / `finished` body and a non-null `matches.source` column.
2. The progression module **refuses every source except `public` (and, by a later decision, ranked)**; private rooms with friends and all `test` / `simulated` matches grant nothing.
3. A database `CHECK` or reducer guard plus a test: "a `test` match cannot create a reward row", in the same style as the existing "no XP column" test.
4. Keep `RUMBLE_REQUIRE_TICKET` and the invite gate so a stray build cannot mint a public match.

## 8. Cosmetic purchases (later, after 3-7)

- Already designed in the beta: `affects_gameplay = false` CHECK, `purchasable` default false (earned items cannot be sold), adult-account rule, sandbox provider. Real prices, a real provider, refunds, age gates and tax belong to a separate decision with the founder; **none is started here**.
- Preconditions: a renderer that actually draws cosmetics (the catalogue is data only today), the look / archetype separation (section 4), and an item-review rule that no cosmetic reduces blast-lane or warning readability.
- Not planned: premium currencies, Battle Passes, loot boxes, any purchase that touches a rule.

## 9. Suggested order

1. `source` on match reports + the "test grants nothing" guard (section 7).
2. Server inventory + the four-slot server loadout validated against it (sections 5-6); keep one item: the standard generator and the three fighters.
3. Career XP reducer over existing match rows (section 3).
4. Mastery for looks, once the renderer can draw a look (section 4).
5. Only then, a graduated equipment experiment through the balance protocol, and cosmetic purchases.
