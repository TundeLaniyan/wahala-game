# Generator arsenal: balance measurements (Stage A)

_Local-only experimental generators. **Nothing here proves competitive balance.** Bots are not people, the match counts are small, and the bots' own model of a rival's fuse is approximate. These numbers say "playable, not obviously broken", and show where to look next._

Raw output is kept in `docs/evidence/` (`arsenal-balance-v2.txt` / `.json`, the final numbers; `arsenal-balance-v1-wide-1.5x-max1.txt`, the first Wide-Area tuning that was rejected). Reproduce with `npx tsx scripts/arsenal-balance.ts --matches 40 --rumble 16`.

## 1. The three configurations and where the numbers came from

Derived from the existing rules in `src/sim/config.ts`, not invented: baseline fuse 180 ticks (3.0 s), base range 2, max range 8, capacity 1 (Junction Blast) / 2 (City Rumble). A fighter walks one tile in 12-16 ticks (`stepTicksBySpeedLevel`), so the standard fuse is about 11 steps of walking time; the blast warning lane is drawn for the last 100 ticks regardless of the fuse.

| Config | Fuse | Range | Limit |
| --- | --- | --- | --- |
| Standard | 180 ticks (3.0 s) | base | none |
| Quick-Fuse | x0.6 = 108 ticks (1.8 s) | -1 | none |
| Wide-Area | x4/3 = 240 ticks (4.0 s) | +1 | 2 down at once |

Quick-Fuse is still **more than 4.5x the time needed to walk out of its own blast** (tested, `tests/arsenal-fairness.test.ts`), so it is a tighter window, never an unavoidable trap.

## 2. Method

`scripts/arsenal-balance.ts` plays complete headless matches (`src/ai/headless.ts`) with the shipped Standard-difficulty bots, fixed seeds, sides alternated in duels:

- **A. Mixed lobbies:** 4 seats (2 Standard, 1 Quick-Fuse, 1 Wide-Area) on all nine standard arenas, 40 matches each (360 matches). Reports win share against a fair 25 % per seat, own-blast deaths, generators laid and kills.
- **B. Duels:** every pair, 180 matches each, sides alternating. Reports the first seat's share of decided matches with a 95 % Wilson interval.
- **C. Corridor index:** the share of walkable tiles with a wall on two opposite sides, per arena (a proxy for "tight corridor"; it is used to read the per-arena table).
- **D. City Rumble:** 8 fighters on `rumbleLagosIsland`, kinds rotated across seats, 16 matches; fair = equal kills and deaths (K/D 1).

## 3. Results (final numbers, `arsenal-balance-v2`)

**A. Mixed lobbies** (fair share 25 %)

| Seat | Win share (95 % interval) | Own-blast deaths | Generators / match |
| --- | --- | --- | --- |
| Standard (x2 seats) | 27.5 % (24.4-30.9) | 9.9 % | 13.5 |
| Quick-Fuse | 23.6 % (19.5-28.3) | 15.8 % | 13.8 |
| Wide-Area | 19.2 % (15.4-23.5) | 13.1 % | 10.3 |

**B. Duels** (share of decided matches won by the first-named)

| Pair | First share | Reading |
| --- | --- | --- |
| Standard v Quick-Fuse | 49.7 % (42.5-57.0) | even |
| Standard v Wide-Area | 55.6 % (48.3-62.7) | Standard slightly ahead; interval includes 50 % |
| Quick-Fuse v Wide-Area | 56.8 % (49.4-63.9) | Quick slightly ahead; interval includes 50 % |

**D. City Rumble** (K/D): Standard 1.14, Quick-Fuse 0.72, Wide-Area 1.18. Only 16 matches: a run of 12 matches earlier gave Quick-Fuse 0.82-1.04 and Wide-Area 0.51-1.28 for slightly different Wide-Area settings, so Rumble swings by roughly +/-0.3 between runs and **no ranking should be read from it**.

**Tuning history.** The first Wide-Area (x1.5 fuse, limit 1) lost 66 % of its duels to Standard (interval 59-73) and had K/D 0.51 in Rumble, so it was clearly under-tuned. Relaxing to a limit of 2 and a x4/3 fuse (4.0 s) moved the duel to 55.6 %. Other settings tried over 24 matches per pair: x1.5 with limit 2 gave Standard 61.7 %; x1.5 with no limit gave 51.9 %. The limit stays because the brief asks for a balancing limitation.

## 4. What this supports, and what it does not

- **Viable:** both variants win matches against Standard, lay as many generators as Standard (Quick-Fuse) or fewer (Wide-Area, 10.3 against 13.5), and win a large share of decided duels against each other.
- **Not dominant (against these bots):** no variant wins more than 56 % of a duel with an interval that clears 50 %.
- **Wide-Area is the weakest in 4-seat lobbies** (19.2 %, interval 15.4-23.5, below the 25 % fair share): a longer fuse gives opponents time to react. That is the intended trade. Whether it is too weak, and whether the limit of 2 matters at all with Classic's capacity of 1, needs human play.
- **Quick-Fuse costs its own user:** own-blast deaths are 15.8 % against 9.9 %. That is the cost of the shorter fuse and is consistent with the plain-language text.
- **Per-arena cells are noise** (40 matches, 10 wins per cell). Quick-Fuse looks weak on Third Mainland and strong on Lekki Roadworks; neither is a finding.
- **Not covered:** human skill, mixed fighter archetypes at scale (a smoke test plays every fighter with every kind), Hard bots, Team modes, kicking and Kill Switch counterplay by people, and anything above 16 Rumble matches.

## 5. Deterministic checks (`tests/arsenal.test.ts`, `tests/arsenal-fairness.test.ts`, 21 tests)

These are the strongest evidence in this document, because they are exact:

- **Warning fairness:** the predicted blast lane equals the tiles that burn, for all three kinds, and the lane shows for the last 100 ticks of every fuse.
- **Counterplay:** a rival can escape every kind; Kick keeps the generator's `fuseTotal` and `range`; Kill Switch disarms it.
- **Fighter x generator:** every archetype with every generator plays a bot match with per-tick invariants (no NaN, no out-of-grid, no negative timers).
- **Fighter ability interaction:** QUICK HANDS does not lift the Wide-Area limit; remote detonation keeps its failsafe and ignores the fuse scale.
- **Sudden death unaffected:** the sudden-death event schedule is identical with and without arsenal seats, and its sources never reference the arsenal.
- **Determinism:** the same seed and arsenal gives the same state; a match with every seat on Standard equals a match with no arsenal at all.
- **Online unaffected:** a seat with no arsenal takes the production path; `arsenalAllowed` refuses missions and raids; `startRemote` never reads the loadout.

## 6. Local test screen

Open the game with `?arsenal` or the Test Lab. The pause menu switches the generator and gives the bots the same one; inside the Test Lab (`?testlab=1`) any match started from the existing Junction Blast or City Rumble entries has the same pause-menu Generator section. See `docs/CAREER_ARSENAL_STAGE_A.md` section 4.

## 7. Recommended next step

Do not tune further on bot data. Have people play 10-20 matches per variant and record the time to first generator escape, own-blast deaths and perceived fairness; only then decide whether to adjust Wide-Area's limit or the Quick-Fuse range.
