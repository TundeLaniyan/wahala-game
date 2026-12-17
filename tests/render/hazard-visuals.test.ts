import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, ticks } from '../../src/sim';
import {
  SLIP_DOWN_S,
  SLIP_RECOVER_S,
  slipHoldsLoop,
  slipLimbs,
  slipPose,
  slipWeight,
} from '../../src/render/views/slip';
import type { SlipKind, SlipState } from '../../src/render/views/slip';

const state = (kind: SlipKind): SlipState => ({ kind, start: 10, endedAt: null, holdUntil: 10 });
const DEG = 180 / Math.PI;
const deg = (v: readonly [number, number, number] | undefined, axis: 0 | 1 | 2): number =>
  v ? v[axis] * DEG : NaN;

describe('hazard visuals: the weight of a slip is the same fall-in / get-up curve as the body tilt', () => {
  it('0 standing, 1 once down, back to 0 exactly SLIP_RECOVER_S after the sim frees the fighter', () => {
    const s = state('oil');
    expect(slipWeight(s, 10)).toBe(0);
    expect(slipWeight(s, 10 + SLIP_DOWN_S)).toBe(1);
    expect(slipWeight(s, 12)).toBe(1); // still down while the sim says so: no timer of its own
    slipPose(s, 12.4, false); // the sim lets go: stamps endedAt
    expect(slipWeight(s, 12.4)).toBeCloseTo(1, 5);
    expect(slipWeight(s, 12.4 + SLIP_RECOVER_S / 2)).toBeLessThan(1);
    expect(slipWeight(s, 12.4 + SLIP_RECOVER_S / 2)).toBeGreaterThan(0);
    expect(slipWeight(s, 12.4 + SLIP_RECOVER_S)).toBe(0);
  });

  it('the oil tilt is exactly its peak times that weight (limbs and tilt cannot drift apart)', () => {
    const s = state('oil');
    for (const t of [10.05, 10.12, 10.4])
      expect(slipPose(s, t, true).pitch).toBeCloseTo(-1.2 * slipWeight(s, t), 6);
  });
});

describe('hazard visuals: oil slide - the legs and arms show a loss of balance, not a run', () => {
  const full = slipLimbs('oil', 0.3, 1);

  it('nothing is bent at weight 0, and the bend scales smoothly with the weight', () => {
    expect(slipLimbs('oil', 0.3, 0)).toEqual({});
    const half = slipLimbs('oil', 0.3, 0.5);
    expect(deg(half.thigh_L, 0)).toBeCloseTo(deg(full.thigh_L, 0) / 2, 4);
    expect(deg(half.upperarm_L, 2)).toBeCloseTo(deg(full.upperarm_L, 2) / 2, 4);
  });

  it('one leg is shot far forward and the other trails with a bent knee (a skid, not a stride)', () => {
    expect(deg(full.thigh_L, 0)).toBeLessThan(-45); // hip flexed: leg out in front
    expect(deg(full.thigh_R, 0)).toBeGreaterThan(-40);
    expect(deg(full.shin_R, 0)).toBeGreaterThan(35); // trailing knee bent
    expect(deg(full.thigh_L, 0)).toBeLessThan(deg(full.thigh_R, 0) - 20); // the two legs clearly differ
  });

  it('both arms are thrown up and out for balance', () => {
    for (const side of ['L', 'R'] as const) {
      expect(deg(full[`upperarm_${side}`], 0)).toBeLessThan(-45); // raised
      expect(Math.abs(deg(full[`upperarm_${side}`], 2))).toBeGreaterThan(40); // splayed
    }
  });

  it('the feet scrabble: the legs keep moving about their pose while the slide lasts', () => {
    const a = deg(slipLimbs('oil', 0.1, 1).thigh_L, 0);
    const b = deg(slipLimbs('oil', 0.2, 1).thigh_L, 0);
    expect(Math.abs(a - b)).toBeGreaterThan(1);
    // ... but never swing through a full stride: it stays a clearly-out, small-amplitude scrabble
    for (let t = 0; t < 2; t += 0.05) expect(deg(slipLimbs('oil', t, 1).thigh_L, 0)).toBeLessThan(-45);
  });
});

describe('hazard visuals: pothole stumble', () => {
  const full = slipLimbs('pothole', 0.2, 1);

  it('the caught foot trails with a bent knee while the other leg catches the step', () => {
    expect(deg(full.shin_L, 0)).toBeGreaterThan(45);
    expect(deg(full.thigh_L, 0)).toBeGreaterThan(10); // trailing
    expect(deg(full.thigh_R, 0)).toBeLessThan(-20); // catching forward
  });

  it('both arms are thrown forward to break the fall, and the body folds forward', () => {
    expect(deg(full.upperarm_L, 0)).toBeLessThan(-100);
    expect(deg(full.upperarm_R, 0)).toBeLessThan(-100);
    expect(deg(full.spine, 0)).toBeGreaterThan(10);
  });

  it('the body sinks into the hole while down (oil and knockdown lift it, a pothole lowers it)', () => {
    const s = state('pothole');
    expect(slipPose(s, 10 + SLIP_DOWN_S, true).lift).toBeLessThan(0);
    expect(slipPose(state('oil'), 10 + SLIP_DOWN_S, true).lift).toBeGreaterThan(0);
  });

  it('the recovery is the existing one: the same length, ending exactly upright', () => {
    const s = state('pothole');
    slipPose(s, 10.7, false);
    expect(slipPose(s, 10.7 + SLIP_RECOVER_S, false)).toEqual({ pitch: 0, roll: 0, lift: 0, done: true });
  });
});

describe('hazard visuals: the run clip is held off for the whole fall', () => {
  it('slipping (a slip in progress, one about to start, or a slide the sim reports) holds the loop; walking does not', () => {
    expect(slipHoldsLoop(null, null, false)).toBe(false);
    expect(slipHoldsLoop(state('oil'), null, false)).toBe(true);
    expect(slipHoldsLoop(null, 'pothole', false)).toBe(true);
    expect(slipHoldsLoop(null, null, true)).toBe(true);
  });

  it('a knockdown leaves the limp pose to the existing clip and bends the limbs too', () => {
    expect(Object.keys(slipLimbs('knockdown', 0.2, 1)).length).toBeGreaterThan(4);
  });
});

describe('hazard visuals change what is drawn and nothing else', () => {
  it('the trap rules are exactly the audited ones: oil slides two tiles, a pothole dazes for 0.6 s, no damage', () => {
    expect(DEFAULT_CONFIG.hazards.oilSlideTiles).toBe(2);
    expect(DEFAULT_CONFIG.hazards.potholeStumbleTicks).toBe(ticks(0.6));
    expect(Object.keys(DEFAULT_CONFIG.hazards).filter((k) => /damage|kill|lethal|slow/i.test(k))).toEqual([]);
  });

  it('the files that draw the traps never write simulation state', () => {
    const forbidden =
      /(\.slide\s*=[^=]|\.dazedUntil\s*=[^=]|\.stepRemaining\s*=[^=]|floorHazards\s*(\[[^\]]*\]\s*)?=[^=]|\.tiles\s*\[[^\]]*\]\s*=[^=]|\.generators\.(push|splice)|\.flames\.(push|splice))/;
    for (const file of [
      'src/render/views/slip.ts',
      'src/render/views/TrapViews.ts',
      'src/render/views/PlayerViews.ts',
      'src/render/assets/rigged.ts',
    ]) {
      const src = readFileSync(file, 'utf8')
        .split('\n')
        .filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*') && !l.trim().startsWith('/*'))
        .join('\n');
      expect(src, file).not.toMatch(forbidden);
    }
  });

  it('every limb bone the slip bends exists in the rig the clips are built for', () => {
    const rig = readFileSync('tools/assets/rig.py', 'utf8');
    const bones = new Set<string>();
    for (const kind of ['oil', 'pothole', 'knockdown'] as const)
      for (const b of Object.keys(slipLimbs(kind, 0.2, 1))) bones.add(b);
    for (const b of bones) expect(rig, b).toContain(`"${b}"`);
  });
});
