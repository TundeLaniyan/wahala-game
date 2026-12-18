# Team-combat experiment, round 2: the same-target lockout

Branch `claude/wahala-team-combat-experiment-v1` (round 1 is `docs/TEAM_COMBAT_EXPERIMENT.md`). Decisions TL1-TL7 in `docs/DECISIONS.md`. Full tables: `docs/TEAM_LOCKOUT_MEASUREMENTS.md` (regenerate with `npm run team-lockout`). Phone set-up: `docs/PHONE_PLAYTEST.md`.

Round 1 shortened the attacker's own recovery and found nothing, but the founder's proposal was different: shorten the **same-target lockout**, the wait before the same fighter can hit the same rival again. Round 1 left that timer alone, so it said nothing about the proposal. This round builds and measures it.

## 1. The answer in one screen

- A reduced lockout **does** let one fighter re-hit the same rival sooner, exactly as intended: Punch 3.07 s, 2.07 s, 1.57 s start to start (A / B / C).
- **It does not make coordinated play stronger, because teammates were never locked out by each other.** The lockout is per attacker, and the daze immunity is shared by everyone. Two teammates with Punch already hit a rival as often as the daze immunity allows (one daze per 1.5 s, 33% of the time controlled), so B and C change nothing for a pair of Punchers. They only lift a *single* Puncher up to what a pair already does.
- **Daze Punch cannot be sped up by its lockout at all.** Its own 4.0 s recovery binds (4.3 s start to start in A, B and C). The lever would be its recovery, which this round was told not to touch; the diagnostic in section 5 shows what that would do.
- **Shove gains the most from teamwork:** three Shovers land 12, 15, 17 shoves in 12 s (A / B / C), because Shove has no shared immunity, and the defender is controlled at most 24% of the time.
- **Generator trap success does not move.** Kill share against any rival who reacts within 1.0 s is 0% in all three profiles with one or two supporters, whatever they throw. The extra hit arrives after the rival has already left the blast: a controlled survivor still clears it with at least 39 ticks (0.65 s) to spare in every profile.
- **Stun-locking was a real risk and is guarded.** With nothing but shorter lockouts, a mixed team of three left the defender 2 ticks (B) and 5 ticks (C) between control runs. A shared control-free window of 30 ticks restores 34 ticks, no worse than the shipped game's 32.
- Recommendation: do **not** adopt B or C on the strength of these numbers alone. If one is tried, **B** is the candidate, **Punch and Shove only**; leave Daze Punch alone. Human play decides, see section 10.

## 2. CI of the last reported commit (`3713cd78`)

`gh api` on the check runs of `3713cd78`: every check passed except `E2E shard 12/14` (and the roll-ups `E2E report` and `CI gate` that depend on it). The failing test is `e2e/audio.spec.ts:328` in the **desktop** project: the HUD never appeared and the page log says "1 animation frames in 2 s". That is the **known open reliability issue** already recorded in `docs/IMPLEMENTATION_STATUS.md` (decision FC-6: "`e2e/audio.spec.ts` second-match HUD failure, unexplained"), in a spec this branch does not touch; the same test passes in the mobile project of the same job, and the base commit `364f1a46` also has one failed and one successful run. Unit tests, server tests, typecheck, lint, production build and the optional online e2e all passed. This round's commit is checked again after the push (section 11).

## 3. Audit: the exact rules

All numbers are the shipped game (`src/sim/config.ts`, `skills.attacks`); times in ticks at 60 per second. Every statement below is backed by a measurement in `docs/TEAM_LOCKOUT_MEASUREMENTS.md` or a test in `tests/team-lockout.test.ts`.

| fighter / attack | startup | whiff recovery | hit recovery | same-target lockout | daze | daze immunity after | displacement |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Street Baller, Punch | 4 | 12 | 60 (1.0 s) | **180 (3.0 s)** | 30 (0.5 s) | 60 (1.0 s) | 0 |
| Campus Queen, Shove | 12 | 36 | 120 (2.0 s) | **180 (3.0 s)** | none | none | 2 tiles |
| Lekki Boy, Daze Punch | 18 | 30 | 240 (4.0 s) | **240 (4.0 s)** | 60 (1.0 s) | 120 (2.0 s) | 0 |

**Whose lockout is it? Per attacker and per victim; not shared.** `Player.meleeLock[victimId]` belongs to the attacker (`src/sim/types.ts`) and is set when that attacker's hit lands (`resolveAttack`, `src/sim/systems/skills.ts`). A teammate has a table of their own. Measured: two Shovers on one defender land 4 + 4 hits in 12 s (A), the second teammate's first hit coming well inside the first one's 3.0 s lockout, and each attacker never twice inside their own (`tests/team-lockout.test.ts`, "per attacker and per victim").

**What *is* shared is the victim's daze immunity** (`dazeImmuneUntil`): after any daze, nobody can daze them again until it ends. That is why teammates cannot out-Punch the immunity (section 4), and why Shove, which has no immunity at all, is the attack where teammates stack most.

**What actually gates a second attack.** Three timers, and the largest decides:

1. the attacker's own recovery (`skillReadyTick`: 60 / 120 / 240 after a hit);
2. the same-target lockout (`meleeLock`, per attacker per victim);
3. the victim's daze immunity (only for an attack that is nothing but a daze: Punch and Daze Punch).

| second attack on the SAME rival | recovery | lockout | daze + immunity | measured start to start | what binds |
| --- | --- | --- | --- | --- | --- |
| Punch (A) | 60 | 180 | 90 | 184 (3.07 s) | the lockout |
| Shove (A) | 120 | 180 | none | 192 (3.20 s) | the lockout |
| Daze Punch (A) | 240 | 240 | 180 | 258 (4.30 s) | the lockout **and** the recovery, tied |

So the founder's "three or four seconds" is the lockout for Punch and Shove. For Daze Punch it is the lockout and the recovery at once, which is why shortening only the lockout does nothing there.

**Input buffering: none for B.** The sim reads B as a one-tick intent. Movement has a small buffer (`MoveGate`, the beginner assist, the server's 24-tick direction latch in `RumbleMatch`), attacks have none: a press that cannot start is dropped, never carried. Measured by `tests/team-lockout.test.ts` ("input buffering"): a single B inside the recovery, or inside the lockout, starts nothing then or later. A tester who taps early and sees nothing happen is seeing exactly this.

**Multiple attackers on one defender.** Each teammate's hit lands if their own lockout allows it and, for a daze, if the shared immunity is over. Control stacks while the defender is still controlled (a Punch's daze then a Shove: longest measured run 66 ticks, a mixed team of three). Nothing in the shipped game limits how soon after control ends a different attack can control them again; the measured worst case is a 32-tick free gap (section 6).

**Server authority.** `RumbleMatch` runs the same `tick` on the server and the clients only send button bits; lockouts and immunities live in server state, never in a client message. The experiment follows the same rule: `teamFormat` and `combatProfile` are in the match descriptor the server builds (from `RUMBLE_TEAM_EXPERIMENT`, refused in production), a client cannot send them (`validateSettingsMsg` rejects the keys, tested), and the replica rebuilds the identical config from the descriptor. Locally, only the Test Lab chooses them.

## 4. The three configurations

Switchable on the Test Lab card and live from the pause menu, without rebuilding (`npm run phone`, section 9). Free-for-All, Survival, the other rulesets and the campaign never read a profile (tested).

| | A: Baseline | B: Balanced | C: Aggressive |
| --- | --- | --- | --- |
| Punch, same rival again | 3.0 s | **2.0 s** | **1.5 s** |
| Shove, same rival again | 3.0 s | **2.5 s** | **2.0 s** |
| Daze Punch, same rival again | 4.0 s | **3.0 s** | **2.5 s** |
| shared control-free window | none | 30 ticks (0.5 s) | 30 ticks (0.5 s) |

**Why these numbers.**

- **Punch** is the fast, light attack. B and C are the founder's 2.0 s and 1.5 s. 1.5 s is also exactly where Punch's own daze immunity (30 ticks of daze plus 60 of immunity = 90 ticks) ends, so C is the shortest lockout that still does anything: below 1.5 s the immunity binds (diagnostic: a 1.0 s lockout still measures 94 ticks).
- **Shove** is slower and positional, 2.0 s of its own recovery. 2.5 s (B) is a quarter off; 2.0 s (C) is where its recovery ties the lockout, so again the shortest that does anything. It keeps a longer wait than Punch.
- **Daze Punch** is the slow heavy attack and keeps the longest wait: 3.0 s / 2.5 s. Neither does anything on its own, which the data shows (section 5); they are in the profiles so the cards say what was proposed, and so a later change to the recovery has the lockout already out of its way.

**What is untouched in B and C** (compared field by field with A in `tests/team-lockout.test.ts`): startup, whiff and hit recovery, reach, daze and displacement strength and duration, every daze immunity, damage (none: melee never damages), the generator fuse and blast, step speeds, animation. No attack gets stronger near a teammate's generator; nothing reads a generator.

**The one new rule: the shared control-free window.** Once any daze or displacement has landed on a fighter, no further daze or displacement from anyone lands in the 30 ticks after that effect ends. A hit that lands while they are still controlled stacks as before (a teammate's follow-up is not cancelled). It adds no control and no damage; it only guarantees the defender a gap, however short the lockouts are. Section 6 shows why it is needed and how the value was chosen.

## 5. Which timer binds, per attack (measured, A / B / C)

Ticks from the start of one attack to the start of the next at the **same** rival.

| attack | A | B | C | binding in A / B / C |
| --- | --- | --- | --- | --- |
| Punch | 184 (3.07 s) | 124 (2.07 s) | 94 (1.57 s) | lockout / lockout / lockout **and** daze immunity |
| Shove | 192 (3.20 s) | 162 (2.70 s) | 132 (2.20 s) | lockout / lockout / lockout **and** recovery |
| Daze Punch | 258 (4.30 s) | 258 | 258 | lockout and recovery / **recovery** / **recovery** |

**Reported separately, as asked: where a daze immunity blocks a second meaningful attack.**

- Punch C ties the daze immunity: a second Punch from *anyone* is blocked until 90 ticks after the first, whatever the lockout is. A 1.0 s lockout would still measure 94. Only shortening the immunity itself (not done, not proposed) would go further: with the immunity at 0 the same Punch is limited by recovery alone, 64 ticks.
- Daze Punch: immunity (180) is below the recovery (240), so the immunity is not what binds; the recovery is. With the lockout at 2.0 s **and** the recovery at 3.0 s the second attack comes at 198 ticks, and then the immunity and the recovery tie. That is the smallest change that would make Daze Punch re-hit meaningfully sooner, and it changes the attacker's recovery, so it is a diagnostic here (`npm run team-lockout`, section 2b), not a profile.

## 6. Stun-lock: what the shorter lockouts newly allow, and the guard

12 seconds, three teammates pressing B every tick, one defender. "Free gap" = the shortest time the defender could act between two control runs (0 = stun-lock). Mixed = one Punch, one Daze Punch, one Shove fighter.

| | A | B, no guard | B, guard 30 | C, no guard | C, guard 30 |
| --- | --- | --- | --- | --- | --- |
| hits | 9 | 11 | 10 | 14 | 12 |
| defender controlled | 36% | 41% | 35% | 41% | 36% |
| longest control run | 60 | 60 | 60 | 33 | 30 |
| **shortest free gap** | **32** | **2** | **34** | **5** | **34** |

Without the guard the shorter lockouts let a Punch, a Shove and a Daze Punch fighter link one control effect into the next with a 2-5 tick gap, which is a stun-lock in practice. With a 30-tick window the gap is 34, a little *better* than the shipped game's 32, and the defender is controlled no more of the time than in A. The window values tried were 15, 30, 45 and 60 ticks (section 5 of the measurements): 30 is the smallest that is not worse than the shipped game, so it is the one that interferes least with teamwork. Stacking during control is deliberately left alone (a first version blocked it and removed a combination the shipped game allows).

Other bounds, unchanged and tested: no single control effect lasts longer than the attack's own daze (Punch 30, Daze Punch 60, Shove carry 16 ticks); the longest control run of a mixed team is 66 ticks in A and no more in B or C; the daze immunity still caps Punch and Daze Punch control per defender whatever the lockouts, at 33% and 33% however many teammates throw them.

## 7. Cooperative generator combat, A / B / C

Scripted through the real simulation: a teammate lays a generator beside the rival, supporters throw Punch, Shove, Daze Punch or a mixed team from 31 start moments across the 3 s fuse, the rival reacts after 0.3 / 1.0 / 1.8 s and walks the shortest way out. Full tables with every attack, supporter count, press style and reaction: sections 4 and 6 of the measurements.

**Time until the same target can be attacked again**: section 5 above.

**Legal second attacks and control per fuse (one supporter repeating, rival reacting after 0.3 s, mean per 3 s fuse):**

| supporter | hits per fuse A / B / C | control ticks A / B / C | rival's free time between hits (ticks) |
| --- | --- | --- | --- |
| Punch | 1.3 / 1.6 / 2.0 | 36 / 46 / 56 | 154 / 94 / 64 |
| Shove | 1.1 / 1.4 / 1.5 | 18 / 21 / 24 | 176 / 146 / 116 |
| Daze Punch | 1.0 / 1.0 / 1.0 | 59 / 59 / 59 | none (one hit) |

Two supporters throwing Punch land 2.0 hits per fuse in all three profiles (the immunity cap); two Shovers 2.3 / 2.7 / 3.0.

**Generator trap success.** Kill share is 0% / 0% / 0% for Punch, Shove, Daze Punch and a mixed team, one or two supporters, a rival who reacts within 1.0 s. With a slow rival (1.8 s) the only kills are Daze Punch and mixed (16% in A, B and C alike, all of them kills where a daze held the rival in the blast). The rival's counterplay curve (section 6c): the trap cannot be escaped only when the rival waits 2.3 s or more (13% in all three). So B and C do not hand out generator kills.

**Defender escape opportunities.** A controlled rival who survives stands clear of the blast with at least 39 ticks (0.65 s) to spare in every profile and every attack tested; the mean slack is 83-104 ticks (section 6d of the measurements; identical in A, B and C). Extra hits in B and C arrive after the rival is already walking away (the escape takes about 80 ticks, the second hit arrives at 94-124 ticks), which is why they add control time but not kills.

**Control-chain duration.** Longest unbroken control: Punch 30, Shove 16, Daze Punch 60, a mixed team 66 (A) and 60-66 (B, C). Free time between two control runs: section 6.

**Generator eliminations versus melee assistance.** In a trap with 1 or 2 supporters no kill needs melee, except Daze Punch (and the mixed team's Daze Punch) against a rival who waits 1.8 s: those 16% of start moments are kills the generator alone does not make, and they are the same in A, B and C. In the 16 v 16 / Squad / Junction bot matches (section 7 of the measurements) generator kills within 3 s of a teammate's control per match (6 seeds, standard bots) are: 16 v 16 31.8 / 31.8 / 33.5 (A / B / C), Squad Skirmish 23.8 / 23.8 / 23.5, Hold the Junction 20.3 in all three. Eliminations per minute are 34.4 / 34.4 / 34.2 (16 v 16), 36.3 / 36.3 / 36.1 (Squad) and 15.8 in all three (Junction); melee hits rise only in C (58 / 58 / 62.5 in 16 v 16). Bots do not plan combined attacks, so this is a pacing and regression check only: the lockout change does not move bot matches, and the cooperative effect must be judged by humans.

**Unfair or unavoidable traps.** The only unavoidable one is four bodies walling a rival in (three teammates plus the owner): it kills in A, B and C with no melee at all, in 10-100% of start moments depending on the attack mix (a Shove sometimes carries the rival out of the ring). It is the shipped game's, profile-independent, and is **reported, not changed** (a follow-up decision: make a walled-in fighter able to shove through, or give a body block a visible warning). Nothing in B or C adds a new unavoidable trap: every kill below that is a rival who failed to move for 1.8 s or more.

**Do not read kills alone.** The honest reading of these tables is about *pressure*, not outcomes: a lone supporter can now keep a rival under control 56 ticks instead of 36 out of 180, and a team of three Shovers 24% instead of 18% of the time. Whether that feels better is what the phone test is for.

## 8. Per-fighter recommendation

| attack | recommendation | evidence |
| --- | --- | --- |
| **Punch** (Street Baller) | **Candidate for B (2.0 s).** C (1.5 s) is the floor: below it the immunity binds. | Lets a lone supporter re-hit inside one fuse (1.3 to 1.6 hits) without changing a pair's output, any kill share, or the defender's slack. A pair already reaches the immunity ceiling in A. |
| **Shove** (Campus Queen) | **Candidate for B (2.5 s).** C is acceptable only with the control-free window. | The one attack where teamwork scales (three Shovers 12 to 15 shoves per 12 s); no immunity; the window keeps the defender's free gap at 42 ticks (A: 32). |
| **Daze Punch** (Lekki Boy) | **Leave at 4.0 s.** Test its recovery separately if a change is wanted. | Lockout is not the binding timer: 258 ticks in every profile. It is also the heaviest control (60 ticks), already the strongest single trap piece (59 control ticks per fuse). |

## 9. Replay determinism

`tests/team-lockout.test.ts` ("determinism"): the same seed, bots and profile give a byte-identical state after 1,500 ticks in B and C; a live switch at the same tick is identical on both runs and differs from never switching; A named explicitly equals the shipped config field for field (the tests also assert that B and C match A on every attack field except the lockouts, and that the guard writes nothing to a fighter in a match without it). The server builds the same config from the descriptor (`server/test/team-experiment.test.ts`, "a client can rebuild the identical rules").

## 10. The playtest: what to judge

Three checks, in `docs/PHONE_PLAYTEST.md`. The question the data cannot answer is whether a second Punch after 2.0 s or 1.5 s *feels* like cooperation or like being chased, and whether the control-free window is felt as fair or as a missing hit.

## 11. Verified, and not

**Verified:** lockout numbers and per-attacker rule (tests above), guard (tests and ablation), traps and pile-ons (scripts), A restores the shipped config exactly, server builds the same rules, phone command: ran in this container, served `?testlab=1` on the container's LAN address, a phone-sized browser loaded that URL, opened the Hold the Junction card, saw A / B / C, started the match, and switched C from the pause menu with no page errors.

**Not verified:** any human play; any real phone or the Mac; the macOS firewall prompt (documented, untested); the online room with a lockout profile (the descriptor path is tested, a live room is not); the bots do not use support attacks on purpose, so the bot-match rows measure regressions, not cooperation. The reference videos from round 1 were not viewed (see that report).
