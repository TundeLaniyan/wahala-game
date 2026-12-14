# Arena hazard assessment (READ ONLY) — Career & Arsenal Stage A

_Status: assessment only. **No hazard rule, damage, slowdown, fall or collision was changed** in this milestone; nothing below is implemented. Everything here is for later founder approval. Sources: code read on `claude/wahala-career-arsenal-v1` (from production `10d0b263`); file references are to that tree. Findings were gathered by code reading and not re-verified in a browser; the one watch item in section 6 has no test and was not reproduced._

## 1. Headline

- Only **two floor-trap kinds exist: pothole and oil** (`FloorHazardKind`, `src/sim/types.ts`). There is **no gutter, open drain, pit, void or fall mechanic** in the simulation. Gutters are scenery only (`render/arenas/marketStalls.ts`, `ajegunleProps.ts`, `rumbleOjuelegbaArt.ts`). A "fall" animation the founder remembers is the pothole **stumble** or the oil **slip**, not a fall into anything.
- The founder's "weak" verdict is **accurate on the render side**: slip and pothole play a generic stumble clip with a rigid whole-body tilt over it. It is an animation gap, not a missing feature.
- Every floor trap is **non-lethal**. Only stage sweeps and strikes (traffic, trains, debris, ...) kill.

## 2. What hazards exist

| Group | Kinds | Where |
| --- | --- | --- |
| Floor traps (`floorTraps`, always on from tick 0) | pothole, oil | Standard: Balogun Market (oil + pothole), Danfo Bus Park (oil + pothole), Lagoon Jetty (3 oil), Lekki Roadworks (2 + 2), Oshodi Interchange (1 pothole). Rumble: Ojuelegba, Oshodi Metropolis, Fadeyi, Mushin, Lekki, Lagos Island, Ebute Metta. None early: Ajegunle, Third Mainland, Power Yard, Yaba |
| Endgame trap waves (`endgameTraps`) | pothole / oil | Every arena has exactly two waves, telegraphed 1.5 s, live at 0:30 and 0:15 (mandatory, decisions G3-G5) |
| Stage hazards (`stageHazards`) | sweep (danfo, traffic, checkpoint, truck, train), strike (debris, power, cargo, goods), push (wash, gust), drop (merch crates), teleport (Ajegunle manholes) | lethal ones warn at least 1.5 s (`stage.minLethalWarnTicks`); Power Yard has none |

## 3. Real gameplay effect (`systems/hazards.ts`, `config.ts`)

- **Pothole:** `dazedUntil = tick + stepTotal + potholeStumbleTicks` (0.6 s) and clears any slide. A short daze with no slowdown. Not a fall.
- **Oil:** `slide = { dir: facing, remaining: oilSlideTiles = 2 }`: two forced tiles in the facing direction, input ignored; stops at a wall, crate or generator; a slide step onto another live trap can retrigger it.
- Both trigger only on a step that **starts** onto a live trap.
- **Manhole:** instant move to the partner tile, 0.3 s arrival daze, 2.5 s cooldown.
- **Wash / gust:** one-tile push (`playerPushed`). **Sweeps / strikes:** lethal; Okada or Armour absorbs one hit.
- Campaign: a trap costs 1 HP.

## 4. What plays today

| Event | Animation / effect |
| --- | --- |
| `hazardTriggered` (pothole / oil) | The only contact event. No dedicated clip: `PlayerViews.ts` plays the generic **`Stumble`** clip (0.8 s lean-and-arm-swing, also used for push, campaign hits and knockdown) and sets `slipPending` |
| `applySlip` + `slipPose` (`render/views/slip.ts`) | Tilts the whole root about the feet. Oil: pitch −1.2 rad (≈69°, not flat), 0.16 s down, 0.5 s recovery with a 0.16 m hop. Pothole: pitch +0.6 rad (≈34°) |
| Base clip under the tilt | Pothole: `Dazed`. Oil slide: the player counts as moving, so `Run` plays: **the legs pedal while the body is tilted rigidly** — the single most visible weakness |
| Other | Float text "WHOOPS!" / "SLIPPERY!", `fx.trapContact` (small particle burst, ring, dust), audio `pothole_thud` / `oil_slip` plus crowd laugh |
| Manhole | Lid pops at both ends; the player is teleported with no dive-in or climb-out animation |

## 5. Visible before contact? Recovery?

- **Yes, visible.** Live traps are decals (`TrapViews`: oil slick texture with pulsing emissive, pothole with rubble chunks) and `OverlayViews` adds a pulsing amber ring on every live trap. Endgame waves strobe the tile for 1.5 s (purple oil, orange pothole) with a closing ring, the `crush_warning` sound and a crowd gasp.
- **Recovery exists:** pothole = 0.6 s of lost control; oil = two forced tiles; visual recovery 0.5 s. No slowdown beyond that.

## 6. Fairness in sudden death, Wahala Crush and the endgame

Covered by decision G4: a trap fires only on a step that **starts** onto it; waves skip pillars and the Crush final safe tile plus its four neighbours; crushed tiles bury their traps; traps stay non-lethal. Sudden death (`suddenDeath*.ts`) never references floor hazards; respawn and sudden-death seating clear `slide`.

**One watch item (not fixed, not tested here):** a forced oil slide is not stopped by flame or Crush-warned tiles (`canPlayerEnter` checks only walkability and grounded generators). During the 0:45 Crush or the 0:30 / 0:15 waves a slide can carry a player into a warned tile. It is deterministic and follows the player's own step, but it is the only place a hazard could feel unfair at the end of a match. Any fix would be a **rule change** and needs founder approval.

## 7. Purely visual improvements (no balance change)

A real slip clip with a lying hold; a pothole trip clip; a skid trail and droplet splash during the slide; a stagger ring on the hole; manhole dive and climb; a stronger gutter decal. **Do not touch** `potholeStumbleTicks`, `oilSlideTiles` or the trigger rule.

## 8. Recommended smallest high-value upgrade

**Stop the legs pedalling while the oil slide carries the body, and add a skid puff.**

1. **No asset rebuild (fallback, smallest):** in `PlayerViews.animate()`, while `p.slide` is non-null hold `Dazed` / `Stumble` instead of the `Run` loop; in `fx.trapContact`, add a few `dust()` puffs along the slide direction. Render only; `slide` and `dazedUntil` are untouched.
2. **Proper fix (small asset change):** add a one-shot `Slip` clip (feet out, land, 0.25 s on the back, push-up) to `ClipName` (`rigged.ts`) and `CLIPS` (`tools/assets/rig.py`), regenerate the GLBs through the roster build, play it from the existing `hazardTriggered` event, and hold it while `p.slide` is set. Keep `slipPose` for continuity.

Both are driven by an existing sim event and cannot change a rule. Unit tests cover only the pose maths today (`tests/render/trap-feedback.test.ts`); either change would need a screenshot review in a real browser.
