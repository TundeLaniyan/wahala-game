# Team-combat experiment: melee recovery A / B / C, Squad Skirmish, Hold the Junction

Branch `claude/wahala-team-combat-experiment-v1` (from the beta tip `364f1a4`). Decisions TC1-TC8 in `docs/DECISIONS.md`.
Measurements (generated, reproducible): `docs/TEAM_COMBAT_MEASUREMENTS.md` (`npm run team-combat -- --matches 6`).
Phone screenshots: `docs/screenshots/team-combat/`.

> **Round 1.** The A / B / C of this report are the *attacker-recovery* variants (now the profiles `recovery25` / `recovery40`, kept in the sim and reachable by name). Round 2, the founder's actual proposal, the **same-target lockout**, uses A / B / C for new profiles: `docs/TEAM_LOCKOUT_EXPERIMENT.md`. `npm run team-combat` still reproduces round 1.
 **Experimental and local: not merged, not deployed, the shipped 16 v 16
and the 32-fighter Free-for-All are unchanged until a human has played the alternatives.**

## 1. What was asked, in one paragraph
The 16 v 16 Team Rumble feels crowded (teammates fill the board), rivals and allies are hard to tell apart, and a teammate's
generator plus a follow-up punch rarely eliminates anybody. The founder's hypothesis: the delay between one melee attack and
the next (its *recovery*) is too long. This branch tests that hypothesis with evidence before anything is changed for real.

## 2. The real combat timings (shipped game; ticks at 60 per second)

| fighter | startup | whiff recovery | recovery after a HIT | per-target lockout | daze | daze immunity after | displacement |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Street Baller, Punch | 4 (0.07 s) | 12 (0.20 s) | **60 (1.0 s)** | **180 (3.0 s)** | 30 | 60 | 0 |
| Lekki Boy, Daze Punch | 18 (0.30 s) | 30 (0.50 s) | **240 (4.0 s)** | **240 (4.0 s)** | 60 | 120 | 0 |
| Campus Queen, Shove | 12 (0.20 s) | 36 (0.60 s) | **120 (2.0 s)** | **180 (3.0 s)** | none | none | 2 tiles |

Three timers can stop a second attack (`src/sim/systems/skills.ts`):
1. **The attacker's own recovery** (`recover()` sets `skillReadyTick`); a different attack of the same loadout waits only the
   30-tick follow-up gap.
2. **The per-target lockout** (`meleeLock[victim]`): the same attacker cannot hit the same rival again for 3 s (Punch, Shove)
   or 4 s (Daze Punch).
3. **The victim's daze immunity** (`dazeImmuneUntil`): after a daze ends the rival cannot be dazed again for 1 s (Punch's
   half-second daze) or 2 s (Daze Punch).
There is no input buffering in the shipped game: a B press while any of these holds starts nothing and is thrown away.
Melee never hurts a teammate (`meleeTarget` filters teammates), and every attack is control only (no damage).

## 3. Root cause of the perceived delay (decision TC1)
It is **not** mainly the attacker's recovery. After a Punch hit the attacker is ready again in **1 s**; what the player sees
is that the same rival cannot be punched again for **3 s** (the per-target lockout), and a press in between is dropped. The
number the founder remembers, "about 3 s", is the lockout. Measured through the real simulation (profile A; ticks from the
start of one attack to the start of the next):

| attack | next attack at ANOTHER rival | at the SAME rival | after a miss |
| --- | --- | --- | --- |
| Punch | 64 | **184** (lockout binds) | 16 |
| Daze Punch | 258 | **258** (lockout binds) | 48 |
| Shove | 132 | n/a (the rival is carried 2 tiles out of reach) | 48 |

## 4. The three recovery configurations (switchable without rebuilding)
`skills.recoveryScale` (default 1) multiplies **only** the attacker's own hit and whiff recovery. A = 1.0, B = 0.75 (about
25% shorter), C = 0.6 (40% shorter). Startup, animation, reach, damage, generator damage and fuse, stagger / daze duration and
strength, the per-target lockout and every immunity are untouched; there is no conditional bonus (nothing depends on a nearby
generator). It is selected by `MatchSettings.combatProfile` (never by a client: decision TC7), chosen on the Test Lab card,
pre-selected by `?combat=A|B|C`, and **switched live from the pause menu** with no restart (`setCombatProfile`, tested).
The Combat Lab (which scales startup, recovery AND lockout) is switched off in these matches so the experiment has one variable.

Measured effect (the attacker presses B every tick; full tables in the measurements file):

| attack | other rival A / B / C | same rival A / B / C | after a miss A / B / C |
| --- | --- | --- | --- |
| Punch | 64 / 49 / 40 | 184 / 184 / 184 | 16 / 13 / 11 |
| Daze Punch | 258 / 198 / 162 | 258 / 258 / 258 | 48 / 41 / 36 |
| Shove | 132 / 102 / 84 | n/a | 48 / 39 / 34 |

**The recovery change is ineffective against the timer that matters for one rival.** A second attack at the same rival is
bound by the lockout, and a Daze chain by the daze immunity, in all three profiles. It does speed up an attacker among
several rivals: in 12 s against three rivals Daze Punch lands 3 hits in A, 4 in B, 5 in C and Shove 6, 7, 9; Punch stays at 4
hits per rival whatever the profile.

## 5. Cooperative generator combat (decisions TC2, TC3)
A scripted harness (`scripts/lib/teamCombat.ts`) puts a teammate's generator on a rival and lets supporters throw their legal
attacks, sweeping 31 start moments across the 3 s fuse, with a rival that reacts after 0.3, 1.0 or 1.8 s and walks the
shortest way out of the blast. Scenarios: generator alone; plus one support attack; plus repeated legal support attacks;
two and three supporters; all-Punch, all-Daze, all-Shove and a mixed team; ambush and chase geometry.

Findings (all numbers in the measurements file):
- **Kill share is identical in A, B and C in every scenario.** The recovery change does not make a coordinated generator kill
  more likely; it only makes the attacker faster against *other* rivals.
- A single generator never traps an alert rival (0 % kills at 0.3 s and 1.0 s reaction with up to two supporters); a rival that
  only reacts after 1.8 s is eliminated in 16 % of the Daze Punch start moments with one or two supporters (the daze holds it
  for 1 s of its walk), identically in A, B and C; one support
  attack is spent on a rival it cannot hit again for 3 s, so **a fuse holds each rival under control for only about 56-61
  ticks of its 180**. Chase geometry is no different.
- **No infinite or unavoidable crowd-control chain.** The longest unbroken control run is 30 ticks (Punch), 60 (Daze Punch),
  16 (Shove), and **66 ticks (1.1 s) for a mixed Punch + Daze + Shove team**, in A, B and C alike. The lockout and the daze
  immunity are what bound it.
- **The only unavoidable trap is the shipped game's own:** with the generator owner and three supporters standing on all four
  neighbouring tiles the rival has no way out and is eliminated **with no attack thrown at all**, in every profile (and all
  of the 23 % mixed-team kills in section 4b2 are of this kind). Recovery B and C do not create it and do not worsen it; the
  recommendation (below) is to treat it as a separate design decision, not to change it silently here.
- Candidate alternative, analysed and **not** shipped: scaling the per-target lockout instead (x0.67 / x0.5). It changes nothing
  for Punch or Daze Punch (the daze immunity binds) and only lifts Shove from 2.2 to 3.0 hits per fuse, so it is not the
  smallest *useful* change either.

### Whole bot matches (Standard bots, Ojuelegba, hazards off, 6 seeds per cell)
| format | profile | eliminations / min | per fighter / min | assists | melee hits | generator kills within 3 s of a teammate's daze or push | junction held / contested / empty |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 16 v 16 | A / B / C | 34.4 / 34.3 / 34.2 | 1.1 | 71 / 71 / 72 | 58 / 64 / 65 | 31.8 / 36.2 / 34.0 | n/a |
| Squad Skirmish | A / B / C | 36.3 / 36.9 / 38.7 | 2.3 | 106 / 106 / 103 | 73 / 71 / 72 | 23.8 / 25.3 / 27.5 | n/a |
| Hold the Junction | A / B / C | 15.8 / 16.7 / 16.8 | 2.0 | 41 / 45 / 43 | 38 / 43 / 44 | 20.3 / 22.3 / 24.0 | 38 / 33 / 29 %, 39 / 31 / 30 %, 37 / 32 / 30 % |

No match was drawn; Hold the Junction ended early (60 points) in a minority of matches and otherwise at the clock. Fighters are
dazed 2-3 % of their time in every cell, with no growth under B or C. Bots are not people: this shows what the *rules* produce
with a fixed AI, not what is fun.

## 6. The two prototypes (decisions TC4, TC5)
Both are real City Rumble Team matches (the normal start, friendly fire off), selected by `MatchSettings.teamFormat`, with spawn
plans for all seven Rumble stages (`planFormat`, deterministic, tested for validity and fairness on every stage). The human is
seat 0; bots fill the rest. Bots reach the zone with the existing `guard` directive, no new AI.

**SQUAD SKIRMISH** (`teamFormat: 'squad'`): 16 fighters in four squads of four (Green, White, Gold, Red), three allies and
twelve rivals; spawns in four quadrants, respawns on the same plan; most squad eliminations at 3:00, ties go to the shipped
sudden-death round. Allies are 3 of 15 other fighters (20 %), against 15 of 31 (48 %) in 16 v 16.

**HOLD THE JUNCTION** (`teamFormat: 'junction'`): 8 fighters, two teams of four, one 5 x 5 capture zone near the middle of the
stage (at least 21 open tiles, never a road lane). The team that is alone in the zone earns a point per full second; with
fighters of both teams in it the zone is *contested* and nobody scores or loses points; empty scores nothing. First to **60
points** wins at once; otherwise the higher score at **4:00** wins; **equal points are a draw** (there is no sudden death:
kills never score). Dazed or protected fighters still count as present, and a fighter who is out does not. Eliminations
matter through the respawn delay, which is exactly what a generator plus support attacks can inflict on the holder.
Spawns are chosen per stage so both teams' mean walking distance to the zone differs by at most 3 tiles (tested).
60 points replaced a first guess of 100, which bot matches could not reach in 4 minutes.

## 7. Team visibility (decision TC6; render and UI only, no rules)
Colour is never the only signal: **an ally carries a filled triangle over its head, a rival a hollow diamond** (tinted in its
team colour with a dark outline); a rival's floor ring is **dashed**, an ally's solid; on the minimap **allies and you are
discs, rivals diamonds**, and the Junction zone is a rectangle (solid held, dashed contested, dotted empty). The HUD shows four
squad cards ("YOUR SQUAD", n/4 up) in Squad Skirmish, points over the target and a worded zone status ("YOUR TEAM HOLDS THE
ZONE", "ZONE CONTESTED - NO POINTS", "ZONE EMPTY") in Hold the Junction, and the zone itself is drawn on the floor with four
corner posts. The existing jersey band, armbands and outline on the rig bones, the team ring and the name tag are unchanged,
so every fighter and any future cosmetic skin keeps working (marks hang above the head, nothing replaces a model).
Checked at real phone gameplay scale (Pixel 7 landscape, 844 x 390 CSS pixels, device scale 2.6): see the screenshots folder.

## 8. Online authority (decision TC7)
`RUMBLE_TEAM_EXPERIMENT` ("squad", "junction:C", "rumble:B", a bare "B") is read by the server only, is refused with
`NODE_ENV=production`, and puts `teamFormat` and `combatProfile` into the match settings, hence into the descriptor every
client rebuilds the identical rules from (the replica already rebuilds `config` that way; `junction` and `format` travel in the
public state). A format with its own seat count trims bot seats to it; if more humans than seats are present the match plays the
shipped rules. Tested (`server/test/team-experiment.test.ts`): a client's settings message or room option carrying
`teamFormat` / `combatProfile` is rejected or ignored, and the experiment never reaches Free-for-All. Not done: a hosted
rehearsal of an experimental room (it needs the env var and a lobby of exactly 16 or 8 seats).

## 9. Reference games
I could not view the three YouTube videos (YouTube is not reachable from this build environment), so nothing below claims to come
from them. It uses the publisher's and the store's own text, and says where it is general knowledge.
- **Grand Prix.** Konami's page for the original *Super Bomberman R* describes Grand Prix as a team mode where players split
  into two teams and compete for points, and the Nintendo listing for *R 2* calls it "Battle of two teams" with 6 players
  (3 v 3). *Suits WAHALA!:* a small team, a visible running score and a clear match end, which is Hold the Junction's shape;
  small teams also keep teammates readable. *Does not suit:* Bomberman's grid mazes make short, readable fights around soft
  blocks (general knowledge); WAHALA!'s open field needs the zone to supply that focus, which is why the junction is one marked
  place and not a score for kills.
- **Castle.** Konami's page: attackers collect keys and reach treasure chests, the castle side hides keys to protect the chests,
  and a chest is taken by touching it while holding a key. The Nintendo listing gives 16 players online and the Xbox note one
  attack side of 15 against the castle side; one review reported defenders usually winning online. *Suits:* a fixed place to
  fight over, a defender's counterplay. *Does not suit:* an asymmetric attack / defence split needs its own balance work (the
  review is a warning, not proof), and it would make generators serve defence only, against the rule that the generator is
  everyone's primary weapon. Hold the Junction is deliberately symmetric.
- Official intro video: not viewed; nothing taken from it.
Sources checked: konami.com original-game Grand Prix page, the Nintendo store listings for *R 2*, Konami's *R 2* Castle page,
the Xbox *R 2* game-modes post.

## 10. Recommendation (evidence first; nobody has played it yet)
1. **Recovery: do not adopt C, and do not expect any profile to fix cooperative generator kills.** A, B and C give the same kill
   share in every trap scenario; the per-target lockout and daze immunity, not recovery, decide a coordinated attack. **B is the
   safe candidate** if the founder wants attackers to feel snappier among several rivals (no new chain, no change to control
   strength or immunities, 25 % faster at *other* rivals), mostly for the Daze Punch and Shove fighters; Punch's feel does not
   change. If the aim is more cooperative kills, the smallest safe lever is not in this experiment (the lockout is already per
   attacker, so a second *teammate* can already hit the same rival): the evidence points at rival awareness and escape room, and
   at the boxed-in rule below.
2. **Format: take Hold the Junction into human playtesting first, Squad Skirmish second, keep 16 v 16 as is.** The junction
   gives the cooperation a place to happen: in bot matches the zone was held 37-39 %, contested 31-33 % and empty 29-30 % of the
   time, so fights concentrate there and no match was a draw; allies are 3 of 7 others in an 8-fighter match so the board stays
   readable. Squad Skirmish removes most of the "teammates fill the board" problem (20 % allies) and doubles the per-fighter
   elimination rate (2.3 vs 1.1 per minute), which may feel busy; it has no objective beyond eliminations.
3. **Decide separately about the four-body trap.** A rival can be eliminated with no attack thrown if four allies stand on all
   four sides of a generator's victim. It exists today and is unchanged here. Options for the founder: leave it (it is a
   legitimate team play), or let a boxed-in fighter push a neighbour off (not built).
4. Keep the marks (`TC6`) whichever format wins: they cost nothing in rules and help the 16 v 16 as well.

## 11. Founder test method (three checks, in the Test Lab: `?testlab=1`, Tests Requiring Review)
Mark each card Pass / Needs improvement / Failed with a short note; the lab's summary button copies all of it.
1. **Hold the Junction, recovery A then C.** Play two matches, switching A to C from the pause menu halfway. Question: when a
   teammate's generator goes down on a rival in the zone and you follow up, does C feel any better than A, and does the zone
   fight read clearly (who holds it, who scores)?
2. **Squad Skirmish, phone in hand.** One 3-minute match. Question: at a glance, can you always tell ally from rival (triangle
   above, solid ring below, discs on the minimap) and does 3 allies + 12 rivals feel less crowded than 16 v 16?
3. **16 v 16 baseline,** one match, same questions as 2, for comparison.
Nothing here saves progress, touches the Career XP or goes online.

## 12. What was and was not verified
Verified: the simulation numbers above (harness and `tests/team-combat.test.ts`, 46 tests), the server settings (10 tests), the
Test Lab start, live profile switch, marks and format rules in the real browser at phone size (`e2e/team-experiment.spec.ts`),
screenshots, root and server type checks, lint, the static build check. Not verified: any human play; the videos; an online
experimental room; real phones; the full CI run beyond what is listed in the final report.
