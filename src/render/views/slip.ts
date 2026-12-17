/**
 * The slip / stumble pose of a fighter who stepped on a floor trap. Presentation only: the sim decides how long
 * the slide or the daze lasts (`Player.slide`, `Player.dazedUntil`); this module only turns "still down?" into a
 * body tilt that falls in fast, stays down, then gets back up to standing.
 *  - oil: the feet shoot out and the fighter lands on their back (pitch back, a little wobble, a small lift);
 *  - pothole: the foot drops into the hole and they pitch forward, arms out to break the fall;
 *  - knockdown (GLOBAL KNOCKDOWN): hit on the head, flat on the back for the sim's whole knockdown.
 */
import type { LimbBone, LimbPose } from '../assets/rigged';

export type SlipKind = 'oil' | 'pothole' | 'knockdown';

/** Seconds to go down, and to get back on their feet. */
export const SLIP_DOWN_S = 0.16;
export const SLIP_RECOVER_S = 0.5;
/** A slip never lasts longer than this whatever the sim says (a safety net for the visual only). */
export const SLIP_MAX_S = 2.2;
/** ... and a knockdown (tuned up to 3 s) never longer than this. */
export const KNOCKDOWN_MAX_S = 3.8;

export interface SlipState {
  kind: SlipKind;
  /** Render time (seconds) the slip began. */
  start: number;
  /** Render time the fighter stopped being down (null while still down). */
  endedAt: number | null;
  /** Oil only: stay down until this render time (the sim clears `slide` as the last slid tile begins). */
  holdUntil: number;
}

export interface SlipPose {
  /** Radians about the body's own X axis (negative = backwards). */
  pitch: number;
  /** Radians of side wobble. */
  roll: number;
  /** Metres the body is lifted (feet leaving the ground, then the hop back up). */
  lift: number;
  /** The fighter is standing again: drop the state. */
  done: boolean;
}

const smooth = (k: number): number => k * k * (3 - 2 * k);

/** How far down the fighter is, 0 (standing) .. 1 (fully down), with the same fall-in and get-up curve as `slipPose`. */
export function slipWeight(s: SlipState, time: number): number {
  const down = Math.min(1, Math.max(0, (time - s.start) / SLIP_DOWN_S));
  let amt = 1 - (1 - down) * (1 - down);
  if (s.endedAt !== null) amt *= 1 - smooth(Math.min(1, (time - s.endedAt) / SLIP_RECOVER_S));
  return amt;
}

export type { LimbBone, LimbPose };

const RAD = Math.PI / 180;
/** Scales a pose given in degrees to a `LimbPose` in radians (weight 0 = no change at all). */
function limbs(weight: number, deg: Record<string, readonly [number, number, number]>): LimbPose {
  const out: Record<string, readonly [number, number, number]> = {};
  for (const [bone, [x, y, z]] of Object.entries(deg))
    out[bone] = [x * RAD * weight, y * RAD * weight, z * RAD * weight];
  return out as LimbPose;
}

/**
 * What the legs and arms do while the body is down, so the fighter looks like they lost their footing instead of
 * running while tilted (the run clip is not played during a slip, see `slipHoldsLoop`):
 *  - oil: one leg shoots forward, the other trails bent, the feet scrabble for grip and the arms flail out for balance;
 *  - pothole: the foot catches (that leg trails, knee bent) and both arms are thrown forward to break the fall;
 *  - knockdown: arms and legs fall limp.
 * `t` is the render seconds since the slip began; `weight` is `slipWeight`. Presentation only.
 */
export function slipLimbs(kind: SlipKind, t: number, weight: number): LimbPose {
  if (weight <= 0) return {};
  if (kind === 'oil') {
    const scrabble = Math.sin(t * 17) * 9;
    const flail = Math.sin(t * 11) * 22;
    return limbs(weight, {
      thigh_L: [-62 + scrabble, 0, 4],
      shin_L: [16, 0, 0],
      foot_L: [-14, 0, 0],
      thigh_R: [-18 - scrabble, 0, -6],
      shin_R: [52, 0, 0],
      foot_R: [16, 0, 0],
      upperarm_L: [-92 + flail, 0, 58],
      upperarm_R: [-70 - flail, 0, -58],
      forearm_L: [-26, 0, 0],
      forearm_R: [-34, 0, 0],
      chest: [-10, 0, 0],
      head: [-16, 0, 0],
    });
  }
  if (kind === 'pothole') {
    const jolt = Math.sin(t * 24) * 3 * Math.max(0, 1 - t * 2);
    return limbs(weight, {
      thigh_R: [-30, 0, 0],
      shin_R: [10, 0, 0],
      thigh_L: [26, 0, 0],
      shin_L: [64, 0, 0],
      foot_L: [30, 0, 0],
      upperarm_L: [-128 + jolt, 0, 20],
      upperarm_R: [-122 - jolt, 0, -20],
      forearm_L: [-10, 0, 0],
      forearm_R: [-10, 0, 0],
      spine: [20, 0, 0],
      chest: [10, 0, 0],
      head: [-14, 0, 0],
    });
  }
  return limbs(weight, {
    thigh_L: [-30, 0, 10],
    thigh_R: [-18, 0, -12],
    shin_L: [40, 0, 0],
    shin_R: [30, 0, 0],
    upperarm_L: [-40, 0, 62],
    upperarm_R: [-40, 0, -62],
    head: [-14, 0, 0],
  });
}

/**
 * The run clip must not play while a fighter is slipping: the sim keeps them MOVING (the slide carries them two tiles, the
 * trip carries the step), so without this the legs kept pumping through the fall. A slip, or a slide the sim reports
 * before the first frame of it is drawn, holds the standing loop instead and `slipLimbs` bends the limbs.
 */
export function slipHoldsLoop(slip: SlipState | null, pending: SlipKind | null, sliding: boolean): boolean {
  return slip !== null || pending !== null || sliding;
}

/** `fallen`: the sim still has the fighter sliding / dazed. Stamps `endedAt` the first time it is false. */
export function slipPose(s: SlipState, time: number, fallen: boolean): SlipPose {
  const down = Math.min(1, Math.max(0, (time - s.start) / SLIP_DOWN_S));
  const timedOut = time - s.start > (s.kind === 'knockdown' ? KNOCKDOWN_MAX_S : SLIP_MAX_S);
  if ((!fallen || timedOut) && s.endedAt === null) s.endedAt = time;
  const oil = s.kind === 'oil' || s.kind === 'knockdown';
  const peakPitch = s.kind === 'knockdown' ? -1.5 : oil ? -1.2 : 0.6;
  // a pothole drops the foot into the hole (the body sinks a little); the others lift off the ground
  const peakLift = s.kind === 'knockdown' ? 0.14 : oil ? 0.1 : -0.06;
  let amt = 1 - (1 - down) * (1 - down);
  let hop = 0;
  if (s.endedAt !== null) {
    const k = Math.min(1, (time - s.endedAt) / SLIP_RECOVER_S);
    if (k >= 1) return { pitch: 0, roll: 0, lift: 0, done: true };
    amt *= 1 - smooth(k);
    hop = Math.sin(k * Math.PI) * (oil ? 0.16 : 0.06);
  }
  return {
    pitch: peakPitch * amt,
    roll: (oil ? 0.14 : 0.08) * amt * Math.sin(time * 20),
    lift: peakLift * amt + hop,
    done: false,
  };
}
