# Hazard visual polish: before / after evidence

Captured by `scripts/trap-shots.mjs` on the real game (Lekki Roadworks, `?debug&nobots`), at the normal gameplay camera, with the
simulation frozen and stepped by the debug hook and the RENDER clock advanced by hand (Playwright fake clock), so each frame is
the same every run. `before` is `25cc61c4` (the Stage A branch), `after` is this branch. Software WebGL (SwiftShader).

| Sheet | What it shows |
| --- | --- |
| `sheet-oil-desktop-high.png` / `sheet-pothole-desktop-high.png` | 1280x720, high graphics, crop of the gameplay frame around the trap, 4 phases: approach, onset (+2 ticks), mid-fall, getting up. Top row before, bottom row after. |
| `sheet-oil-mobile-low.png` / `sheet-pothole-mobile-low.png` | 844x390 touch phone, **low** graphics, same phases. |
| `before/*-3-*.png`, `after/*-3-*.png` | The full 1280x720 frame of the mid-fall phase (HUD included), for scale. |

Read the sheets at full size: at the phone camera one tile is about 50 px and the fighter about 70 px tall.

## Pose over time (from `slipPose` / `slipLimbs`, degrees, render seconds since the fall began)

Oil (body tilt is the existing curve; the limbs are new):

| t | weight | tilt | lift m | thigh L | thigh R | shin R | upper arm L |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0.04 | 0.44 | -30 | 0.044 | -25 | -10 | 23 | -36 |
| 0.08 | 0.75 | -52 | 0.075 | -40 | -20 | 39 | -56 |
| 0.16 | 1.00 | -69 | 0.100 | -58 | -22 | 52 | -70 |
| 0.50 | 1.00 | -69 | 0.100 | -55 | -25 | 52 | -108 |
| get-up +0.1 | 0.90 | -62 | 0.184 | -61 | -11 | 47 | -63 |
| get-up +0.25 | 0.50 | -34 | 0.210 | -27 | -13 | 26 | -45 |
| get-up +0.4 | 0.10 | -7 | 0.104 | -7 | -1 | 5 | -12 |
| get-up +0.5 | 0 | 0 | 0 | 0 | 0 | 0 | 0 (upright) |

Pothole: tilt peaks at +34 deg forward and the body sinks 6 cm (lift -0.060 m) by t = 0.16 s, arms thrown to about -128 deg, trailing
shin bent; the same 0.5 s eased get-up ends upright. The `Stumble` clip is stretched to the sim's daze (36 ticks = 0.6 s).

## Renderer cost, same scene before / after (draw calls, triangles, textures; geometries)

| Case | Before | After |
| --- | --- | --- |
| Oil, desktop high, approach | 500 / 1,038,202 / 222; 190 | 500 / 1,038,202 / 222; 191 |
| Oil, desktop high, mid-fall | 507 / 1,038,240 / 223; 192 | 508 / 1,038,254 / 223; 193 (38 particles at peak) |
| Pothole, desktop high, approach | 502 / 1,038,346 / 222; 190 | 504 / 1,038,706 / 222; 191 (+360 triangles: the lip) |
| Oil, phone low, mid-fall | 240 / 386,776 / 168; 191 | 241 / 386,790 / 168; 192 (19 particles at peak, one-to-two puffs per 0.08 s) |
| Pothole, phone low, mid-fall | 244 / 386,854 / 168; 191 | 245 / 387,034 / 168; 192 |

At most +2 draw calls, +0.04 % triangles, no new textures. Frame time was not measured: software WebGL in this container is not a
phone GPU, so a real-device check is still open.

## Clip / slip state read from the renderer (`renderer().debugRig(0)`), after

approach `Run` / none, onset `Idle` / `oil` (oil) or `Stumble` / `pothole` (pothole), mid-fall `Idle` / `oil` or `Dazed` / `pothole`.
The run clip never plays while the fall lasts. (The "before" build has no such hook.)
