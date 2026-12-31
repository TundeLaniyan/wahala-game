/**
 * Career XP, levels and banners: the ONLY writer of `career_profiles`, `xp_ledger`, `career_unlocks` and `career_match_summaries`.
 *
 * XP enters through exactly one door: `awardForMatch`, called by `MatchService.finished` INSIDE the transaction that records the match
 * server's signed report. It reads facts the server measured (source, who played how long, who won), never a number a client sent.
 * Because it shares that transaction:
 *   - a duplicate delivery of the same report returns before this code runs (first finish wins), and the ledger's UNIQUE
 *     (player, match, reason) is a second, independent barrier;
 *   - the match record and the XP appear together or not at all (a failure rolls both back and the match server retries);
 *   - each player's profile row is locked (`FOR UPDATE`, in id order) while their history is read and their XP written, so two
 *     matches that finish at once cannot both be counted as "match 20 of the day".
 *
 * Clients can only READ their career and EQUIP a banner they own (`equip`); the composite foreign key on `career_profiles` refuses
 * anything else even if this code were wrong.
 */
import { FIGHTER_LOOKS, LOOK_UNLOCK_LEVEL, lookById, looksAtLevel } from '../../../src/assets/fighterLooks';
import { audit } from '../audit';
import type { Db, Queryable } from '../db/types';
import { ApiError, forbidden, notFound } from '../errors';
import type { Clock } from '../util/clock';
import { HOUR, MINUTE, addMs } from '../util/clock';
import { BANNERS, bannerById, bannersAtLevel } from './banners';
import type { BannerDef } from './banners';
import {
  CAREER_RULES,
  decideAward,
  explainNoAward,
  levelForXp,
  maxLevel,
  progressFor,
  validateRules,
  xpForLevel,
} from './rules';
import type {
  CareerRules,
  LevelProgress,
  MatchFacts,
  MatchSource,
  PlayerHistory,
  ReasonCode,
  Reduction,
  SeatFacts,
} from './rules';
import { validateBanners } from './banners';

/** What `MatchService.finished` hands over: everything is a fact from the signed report or from the platform's own ticket log. */
export interface AwardInput {
  matchId: string;
  source: MatchSource;
  durationSec: number;
  endedAt: Date;
  winnerSeat: number | null;
  winnerTeam: number | null;
  draw: boolean | null;
  participants: {
    seat: number;
    playerId: string | null;
    isBot: boolean;
    team: number | null;
  }[];
  results: {
    seat: number;
    placement: number | null;
    autopilotSeconds: number | null;
    absentSeconds: number | null;
    activeSeconds: number | null;
    controlledByBotAtEnd: boolean | null;
  }[];
}

export interface BannerView {
  id: string;
  name: string;
  description: string;
  levelRequired: number;
  owned: boolean;
  equipped: boolean;
  grantedAt: string | null;
}

export interface SummaryView {
  /** The platform's match id (`<room>-<n>:<nonce>`). */
  matchId: string;
  source: MatchSource;
  eligible: boolean;
  reason: ReasonCode;
  /** Plain words for the results panel. Empty when XP was paid. */
  message: string;
  xpAwarded: number;
  participationXp: number;
  winBonusXp: number;
  won: boolean;
  reductions: Reduction[];
  xpAfter: number;
  levelBefore: number;
  levelAfter: number;
  leveledUp: boolean;
  /** Banners this match unlocked. */
  unlocked: { id: string; name: string }[];
  /** Outfit looks this match unlocked. */
  unlockedLooks: { id: string; name: string }[];
  at: string;
  /** The player's career position AFTER this match, so the panel needs no second call. */
  progress: LevelProgress;
  nextUnlock: NextUnlock | null;
}

export interface NextUnlock {
  id: string;
  name: string;
  level: number;
  levelsAway: number;
  xpAway: number;
}

export interface CareerView {
  rulesVersion: string;
  enabled: boolean;
  xp: number;
  level: number;
  maxLevel: number;
  progress: LevelProgress;
  banners: BannerView[];
  equippedBanner: string | null;
  nextUnlock: NextUnlock | null;
  recent: SummaryView[];
  /** The daily limit as it stands now (rolling window): how many matches paid and what the next one pays. */
  today: {
    awardedMatches: number;
    rate: 'full' | 'reduced' | 'tail';
    fullUntil: number;
    reducedUntil: number;
  };
}

interface SummaryRow {
  match_id: string;
  source: MatchSource;
  eligible: boolean;
  reason_code: ReasonCode;
  xp_awarded: number;
  xp_after: number;
  level_before: number;
  level_after: number;
  unlocked: string[];
  detail: { participation?: number; winBonus?: number; won?: boolean; reductions?: Reduction[] };
  created_at: Date;
}

/** A match summary is only reachable by its room reference for this long after it was written (a recycled room code never matches an old one). */
const SUMMARY_REF_WINDOW_MS = 30 * MINUTE;
const REF_RE = /^[A-Za-z0-9_.:-]{6,64}$/;

export interface CareerDeps {
  db: Db;
  clock: Clock;
  /** `PLATFORM_CAREER_ENABLED=0` is the kill switch: matches are still recorded, nothing is paid. */
  enabled?: boolean;
  rules?: CareerRules;
}

export class CareerService {
  readonly rules: CareerRules;
  readonly enabled: boolean;

  constructor(private readonly d: CareerDeps) {
    this.rules = d.rules ?? CAREER_RULES;
    this.enabled = d.enabled ?? true;
    const bad = [...validateRules(this.rules), ...validateBanners(this.rules)];
    for (const l of FIGHTER_LOOKS)
      if (LOOK_UNLOCK_LEVEL[l.id] > maxLevel(this.rules))
        bad.push(`look ${l.id} needs a level that does not exist`);
    if (bad.length > 0) throw new Error(`career rules are invalid: ${bad.join('; ')}`);
  }

  // ------------------------------------------------------------------------------------------------ the award path

  /**
   * Decides and records the career outcome of one finished match for every ticketed human in it. Runs inside the caller's
   * transaction. Idempotent per (player, match): a summary row that already exists is left exactly as it is.
   */
  async awardForMatch(q: Queryable, m: AwardInput): Promise<void> {
    const now = this.d.clock();
    const humans = [
      ...new Map(
        m.participants.filter((p) => !p.isBot && p.playerId !== null).map((p) => [p.playerId!, p] as const),
      ).values(),
    ];
    if (humans.length === 0) return;
    const humanIds = humans.map((h) => h.playerId!);
    // player locks in a fixed order: two matches finishing at once can never deadlock on each other's players
    for (const id of [...humanIds].sort()) await this.lockProfile(q, id, now);

    for (const h of humans) {
      const playerId = h.playerId!;
      const done = await q.query(
        'SELECT 1 FROM career_match_summaries WHERE player_id = $1 AND match_id = $2',
        [playerId, m.matchId],
      );
      if (done.rowCount > 0) continue;

      const cur = await q.query<{ xp_total: number }>(
        'SELECT xp_total FROM career_profiles WHERE player_id = $1',
        [playerId],
      );
      const xpBefore = cur.rows[0]!.xp_total;
      const levelBefore = levelForXp(this.rules, xpBefore);
      const r = m.results.find((x) => x.seat === h.seat);
      const seat: SeatFacts = {
        playerId,
        team: h.team,
        placement: r?.placement ?? null,
        autopilotSeconds: r?.autopilotSeconds ?? null,
        absentSeconds: r?.absentSeconds ?? null,
        activeSeconds: r?.activeSeconds ?? null,
        controlledByBotAtEnd: r?.controlledByBotAtEnd ?? null,
      };
      const facts: MatchFacts = {
        matchId: m.matchId,
        source: m.source,
        durationSec: m.durationSec,
        humans: humanIds.length,
        winnerSeat: m.winnerSeat,
        winnerTeam: m.winnerTeam,
        draw: m.draw,
        seat: h.seat,
      };

      let xpAfter = xpBefore;
      let levelAfter = levelBefore;
      const unlocked: string[] = [];
      let decision;
      if (!this.enabled) {
        decision = decideAward(this.rules, { ...facts, source: 'unknown' }, seat, {
          awardedInWindow: 0,
          repeatMin: null,
        });
        decision = { ...decision, reason: 'career_off' as ReasonCode };
      } else {
        const history = await this.history(q, playerId, humanIds, now);
        decision = decideAward(this.rules, facts, seat, history);
        if (decision.eligible && (m.source === 'public' || m.source === 'private')) {
          await this.insertLedger(
            q,
            playerId,
            m,
            'match_participation',
            decision.participation,
            decision.factors,
            now,
          );
          if (decision.winBonus > 0)
            await this.insertLedger(q, playerId, m, 'match_win', decision.winBonus, decision.factors, now);
          xpAfter = xpBefore + decision.total;
          levelAfter = levelForXp(this.rules, xpAfter);
          // banners and outfit looks: the same table, the same transaction
          for (const item of [...bannersAtLevel(levelAfter), ...looksAtLevel(levelAfter)])
            if (await this.grant(q, playerId, item.id, levelAfter, m.matchId, now)) unlocked.push(item.id);
          await q.query(
            `UPDATE career_profiles SET xp_total = $2, rules_version = $3, matches_awarded = matches_awarded + 1, updated_at = $4
              WHERE player_id = $1`,
            [playerId, xpAfter, this.rules.version, now],
          );
        }
      }
      await q.query(
        `INSERT INTO career_match_summaries
           (player_id, match_id, source, eligible, reason_code, xp_awarded, xp_after, level_before, level_after, unlocked, detail, rules_version, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13)`,
        [
          playerId,
          m.matchId,
          m.source,
          decision.eligible,
          decision.reason,
          decision.eligible ? decision.total : 0,
          xpAfter,
          levelBefore,
          levelAfter,
          JSON.stringify(unlocked),
          JSON.stringify({
            participation: decision.participation,
            winBonus: decision.winBonus,
            won: decision.won,
            reductions: decision.reductions,
            factors: decision.factors,
          }),
          this.rules.version,
          now,
        ],
      );
      await audit(q, now, {
        type: 'career.awarded',
        subject: playerId,
        detail: {
          matchId: m.matchId,
          source: m.source,
          eligible: decision.eligible,
          reason: decision.reason,
          xp: decision.eligible ? decision.total : 0,
          unlocked,
        },
      });
    }
  }

  /** Writes one unlock; false when the player already had it. */
  private async grant(
    q: Queryable,
    playerId: string,
    itemId: string,
    level: number,
    matchId: string | null,
    now: Date,
  ): Promise<boolean> {
    const g = await q.query(
      `INSERT INTO career_unlocks (player_id, item_id, granted_at, level_at_grant, match_id)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT (player_id, item_id) DO NOTHING`,
      [playerId, itemId, now, level, matchId],
    );
    return g.rowCount > 0;
  }

  /**
   * Grants any outfit look the player's STORED XP has already reached (XP earned before looks existed, or a retuned curve).
   * It creates no XP and no profile, so reading cannot farm anything; a granted look is never taken back.
   */
  async grantDueLooks(playerId: string): Promise<void> {
    const p = await this.d.db.query<{ xp_total: number }>(
      'SELECT xp_total FROM career_profiles WHERE player_id = $1',
      [playerId],
    );
    if (!p.rows[0]) return;
    const level = levelForXp(this.rules, p.rows[0].xp_total);
    for (const l of looksAtLevel(level))
      await this.grant(this.d.db, playerId, l.id, level, null, this.d.clock());
  }

  private async lockProfile(q: Queryable, playerId: string, now: Date): Promise<void> {
    await q.query(
      `INSERT INTO career_profiles (player_id, rules_version, created_at, updated_at) VALUES ($1,$2,$3,$3)
       ON CONFLICT (player_id) DO NOTHING`,
      [playerId, this.rules.version, now],
    );
    await q.query('SELECT 1 FROM career_profiles WHERE player_id = $1 FOR UPDATE', [playerId]);
  }

  /** Daily count and repeat-opponent count, read after the player's lock is held. */
  private async history(
    q: Queryable,
    playerId: string,
    humanIds: string[],
    now: Date,
  ): Promise<PlayerHistory> {
    const since = addMs(now, -this.rules.dailyWindowHours * HOUR);
    const c = await q.query<{ n: number }>(
      'SELECT count(DISTINCT match_id)::int AS n FROM xp_ledger WHERE player_id = $1 AND created_at > $2',
      [playerId, since],
    );
    const others = humanIds.filter((id) => id !== playerId);
    let repeatMin: number | null = null;
    for (const other of others) {
      const r = await q.query<{ n: number }>(
        `SELECT count(DISTINCT l.match_id)::int AS n
           FROM xp_ledger l JOIN match_participants mp ON mp.match_id = l.match_id AND mp.player_id = $2
          WHERE l.player_id = $1 AND l.created_at > $3`,
        [playerId, other, since],
      );
      const n = r.rows[0]!.n;
      repeatMin = repeatMin === null ? n : Math.min(repeatMin, n);
    }
    return { awardedInWindow: c.rows[0]!.n, repeatMin };
  }

  private async insertLedger(
    q: Queryable,
    playerId: string,
    m: AwardInput,
    reason: 'match_participation' | 'match_win',
    amount: number,
    factors: unknown,
    now: Date,
  ): Promise<void> {
    // UNIQUE (player, match, reason): a second insert for the same match is refused by the database, not by this code
    await q.query(
      `INSERT INTO xp_ledger (player_id, match_id, reason, amount, rules_version, source, factors, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
      [playerId, m.matchId, reason, amount, this.rules.version, m.source, JSON.stringify(factors), now],
    );
  }

  // ------------------------------------------------------------------------------------------------ reading

  private nextUnlockFor(xp: number): NextUnlock | null {
    const level = levelForXp(this.rules, xp);
    const next = [...BANNERS].filter((b) => b.level > level).sort((a, b) => a.level - b.level)[0];
    if (!next) return null;
    return {
      id: next.id,
      name: next.name,
      level: next.level,
      levelsAway: next.level - level,
      xpAway: Math.max(0, xpForLevel(this.rules, next.level) - xp),
    };
  }

  private summaryView(row: SummaryRow): SummaryView {
    const d = row.detail ?? {};
    const lvlUp = row.level_after > row.level_before;
    return {
      matchId: row.match_id,
      source: row.source,
      eligible: row.eligible,
      reason: row.reason_code,
      message: row.eligible ? '' : explainNoAward(row.reason_code),
      xpAwarded: row.xp_awarded,
      participationXp: d.participation ?? 0,
      winBonusXp: d.winBonus ?? 0,
      won: d.won ?? false,
      reductions: d.reductions ?? [],
      xpAfter: row.xp_after,
      levelBefore: row.level_before,
      levelAfter: row.level_after,
      leveledUp: lvlUp,
      unlocked: row.unlocked.flatMap((id) => {
        const b = bannerById(id);
        return b ? [{ id: b.id, name: b.name }] : [];
      }),
      unlockedLooks: row.unlocked.flatMap((id) => {
        const l = lookById(id);
        return l ? [{ id: l.id, name: l.name }] : [];
      }),
      at: row.created_at.toISOString(),
      progress: progressFor(this.rules, row.xp_after),
      nextUnlock: this.nextUnlockFor(row.xp_after),
    };
  }

  /** The caller's own career. Creates nothing a read could be used to farm: a missing profile is simply level 1 with 0 XP. */
  async view(playerId: string): Promise<CareerView> {
    const p = await this.d.db.query<{ xp_total: number; equipped_banner: string | null }>(
      'SELECT xp_total, equipped_banner FROM career_profiles WHERE player_id = $1',
      [playerId],
    );
    const xp = p.rows[0]?.xp_total ?? 0;
    const equipped = p.rows[0]?.equipped_banner ?? null;
    const owned = await this.d.db.query<{ item_id: string; granted_at: Date }>(
      'SELECT item_id, granted_at FROM career_unlocks WHERE player_id = $1',
      [playerId],
    );
    const grantedAt = new Map(owned.rows.map((o) => [o.item_id, o.granted_at]));
    const recent = await this.d.db.query<SummaryRow>(
      `SELECT match_id, source, eligible, reason_code, xp_awarded, xp_after, level_before, level_after, unlocked, detail, created_at
         FROM career_match_summaries WHERE player_id = $1 ORDER BY id DESC LIMIT 10`,
      [playerId],
    );
    const since = addMs(this.d.clock(), -this.rules.dailyWindowHours * HOUR);
    const today = await this.d.db.query<{ n: number }>(
      'SELECT count(DISTINCT match_id)::int AS n FROM xp_ledger WHERE player_id = $1 AND created_at > $2',
      [playerId, since],
    );
    const n = today.rows[0]!.n;
    const t = this.rules.daily;
    return {
      rulesVersion: this.rules.version,
      enabled: this.enabled,
      xp,
      level: levelForXp(this.rules, xp),
      maxLevel: maxLevel(this.rules),
      progress: progressFor(this.rules, xp),
      banners: BANNERS.map((b) => this.bannerView(b, grantedAt, equipped)),
      equippedBanner: equipped,
      nextUnlock: this.nextUnlockFor(xp),
      recent: recent.rows.map((r) => this.summaryView(r)),
      today: {
        awardedMatches: n,
        rate: n + 1 > t.reducedUntil ? 'tail' : n + 1 > t.fullUntil ? 'reduced' : 'full',
        fullUntil: t.fullUntil,
        reducedUntil: t.reducedUntil,
      },
    };
  }

  private bannerView(b: BannerDef, granted: Map<string, Date>, equipped: string | null): BannerView {
    return {
      id: b.id,
      name: b.name,
      description: b.description,
      levelRequired: b.level,
      owned: granted.has(b.id),
      equipped: equipped === b.id,
      grantedAt: granted.get(b.id)?.toISOString() ?? null,
    };
  }

  /**
   * The outcome of the match whose room reference the CLIENT knows (`<room>-<n>`, the id in its own results message). Only this
   * player's own summary, only a recent one. `null` = the platform has not processed the report yet (the client asks again).
   */
  async summaryFor(playerId: string, ref: string): Promise<SummaryView | null> {
    if (!REF_RE.test(ref)) throw new ApiError('bad_request', 'match reference is not valid');
    const since = addMs(this.d.clock(), -SUMMARY_REF_WINDOW_MS);
    const r = await this.d.db.query<SummaryRow>(
      `SELECT match_id, source, eligible, reason_code, xp_awarded, xp_after, level_before, level_after, unlocked, detail, created_at
         FROM career_match_summaries
        WHERE player_id = $1 AND created_at > $3
          AND (match_id = $2 OR (substr(match_id, 1, length($2)) = $2 AND substr(match_id, length($2) + 1, 1) = ':'))
        ORDER BY id DESC LIMIT 1`,
      [playerId, ref, since],
    );
    return r.rows[0] ? this.summaryView(r.rows[0]) : null;
  }

  // ------------------------------------------------------------------------------------------------ equipping

  /** Equips (or, with `null`, unequips) a banner. Only a banner this player earned; the database enforces it as well. */
  async equip(playerId: string, bannerId: string | null): Promise<CareerView> {
    if (bannerId !== null) {
      if (!bannerById(bannerId)) throw notFound('no such banner');
      const own = await this.d.db.query(
        'SELECT 1 FROM career_unlocks WHERE player_id = $1 AND item_id = $2',
        [playerId, bannerId],
      );
      if (own.rowCount === 0) throw forbidden('You have not unlocked that banner yet.');
    }
    const now = this.d.clock();
    await this.d.db.tx(async (q) => {
      await this.lockProfile(q, playerId, now);
      await q.query('UPDATE career_profiles SET equipped_banner = $2, updated_at = $3 WHERE player_id = $1', [
        playerId,
        bannerId,
        now,
      ]);
    });
    return this.view(playerId);
  }

  /** Account deletion erases the career with the account (also covered by ON DELETE CASCADE if the row is ever removed). */
  async erase(q: Queryable, playerId: string): Promise<void> {
    await q.query('UPDATE career_profiles SET equipped_banner = NULL WHERE player_id = $1', [playerId]);
    await q.query('DELETE FROM career_match_summaries WHERE player_id = $1', [playerId]);
    await q.query('DELETE FROM xp_ledger WHERE player_id = $1', [playerId]);
    await q.query('DELETE FROM career_unlocks WHERE player_id = $1', [playerId]);
    await q.query('DELETE FROM career_profiles WHERE player_id = $1', [playerId]);
  }
}
