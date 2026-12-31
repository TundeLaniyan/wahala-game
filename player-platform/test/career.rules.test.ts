/** The pure career rules: the curve, the founder's constraints and every gate of the award decision (no database). */
import { describe, expect, it } from 'vitest';
import { BANNERS, validateBanners } from '../src/career/banners';
import {
  CAREER_RULES as R,
  decideAward,
  explainNoAward,
  levelForXp,
  maxLevel,
  progressFor,
  seatWon,
  validateRules,
  xpForLevel,
} from '../src/career/rules';
import type { MatchFacts, PlayerHistory, SeatFacts } from '../src/career/rules';

const match = (o: Partial<MatchFacts> = {}): MatchFacts => ({
  matchId: 'ROOM01-1:abcd',
  source: 'public',
  durationSec: 180,
  humans: 2,
  winnerSeat: 1,
  winnerTeam: null,
  draw: false,
  seat: 0,
  ...o,
});
const seat = (o: Partial<SeatFacts> = {}): SeatFacts => ({
  playerId: 'p',
  team: null,
  placement: 2,
  autopilotSeconds: 0,
  absentSeconds: 0,
  activeSeconds: 90,
  controlledByBotAtEnd: false,
  ...o,
});
const hist = (o: Partial<PlayerHistory> = {}): PlayerHistory => ({
  awardedInWindow: 0,
  repeatMin: null,
  ...o,
});

describe('the founder-approved table', () => {
  it('is valid, has 20 levels, and a win pays at most twice participation', () => {
    expect(validateRules(R)).toEqual([]);
    expect(maxLevel(R)).toBe(20);
    expect(R.participationXp + R.winBonusXp).toBeLessThanOrEqual(R.winMultiplierCap * R.participationXp);
    expect(R.winMultiplierCap).toBe(2);
  });

  it('puts the first banner at Level 3 after about 3-4 ordinary eligible matches', () => {
    const lvl3 = xpForLevel(R, 3);
    const matches = Math.ceil(lvl3 / R.participationXp); // participation only: the pessimistic player
    expect(matches).toBeGreaterThanOrEqual(3);
    expect(matches).toBeLessThanOrEqual(4);
    expect(Math.ceil(lvl3 / (R.participationXp + R.winBonusXp))).toBe(2); // the optimistic player (all wins)
    expect(BANNERS.find((b) => b.level === 3)).toBeDefined();
    expect(BANNERS.find((b) => b.level === 5)).toBeDefined();
    expect(validateBanners(R)).toEqual([]);
  });

  it('keeps every level reachable and strictly increasing', () => {
    let prev = -1;
    for (let l = 1; l <= maxLevel(R); l++) {
      const x = xpForLevel(R, l);
      expect(x).toBeGreaterThan(prev);
      expect(levelForXp(R, x)).toBe(l);
      if (l > 1) expect(levelForXp(R, x - 1)).toBe(l - 1);
      prev = x;
    }
    expect(levelForXp(R, 10 ** 9)).toBe(20);
    expect(levelForXp(R, -5)).toBe(1);
  });

  it('refuses tables that break the constraints', () => {
    expect(validateRules({ ...R, winBonusXp: 51 })).toContain(
      'a win must not pay more than the multiplier cap times participation',
    );
    expect(validateRules({ ...R, minHumans: 1 }).join()).toMatch(/practice/);
    expect(validateRules({ ...R, privateFactor: 1.5 }).join()).toMatch(/privateFactor/);
    expect(validateRules({ ...R, levelGaps: [100, 0] }).join()).toMatch(/level gap/);
    expect(validateRules({ ...R, daily: { ...R.daily, reducedUntil: 5 } }).join()).toMatch(/tiers/);
  });
});

describe('progress', () => {
  it('reports the position inside the level', () => {
    expect(progressFor(R, 0)).toMatchObject({
      level: 1,
      xpIntoLevel: 0,
      xpForNext: 100,
      xpToNext: 100,
      fraction: 0,
    });
    expect(progressFor(R, 150)).toMatchObject({ level: 2, xpIntoLevel: 50, xpToNext: 50, fraction: 0.5 });
    expect(progressFor(R, 200).level).toBe(3);
    const top = progressFor(R, xpForLevel(R, 20) + 999);
    expect(top).toMatchObject({ level: 20, maxed: true, fraction: 1, xpToNext: 0 });
  });
});

describe('the award decision', () => {
  it('pays participation and the win bonus in a public match', () => {
    expect(decideAward(R, match({ winnerSeat: 0 }), seat(), hist())).toMatchObject({
      eligible: true,
      participation: 50,
      winBonus: 50,
      total: 100,
      won: true,
    });
    expect(decideAward(R, match(), seat(), hist())).toMatchObject({ eligible: true, total: 50, won: false });
  });

  it('pays the approved private rates: 50 for a win, 25 for a loss or a draw', () => {
    const win = decideAward(R, match({ source: 'private', winnerSeat: 0 }), seat(), hist());
    expect(win).toMatchObject({ participation: 25, winBonus: 25, total: 50 });
    expect(win.reductions).toEqual(['private_match']);
    const loss = decideAward(R, match({ source: 'private' }), seat(), hist());
    expect(loss).toMatchObject({ participation: 25, winBonus: 0, total: 25 });
    const draw = decideAward(R, match({ source: 'private', winnerSeat: 0, draw: true }), seat(), hist());
    expect(draw).toMatchObject({ winBonus: 0, total: 25 });
  });

  it.each(['beta_test', 'simulated', 'unknown'] as const)('%s never pays', (source) => {
    expect(decideAward(R, match({ source }), seat(), hist())).toMatchObject({
      eligible: false,
      reason: 'not_career_match',
      total: 0,
    });
  });

  it('needs the minimum of distinct tracked humans', () => {
    expect(decideAward(R, match({ humans: 1 }), seat(), hist()).reason).toBe('practice_not_enough_humans');
    expect(decideAward(R, match({ humans: 0 }), seat(), hist()).reason).toBe('practice_not_enough_humans');
    expect(decideAward({ ...R, minHumans: 3 }, match({ humans: 2 }), seat(), hist()).reason).toBe(
      'practice_not_enough_humans',
    );
    expect(decideAward({ ...R, minHumans: 3 }, match({ humans: 3 }), seat(), hist()).eligible).toBe(true);
  });

  it('measures participation at the exact thresholds', () => {
    // 45 s of control in a 100 s match (45 %) is the minimum on both counts
    const m = match({ durationSec: 100 });
    expect(decideAward(R, m, seat({ autopilotSeconds: 55 }), hist()).eligible).toBe(true);
    expect(decideAward(R, m, seat({ autopilotSeconds: 55.1 }), hist()).reason).toBe('not_enough_play');
    expect(decideAward(R, m, seat({ absentSeconds: 55.1 }), hist()).reason).toBe('not_enough_play'); // absent time is not control either
    // the share: 40 % of 120 s = 48 s passes, 39 % (46.8 s) does not, though both are over 45 s
    const long = match({ durationSec: 120 });
    expect(decideAward(R, long, seat({ autopilotSeconds: 72 }), hist()).eligible).toBe(true);
    expect(decideAward(R, long, seat({ autopilotSeconds: 73.2 }), hist()).reason).toBe('not_enough_play');
    // activity
    expect(decideAward(R, match(), seat({ activeSeconds: 10 }), hist()).eligible).toBe(true);
    expect(decideAward(R, match(), seat({ activeSeconds: 9.9 }), hist()).reason).toBe('not_enough_play');
    // minimum match length
    expect(decideAward(R, match({ durationSec: 59 }), seat(), hist()).reason).toBe('match_too_short');
    expect(decideAward(R, match({ durationSec: 60 }), seat(), hist()).eligible).toBe(true);
  });

  it('cannot prove participation without the server’s measurements', () => {
    for (const k of ['autopilotSeconds', 'absentSeconds', 'activeSeconds', 'controlledByBotAtEnd'] as const)
      expect(decideAward(R, match(), seat({ [k]: null }), hist()).reason, k).toBe('unproven');
  });

  it('gives a player who was not in control at the end nothing, and the factor is configurable', () => {
    const quit = seat({ controlledByBotAtEnd: true, autopilotSeconds: 60 });
    expect(decideAward(R, match({ winnerSeat: 0 }), quit, hist())).toMatchObject({
      eligible: false,
      reason: 'left_early',
      total: 0,
    });
    expect(decideAward({ ...R, earlyQuitFactor: 0.5 }, match(), quit, hist()).total).toBe(25);
  });

  it('applies the daily tiers at their exact edges', () => {
    const at = (n: number) => decideAward(R, match(), seat(), hist({ awardedInWindow: n }));
    expect(at(0).total).toBe(50);
    expect(at(19).total).toBe(50); // the 20th match: full
    expect(at(20)).toMatchObject({ total: 25, reductions: ['daily_reduced'] }); // the 21st: reduced
    expect(at(39).total).toBe(25); // the 40th: reduced
    expect(at(40)).toMatchObject({ total: 5, reductions: ['daily_tail'] }); // the 41st: a small tail, not a stop
    expect(at(500).total).toBe(5);
    expect(at(500).eligible).toBe(true);
  });

  it('a tail that rounds to nothing says so honestly', () => {
    const d = decideAward(
      { ...R, daily: { ...R.daily, tailFactor: 0.01 } },
      match(),
      seat(),
      hist({ awardedInWindow: 40 }),
    );
    expect(d).toMatchObject({ eligible: false, reason: 'daily_limit', total: 0 });
  });

  it('reduces repeat opponents only when EVERY other human is a repeat', () => {
    expect(decideAward(R, match(), seat(), hist({ repeatMin: 2 })).total).toBe(50);
    expect(decideAward(R, match(), seat(), hist({ repeatMin: 3 }))).toMatchObject({
      total: 12,
      reductions: ['repeat_opponents'],
    });
    expect(decideAward(R, match(), seat(), hist({ repeatMin: null })).total).toBe(50);
  });

  it('stacks the reductions multiplicatively and rounds down', () => {
    const d = decideAward(
      R,
      match({ source: 'private' }),
      seat(),
      hist({ awardedInWindow: 25, repeatMin: 9 }),
    );
    expect(d.total).toBe(Math.floor(50 * 0.5 * 0.5 * 0.25));
    expect(d.reductions).toEqual(['private_match', 'daily_reduced', 'repeat_opponents']);
  });

  it('decides a win by the winning team in team matches, and a draw is nobody’s win', () => {
    expect(seatWon(match({ winnerTeam: 1, winnerSeat: null }), seat({ team: 1 }))).toBe(true);
    expect(seatWon(match({ winnerTeam: 1, winnerSeat: null }), seat({ team: 0 }))).toBe(false);
    expect(seatWon(match({ winnerSeat: 0, draw: true }), seat())).toBe(false);
    expect(seatWon(match({ winnerSeat: null, winnerTeam: null }), seat())).toBe(false);
  });

  it('stores the factors it used, so any payout can be explained later', () => {
    const f = decideAward(
      R,
      match({ source: 'private' }),
      seat({ autopilotSeconds: 30 }),
      hist({ awardedInWindow: 3, repeatMin: 1 }),
    ).factors;
    expect(f).toMatchObject({
      rulesVersion: R.version,
      source: 'private',
      humans: 2,
      sourceFactor: 0.5,
      awardedInWindow: 3,
      repeatMin: 1,
      controlSeconds: 150,
    });
  });

  it('every no-award reason has a short, honest sentence that never mentions a reward earned', () => {
    for (const r of [
      'practice_not_enough_humans',
      'not_career_match',
      'match_too_short',
      'not_enough_play',
      'left_early',
      'unproven',
      'daily_limit',
      'career_off',
    ] as const) {
      const t = explainNoAward(r);
      expect(t.length).toBeGreaterThan(10);
      expect(t).toMatch(/not awarded|no XP|switched off/i);
    }
    expect(explainNoAward('practice_not_enough_humans')).toMatch(/^PRACTICE MATCH — Career XP not awarded/);
  });
});
