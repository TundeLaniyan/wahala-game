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

**One watch item:** a forced oil slide is not stopped by flame or Crush-warned tiles (`canPlayerEnter` checks only walkability and grounded generators). It is investigated in section 10: with the shipped numbers it is **not unavoidable**, with one narrow case that is one tile short of becoming so. Any change would be a **rule change** and needs founder approval.

## 7. Purely visual improvements (no balance change)

A real slip clip with a lying hold; a pothole trip clip; a skid trail and droplet splash during the slide; a stagger ring on the hole; manhole dive and climb; a stronger gutter decal. **Do not touch** `potholeStumbleTicks`, `oilSlideTiles` or the trigger rule.

## 8. Recommended smallest high-value upgrade

**Stop the legs pedalling while the oil slide carries the body, and add a skid puff.**

1. **No asset rebuild (fallback, smallest):** in `PlayerViews.animate()`, while `p.slide` is non-null hold `Dazed` / `Stumble` instead of the `Run` loop; in `fx.trapContact`, add a few `dust()` puffs along the slide direction. Render only; `slide` and `dazedUntil` are untouched.
2. **Proper fix (small asset change):** add a one-shot `Slip` clip (feet out, land, 0.25 s on the back, push-up) to `ClipName` (`rigged.ts`) and `CLIPS` (`tools/assets/rig.py`), regenerate the GLBs through the roster build, play it from the existing `hazardTriggered` event, and hold it while `p.slide` is set. Keep `slipPose` for continuity.

Both are driven by an existing sim event and cannot change a rule. Unit tests cover only the pose maths today (`tests/render/trap-feedback.test.ts`); either change would need a screenshot review in a real browser.

## 9. Oil-slide animation: how to improve it without touching movement or collision

_Stage A review follow-up. Steps 1 and 3 were implemented afterwards on `claude/wahala-hazard-visual-polish-v1` (section 11), through a different route for step 1: the run clip is held off and the limbs are posed on top of the standing clip. Steps 2 (lean by remaining tiles), 4 (a modelled `Slip` clip) and 5 (ghost path) are still open._ The sim already says everything the view needs: `Player.slide` (`dir`, `remaining`), `Player.stepTotal` / `stepRemaining`, and the `hazardTriggered` event. All improvements below read those and write only to the render tree, so the slide length (`oilSlideTiles`), the trigger rule, collision and timing cannot change, and replays and online remain identical.

| Step | Change | Where | Risk |
| --- | --- | --- | --- |
| 1 (smallest) | While `p.slide !== null`, play the existing `Stumble` / `Dazed` clip instead of `Run`, so the legs stop pedalling under the tilted body | `PlayerViews.animate()` (the base-clip choice) | none for rules; screenshot review of the three fighters |
| 2 | Lean along the slide: tilt amount follows `slide.remaining / oilSlideTiles` (full at the start, easing out as the slide ends), reusing `slipPose` | `render/views/slip.ts`, `PlayerViews.ts` | none; keep the 0.5 s recovery so the look never outlasts the real control loss |
| 3 | Skid trail and oil-droplet spray at the feet, spawned per slide step from the existing `fx.trapContact` particle helpers | `render/fx` | particle budget on low quality (keep the Data Saver level at zero) |
| 4 | A real one-shot `Slip` clip (feet out, land, push-up) added through the roster build, played from `hazardTriggered` and held while `slide` is set | `rigged.ts`, `tools/assets/rig.py`, regenerated GLBs | needs the asset pipeline and a visual review; do after 1-3 |
| 5 (optional) | A faint two-tile "if you step here" ghost on the oil tile the local player is about to enter, drawn from the same slide rule | `render/views/TrapViews.ts` | shows information the sim already fixes; keep it view-only and local-player-only |

Rules for any of these: the pose must end no later than the sim lets the player act (derive it from `slide` and `stepRemaining`, never a wall-clock timer), it must never imply a longer lockout than the real one, and nothing in `src/sim` is edited. Test with the existing pose-maths tests (`tests/render/trap-feedback.test.ts`) plus a real-browser screenshot of each fighter mid-slide.

## 10. Forced oil slide into a generator blast: is it unavoidable or unfair?

Measured, read only: `npx tsx scripts/oil-slide-audit.ts --matches 10` (output kept in `docs/evidence/oil-slide-audit.txt`). Facts first:

- A step that **starts** on a live oil tile sets `slide = { dir: facing, remaining: 2 }`. Input is ignored until it ends. Each slide step that starts on another live oil tile restarts the count (a **chain**). Walls, crates and grounded generators stop it. **Flames, drawn blast lanes and Crush-warned tiles do not.**
- Forced movement lasts `(1 + tiles) x step` ticks: 30 ticks for a single oil tile at the slowest walking pace (10 ticks per tile), 10 ticks more for each chained tile. Speed pickups shorten it.
- Everything that can kill a sliding player is a blast that is **already drawn**, except a chain reaction (a blast reaching another generator) and remote detonation, which are unwarned for everybody, oil or not.

**A. Where chains exist** (nine standard arenas, endgame waves included; "entries" = a direction from which a step can land on an oil tile; "chained" = the slide runs over another oil tile):

| Arena | Oil tiles | Entries | Chained | Longest forced run (tiles) |
| --- | --- | --- | --- | --- |
| Danfo Bus Park | 20 | 12 | 0 | 2 |
| Balogun Market | 20 | 24 | 0 | 2 |
| Lekki Roadworks | 14 | 20 | 4 | 2 |
| Oshodi Interchange | 16 | 32 | 24 | 8 |
| Ajegunle Backstreets | 12 | 12 | 0 | 1 |
| Lagoon Jetty | 26 | 40 | 8 | 2 |
| Surulere Power Yard | 12 | 12 | 0 | 2 |
| Yaba After Dark | 16 | 24 | 0 | 2 |
| Third Mainland | 16 | 36 | 0 | 2 |

Oshodi Interchange is the outlier: its endgame traps line up so that a slide can run 8 tiles.

**B. A drawn lane across the slide path.** A player steps onto oil; the lane covers the tiles the slide carries them to. After the slide they run back out. They are caught only if the detonation falls within 40 ticks (0.67 s) after the step began. The lane is drawn for the last 100 ticks of any fuse, so a caught player had already seen the lane for at least 60 ticks (1.0 s) before stepping: the slide killed someone who walked onto oil under a drawn lane. **It did not kill anyone for whom the lane appeared afterwards**, because the shortest timed fuse (Quick-Fuse, 108 ticks) outlasts the single-tile slide plus the run out.

**B2. A rival lays a generator at the instant of the step onto a chain of K oil tiles** (the worst case, perfectly timed):

| Chain | Forced movement | Quick-Fuse 1.8 s | Standard 3.0 s | Wide-Area 4.0 s |
| --- | --- | --- | --- | --- |
| K = 1 | 0.50 s | escapes | escapes | escapes |
| K = 4 | 1.00 s | escapes | escapes | escapes |
| K = 7 | 1.50 s | escapes | escapes | escapes |
| K = 8 | 1.67 s | **caught** | escapes | escapes |

The longest chain the arenas can produce is K = 7 (Oshodi), so with the shipped numbers **no arena produces an unavoidable death from a rival's perfectly timed Quick-Fuse**, but the margin is **one oil tile**. A future Oshodi wave layout, a longer `oilSlideTiles`, or a faster Quick-Fuse would cross it. Standard and Wide-Area are not close.

**C. Samples.** Four standard bots played 108 matches (12 per arena) and recorded **no** oil trigger at all (output not kept): the bots avoid oil. A random walker standing in for a careless human, with three standard bots, recorded 3 triggers in 90 matches (10 per arena; kept in `docs/evidence/oil-slide-audit.txt`) and no deaths, because it was usually eliminated before the endgame waves. These samples are too thin to support any conclusion and are reported only so they are not mistaken for evidence; sections A, B and B2 are the evidence.

**Conclusion.**
1. A forced slide into a blast is **not unavoidable** today: for a timed generator the lane is always drawn before a slide it could catch, and the player chose the oil tile. (Chain reactions and remote detonation are unwarned for everyone, with or without oil, and are not changed here.)
2. It **can feel unfair** to a player who did not look at the lane first, because the oil tile itself is safe and the harm lands two tiles later. That is a readability problem, which step 1-3 and the optional ghost path in section 9 address without touching a rule.
3. **Do not change any rule yet.** If the founder wants a rule change later, the smallest one is "a slide stops before a tile in a drawn lane or flame" (one condition in `continueSlide`), which would make oil strictly safer. It needs approval, a changelog entry and a re-run of the endgame-trap tests; it is not part of Stage A.
4. Keep the audit as a guard: if Quick-Fuse gets faster or oil gets longer, re-run it and look at the K = 7 / 8 rows.


## 11. Hazard visual polish: what was built (branch `claude/wahala-hazard-visual-polish-v1`)

_Presentation only. `git diff 25cc61c4 -- src/sim server` is empty: trap positions, the two-tile slide, the 0.6 s daze, movement, collision, generator placement, blast geometry, Sudden Death and all damage rules are untouched, and `tests/render/hazard-visuals.test.ts` fails if any trap-drawing file starts writing simulation state._

**What was wrong (read from the code and the "before" frames, `docs/screenshots/hazard-polish/before/`).** (1) While oil carried the fighter the sim reports them as moving, so `PlayerViews.animate` kept the `Run` loop under a body tilted 69 degrees: the legs pedalled through the fall. (2) The pothole stumble played the natural 0.8 s `Stumble` clip against a 0.6 s daze. (3) Both traps shared one amber ring overlay, so they read as the same marker; the slick looked like a target and the pothole like a painted disc.

| Area | Change | Files |
| --- | --- | --- |
| Oil: legs | The run loop is held off for the whole fall (`slipHoldsLoop`); the standing loop plays and `slipLimbs` bends the skeleton on top of it: one leg shot forward, the other trailing with a bent knee, feet scrabbling (small oscillation), both arms flung up and out. Weight follows the same fall-in / get-up curve as the body tilt (`slipWeight`), so limbs and tilt cannot drift apart. | `render/views/slip.ts`, `render/assets/rigged.ts` (`setLimbPose`, applied after every mixer update and restored before the next, so nothing accumulates and bones the clip does not key cannot drift), `render/views/PlayerViews.ts` |
| Oil: recovery | Unchanged length and curve (0.5 s eased get-up, ends exactly upright), now with the limb weight easing to zero with it, so the standing clip takes over without a pop. | `slip.ts` |
| Oil: feedback | `fx.skid`: a thin spray of grit behind the heels, two dark droplets and a faint smear on the road every 0.08 s while the sim has the fighter sliding. Counts go through the quality `n()` so low settings get one puff. | `render/fx/Effects.ts` |
| Pothole: stumble | The `Stumble` clip is stretched to the sim's daze (`potholeStumbleTicks / 60`, read from the live config each frame), the limbs add a caught foot (trailing leg, bent knee), arms thrown forward and a forward fold, and the body now **sinks** 6 cm into the hole instead of rising; the recovery is the existing 0.5 s. | `slip.ts`, `PlayerViews.ts` |
| Oil: surface | New texture: a lobed, spreading puddle with a run-off tongue, a dark wet stain on the road round it, a bright meniscus rim, petrol sheen, specular streaks, swerving tyre tracks and a splash crown. The caution-dash ring (which read as a target) is gone. | `render/textures.ts` |
| Pothole: surface | New texture and real height: broken, lit lip, an inner wall shaded for the scene's sun (west and south), a deep wet floor, big broken slabs and alligator cracks, and the loose spray-paint ring road crews draw (not a dashed ring). A low 3D ridge (instanced torus, casts a shadow into the hole at medium and above) makes it a recess in the road rather than a decal. Potholes are no longer rotated per tile so the lighting is consistent. | `render/textures.ts`, `render/views/TrapViews.ts` |
| Both: tell-apart | The pulsing ring over every live trap is kept (founder's earlier readability call) but thinner, and violet for oil and orange for a pothole, the colours the endgame warning already uses. | `render/views/OverlayViews.ts` |
| Debug | `renderer().debugRig(id)` returns the clip and slip kind now drawn (used by the new browser spec). | `GameRenderer.ts`, `PlayerViews.ts` |

**Cost.** One extra instanced mesh (the lip: 1 draw call, about 180 triangles per pothole), no new textures (the two trap textures are replaced at the same 256 px size), skid particles only while a fighter slides. Measured numbers are in `docs/screenshots/hazard-polish/README.md`.

**Still not done, and why.**
- A modelled `Slip` / `Trip` clip (skeleton animation authored in `tools/assets/rig.py`, regenerated GLBs): needs Blender, which is not in the cloud session. The procedural limb pose is a safe stand-in; a hand-keyed clip would add anticipation, a proper landing and a push-up that a sine-based pose cannot.
- The fighter's own skid sound / foot-scuff audio (the audio recipes were not touched).
- A per-tile ghost path (step 5 above).
- The three fighters share one bone layout, so the pose is identical per fighter; a heavier or lighter fall per archetype is an art decision.
