/**
 * Career XP rules (beta): PURE functions of data. No database, no clock, no randomness, no I/O: everything a decision depends on
 * is passed in, so every threshold below is unit-tested and tunable by editing ONE table.
 *
 * Versioning: every ledger row and every match summary stores the `version` of the rules that produced it, together with the
 * factors that were applied. A later rules version changes what FUTURE matches pay; it never rewrites a stored amount. Levels
 * are derived from the stored XP total with the current table (so retuning the curve moves level numbers, never XP), and a banner
 * once granted is never taken back.
 *
 * These are closed-beta rules, not permanent public competitive rules: nothing here grants power (banners are cosmetic), and there
 * is no ranking, rating, currency or purchase anywhere in this module.
 */

/** Where a match came from, as stamped by the MATCH SERVER (never by a client). Anything else is `unknown` and never pays. */
export type MatchSource = 'public' | 'private' | 'beta_test' | 'simulated' | 'unknown';
export const MATCH_SOURCES: readonly MatchSource[] = [
  'public',
  'private',
  'beta_test',
  'simulated',
  'unknown',
];
/** The only sources that may ever write an XP row (the ledger's CHECK constraint says the same). */
export const CAREER_SOURCES: readonly MatchSource[] = ['public', 'private'];

export interface CareerRules {
  version: string;
  /** XP needed to GO FROM level n TO level n+1 (index 0 = level 1 -> 2). `maxLevel - 1` entries. */
  levelGaps: readonly number[];
  /** XP for finishing an eligible public match (the participation row). */
  participationXp: number;
  /** Extra XP for a win. `participationXp + winBonusXp` must stay at or below `winMultiplierCap * participationXp`. */
  winBonusXp: number;
  winMultiplierCap: number;
  /** What a private match pays relative to a public one, participation and win bonus alike (founder rates: 50 for a win, 25 otherwise). */
  privateFactor: number;
  /** Distinct, platform-tracked human players needed in the match (public and private alike). One human + bots is practice. */
  minHumans: number;
  /** A match shorter than this is not a real match (everybody eliminated at once, a crash, a forced abort). */
  minMatchSeconds: number;
  /** Seconds the human actually controlled the fighter (match time minus bot-controlled and absent time). */
  minControlSeconds: number;
  /** ... and as a share of the match. */
  minControlFraction: number;
  /** Seconds in which the human's input actually did something (a direction held or a button pressed). Stops AFK farming. */
  minActiveSeconds: number;
  /** Multiplier for a player who was not in control at the end (left for good, or never came back inside the 30 s window). 0 = nothing. */
  earlyQuitFactor: number;
  /** Rolling window for the daily limits, in hours. */
  dailyWindowHours: number;
  /** Awarded matches in the window: up to `fullUntil` pay normally, up to `reducedUntil` pay `reducedFactor`, after that `tailFactor`. */
  daily: { fullUntil: number; reducedUntil: number; reducedFactor: number; tailFactor: number };
  /** Repeat-opponent protection (see `repeatMin`). */
  repeat: { freeMatches: number; factor: number };
}

/**
 * The numbers the founder approved for the beta (docs/CAREER_STAGE_B.md): public win 100, public loss or draw 50, private win 50, private
 * loss or draw 25, early quit / test / bots-only 0. `career-beta-2` differs from `career-beta-1` only in the private win bonus.
 */
export const CAREER_RULES: CareerRules = {
  version: 'career-beta-2',
  // 20 levels. Level 3 = 200 XP = about 4 participations or 2-3 matches with a win; level 5 = 475 XP.
  levelGaps: [100, 100, 125, 150, 175, 200, 225, 250, 275, 300, 325, 350, 375, 400, 400, 400, 400, 400, 400],
  participationXp: 50,
  winBonusXp: 50, // a win pays 100 = exactly twice participation (the founder's ceiling)
  winMultiplierCap: 2,
  privateFactor: 0.5,
  minHumans: 2,
  minMatchSeconds: 60,
  minControlSeconds: 45,
  minControlFraction: 0.4,
  minActiveSeconds: 10,
  earlyQuitFactor: 0,
  dailyWindowHours: 24,
  daily: { fullUntil: 20, reducedUntil: 40, reducedFactor: 0.5, tailFactor: 0.1 },
  repeat: { freeMatches: 3, factor: 0.25 },
};

export const maxLevel = (r: CareerRules): number => r.levelGaps.length + 1;

/** Sanity of a rules table: tests call it, and the platform refuses to start on a table that breaks the founder's constraints. */
export function validateRules(r: CareerRules): string[] {
  const bad: string[] = [];
  if (!r.version) bad.push('version is empty');
  if (r.levelGaps.length < 1 || r.levelGaps.some((g) => !Number.isInteger(g) || g <= 0))
    bad.push('every level gap must be a positive whole number');
  if (r.participationXp <= 0 || r.winBonusXp < 0)
    bad.push('participation must be positive, the win bonus not negative');
  if (r.participationXp + r.winBonusXp > r.winMultiplierCap * r.participationXp)
    bad.push('a win must not pay more than the multiplier cap times participation');
  for (const [k, v] of [
    ['privateFactor', r.privateFactor],
    ['minControlFraction', r.minControlFraction],
    ['earlyQuitFactor', r.earlyQuitFactor],
    ['daily.reducedFactor', r.daily.reducedFactor],
    ['daily.tailFactor', r.daily.tailFactor],
    ['repeat.factor', r.repeat.factor],
  ] as const)
    if (v < 0 || v > 1) bad.push(`${k} must be between 0 and 1`);
  if (r.minHumans < 2) bad.push('minHumans must be at least 2 (one human with bots is practice)');
  if (r.daily.fullUntil < 0 || r.daily.reducedUntil < r.daily.fullUntil)
    bad.push('daily tiers must not shrink');
  return bad;
}

// ---------------------------------------------------------------------------------------------------- levels

/** Total XP at which `level` is reached (level 1 = 0). */
export function xpForLevel(r: CareerRules, level: number): number {
  const lv = Math.min(Math.max(1, Math.floor(level)), maxLevel(r));
  let sum = 0;
  for (let i = 0; i < lv - 1; i++) sum += r.levelGaps[i]!;
  return sum;
}

export function levelForXp(r: CareerRules, xp: number): number {
  const total = Math.max(0, Math.floor(xp));
  let level = 1;
  let need = 0;
  for (const gap of r.levelGaps) {
    need += gap;
    if (total < need) break;
    level++;
  }
  return level;
}

export interface LevelProgress {
  level: number;
  maxed: boolean;
  /** XP earned inside this level, and what this level needs in total (both 0 at the top). */
  xpIntoLevel: number;
  xpForNext: number;
  xpToNext: number;
  /** 0..1, for the progress bar (1 at the top level). */
  fraction: number;
}

export function progressFor(r: CareerRules, xp: number): LevelProgress {
  const total = Math.max(0, Math.floor(xp));
  const level = levelForXp(r, total);
  if (level >= maxLevel(r))
    return { level, maxed: true, xpIntoLevel: 0, xpForNext: 0, xpToNext: 0, fraction: 1 };
  const base = xpForLevel(r, level);
  const gap = r.levelGaps[level - 1]!;
  return {
    level,
    maxed: false,
    xpIntoLevel: total - base,
    xpForNext: gap,
    xpToNext: base + gap - total,
    fraction: (total - base) / gap,
  };
}

// ---------------------------------------------------------------------------------------------------- the award decision

/** What the platform knows about ONE human seat of a finished match. All of it comes from the match server's signed report. */
export interface SeatFacts {
  /** The seat belongs to a platform player the platform admitted with its own ticket. */
  playerId: string;
  team: number | null;
  placement: number | null;
  /** Null when the server did not report the measurement (an older server): treated as "cannot prove participation". */
  autopilotSeconds: number | null;
  absentSeconds: number | null;
  activeSeconds: number | null;
  controlledByBotAtEnd: boolean | null;
}

export interface MatchFacts {
  matchId: string;
  source: MatchSource;
  durationSec: number;
  /** Distinct platform players with a ticket among the participants (not seats, not anonymous guests, not bots). */
  humans: number;
  winnerSeat: number | null;
  winnerTeam: number | null;
  draw: boolean | null;
  /** The seat of the player being decided, to compare with `winnerSeat`. */
  seat: number;
}

/** What the database says about this player's recent history (read inside the same transaction, after taking the player's lock). */
export interface PlayerHistory {
  /** Matches that paid this player XP inside the rolling window, not counting this one. */
  awardedInWindow: number;
  /**
   * Over the OTHER humans of this match: the smallest number of earlier awarded matches in the window that this player shared with
   * one of them. Null when there is no other human. One fresh opponent among the humans makes a match ordinary; farming needs the
   * same few people every time.
   */
  repeatMin: number | null;
}

export type ReasonCode =
  | 'awarded'
  | 'not_career_match' // beta test, simulated or an unproven source
  | 'practice_not_enough_humans' // fewer than `minHumans` tracked players
  | 'match_too_short'
  | 'not_enough_play' // bot-controlled / absent / idle for too much of the match
  | 'left_early'
  | 'unproven' // the server did not report what this seat did
  | 'daily_limit' // the reduced rate paid nothing after rounding
  | 'career_off'; // the platform's career switch is off (kill switch)

export type Reduction = 'private_match' | 'daily_reduced' | 'daily_tail' | 'repeat_opponents' | 'left_early';

export interface Decision {
  eligible: boolean;
  reason: ReasonCode;
  participation: number;
  winBonus: number;
  total: number;
  won: boolean;
  reductions: Reduction[];
  /** The numbers the decision used, stored with the ledger rows so any payout can be explained later. */
  factors: {
    rulesVersion: string;
    source: MatchSource;
    humans: number;
    controlSeconds: number | null;
    controlFraction: number | null;
    activeSeconds: number | null;
    sourceFactor: number;
    dailyFactor: number;
    repeatFactor: number;
    quitFactor: number;
    awardedInWindow: number;
    repeatMin: number | null;
  };
}

/** Did this seat win? The server reports the winner seat, or the winning team in a team match; a draw is nobody's win. */
export function seatWon(m: MatchFacts, s: SeatFacts): boolean {
  if (m.draw === true) return false;
  if (m.winnerTeam !== null && s.team !== null) return s.team === m.winnerTeam;
  return m.winnerSeat !== null && m.winnerSeat === m.seat;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

export function decideAward(r: CareerRules, m: MatchFacts, s: SeatFacts, h: PlayerHistory): Decision {
  const won = seatWon(m, s);
  const control =
    s.autopilotSeconds === null || s.absentSeconds === null
      ? null
      : Math.max(0, m.durationSec - s.autopilotSeconds - s.absentSeconds);
  const controlFraction =
    control === null || m.durationSec <= 0 ? null : Math.min(1, control / m.durationSec);
  const factors: Decision['factors'] = {
    rulesVersion: r.version,
    source: m.source,
    humans: m.humans,
    controlSeconds: control === null ? null : round1(control),
    controlFraction: controlFraction === null ? null : Math.round(controlFraction * 1000) / 1000,
    activeSeconds: s.activeSeconds,
    sourceFactor: 0,
    dailyFactor: 1,
    repeatFactor: 1,
    quitFactor: 1,
    awardedInWindow: h.awardedInWindow,
    repeatMin: h.repeatMin,
  };
  const no = (reason: ReasonCode): Decision => ({
    eligible: false,
    reason,
    participation: 0,
    winBonus: 0,
    total: 0,
    won,
    reductions: [],
    factors,
  });

  // 1. provenance: fail closed. Only a match the server itself stamped public or private can ever pay.
  if (m.source !== 'public' && m.source !== 'private') return no('not_career_match');
  // 2. at least two distinct tracked humans: one human with bots is practice
  if (m.humans < r.minHumans) return no('practice_not_enough_humans');
  if (m.durationSec < r.minMatchSeconds) return no('match_too_short');
  // 3. meaningful, measured human participation
  if (
    control === null ||
    controlFraction === null ||
    s.activeSeconds === null ||
    s.controlledByBotAtEnd === null
  )
    return no('unproven');
  if (
    control < r.minControlSeconds ||
    controlFraction < r.minControlFraction ||
    s.activeSeconds < r.minActiveSeconds
  )
    return no('not_enough_play');

  const reductions: Reduction[] = [];
  factors.sourceFactor = m.source === 'private' ? r.privateFactor : 1;
  if (m.source === 'private') reductions.push('private_match');

  // 4. a deliberate early quit (or a window that expired for good) does not get normal completion XP
  if (s.controlledByBotAtEnd) {
    factors.quitFactor = r.earlyQuitFactor;
    reductions.push('left_early');
    if (r.earlyQuitFactor <= 0) return { ...no('left_early'), reductions, factors };
  }

  // 5. daily limits: normal, then reduced, then a small tail (never an abrupt full stop during the beta)
  const n = h.awardedInWindow + 1;
  if (n > r.daily.reducedUntil) {
    factors.dailyFactor = r.daily.tailFactor;
    reductions.push('daily_tail');
  } else if (n > r.daily.fullUntil) {
    factors.dailyFactor = r.daily.reducedFactor;
    reductions.push('daily_reduced');
  }

  // 6. the same few people again and again
  if (h.repeatMin !== null && h.repeatMin >= r.repeat.freeMatches) {
    factors.repeatFactor = r.repeat.factor;
    reductions.push('repeat_opponents');
  }

  const f = factors.sourceFactor * factors.dailyFactor * factors.repeatFactor * factors.quitFactor;
  const participation = Math.floor(r.participationXp * f);
  // the win bonus shrinks by the same factors as the participation row (a private match by `privateFactor`)
  const winBonus = won ? Math.floor(r.winBonusXp * f) : 0;
  const total = participation + winBonus;
  if (total <= 0) return { ...no('daily_limit'), reductions, factors };
  return { eligible: true, reason: 'awarded', participation, winBonus, total, won, reductions, factors };
}

/** The text the results panel shows when no XP was paid. Short and accurate; never implies a reward. */
export function explainNoAward(reason: ReasonCode): string {
  switch (reason) {
    case 'awarded':
      return '';
    case 'practice_not_enough_humans':
      return 'PRACTICE MATCH — Career XP not awarded. Career XP needs at least two real players.';
    case 'not_career_match':
      return 'TEST MATCH — Career XP not awarded.';
    case 'match_too_short':
      return 'Match too short — Career XP not awarded.';
    case 'not_enough_play':
      return 'Not enough active play — Career XP not awarded.';
    case 'left_early':
      return 'You left before the end — Career XP not awarded.';
    case 'unproven':
      return 'Career XP not awarded: this match could not be verified.';
    case 'daily_limit':
      return 'Daily Career XP limit reached — no XP for this match.';
    case 'career_off':
      return 'Career XP is switched off on this server — no XP for this match.';
  }
}
