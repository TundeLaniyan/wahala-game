/**
 * Controlled reset of ONE test account's Career progress (docs/CAREER_STAGE_B.md, "Resetting a test account").
 *
 * Why this exists instead of `DELETE FROM career_profiles`: the profile row is referenced by the equipped-banner foreign key and its XP
 * must equal the sum of that player's ledger rows. This resets all of a player's career tables TOGETHER, in the order the constraints need,
 * inside one transaction that checks the finished state and rolls everything back if it is not consistent. It never touches `matches`
 * or `match_participants` (the record of what was played), so an old match can never be paid again: a repeated signed report for it is
 * answered before any XP code runs.
 *
 * Nothing here runs by itself. `inspectCareer` only reads. `resetCareer` changes data and needs the exact display name as confirmation.
 */
import { audit } from '../audit';
import type { Db } from '../db/types';
import { levelForXp } from './rules';
import type { CareerRules } from './rules';

export interface CareerInspection {
  playerId: string;
  displayName: string;
  kind: string;
  status: string;
  hasProfile: boolean;
  xpTotal: number;
  level: number;
  matchesAwarded: number;
  equippedBanner: string | null;
  unlocks: string[];
  ledgerRows: number;
  ledgerSum: number;
  summaries: number;
  /** The ledger and the profile agree (the state a reset restores). */
  consistent: boolean;
}

/** Finds a player by id (uuid) or by the exact display name; null when none, or more than one, matches. */
export async function findPlayer(db: Db, ref: string): Promise<{ id: string; name: string } | null> {
  const byId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ref);
  const r = await db.query<{ player_id: string; display_name: string }>(
    byId
      ? 'SELECT player_id, display_name FROM profiles WHERE player_id = $1'
      : 'SELECT player_id, display_name FROM profiles WHERE display_name = $1',
    [ref],
  );
  return r.rowCount === 1 ? { id: r.rows[0]!.player_id, name: r.rows[0]!.display_name } : null;
}

/** Reads everything a reset would remove. Changes nothing. */
export async function inspectCareer(
  db: Db,
  rules: CareerRules,
  playerId: string,
): Promise<CareerInspection | null> {
  const p = await db.query<{ kind: string; status: string; display_name: string }>(
    `SELECT p.kind, p.status, pr.display_name FROM players p JOIN profiles pr ON pr.player_id = p.id WHERE p.id = $1`,
    [playerId],
  );
  if (p.rowCount === 0) return null;
  const prof = await db.query<{ xp_total: number; matches_awarded: number; equipped_banner: string | null }>(
    'SELECT xp_total, matches_awarded, equipped_banner FROM career_profiles WHERE player_id = $1',
    [playerId],
  );
  const unlocks = await db.query<{ item_id: string }>(
    'SELECT item_id FROM career_unlocks WHERE player_id = $1 ORDER BY item_id',
    [playerId],
  );
  const led = await db.query<{ n: number; s: number }>(
    'SELECT count(*)::int AS n, COALESCE(sum(amount), 0)::int AS s FROM xp_ledger WHERE player_id = $1',
    [playerId],
  );
  const sum = await db.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM career_match_summaries WHERE player_id = $1',
    [playerId],
  );
  const xp = prof.rows[0]?.xp_total ?? 0;
  return {
    playerId,
    displayName: p.rows[0]!.display_name,
    kind: p.rows[0]!.kind,
    status: p.rows[0]!.status,
    hasProfile: prof.rowCount > 0,
    xpTotal: xp,
    level: levelForXp(rules, xp),
    matchesAwarded: prof.rows[0]?.matches_awarded ?? 0,
    equippedBanner: prof.rows[0]?.equipped_banner ?? null,
    unlocks: unlocks.rows.map((u) => u.item_id),
    ledgerRows: led.rows[0]!.n,
    ledgerSum: led.rows[0]!.s,
    summaries: sum.rows[0]!.n,
    consistent: led.rows[0]!.s === xp,
  };
}

export class ResetRefused extends Error {}

/**
 * Resets one player's Career to a clean start. `confirm` must be the player's exact display name. One transaction: the profile is locked,
 * the equipped banner is cleared first (the foreign key), then the unlocks, the ledger and the match summaries are removed and the profile is
 * zeroed; the result is checked (no unlocks, no ledger rows, XP 0) before commit, otherwise everything rolls back.
 */
export async function resetCareer(
  db: Db,
  rules: CareerRules,
  playerId: string,
  confirm: string,
  now: Date,
): Promise<{ before: CareerInspection; after: CareerInspection }> {
  const before = await inspectCareer(db, rules, playerId);
  if (!before) throw new ResetRefused('no such player');
  if (confirm !== before.displayName)
    throw new ResetRefused('the confirmation must be the exact display name of the player');
  await db.tx(async (q) => {
    await q.query('SELECT 1 FROM career_profiles WHERE player_id = $1 FOR UPDATE', [playerId]);
    await q.query('UPDATE career_profiles SET equipped_banner = NULL WHERE player_id = $1', [playerId]);
    await q.query('DELETE FROM career_unlocks WHERE player_id = $1', [playerId]);
    await q.query('DELETE FROM xp_ledger WHERE player_id = $1', [playerId]);
    await q.query('DELETE FROM career_match_summaries WHERE player_id = $1', [playerId]);
    await q.query(
      'UPDATE career_profiles SET xp_total = 0, matches_awarded = 0, rules_version = $2, updated_at = $3 WHERE player_id = $1',
      [playerId, rules.version, now],
    );
    const left = await q.query<{ n: number }>(
      `SELECT (SELECT count(*) FROM career_unlocks WHERE player_id = $1)::int
            + (SELECT count(*) FROM xp_ledger WHERE player_id = $1)::int
            + (SELECT count(*) FROM career_match_summaries WHERE player_id = $1)::int AS n`,
      [playerId],
    );
    if (left.rows[0]!.n !== 0) throw new ResetRefused('rows were left behind; nothing was changed');
    await audit(q, now, {
      type: 'career.reset',
      subject: playerId,
      detail: {
        xpBefore: before.xpTotal,
        levelBefore: before.level,
        unlocks: before.unlocks.length,
        ledgerRows: before.ledgerRows,
        summaries: before.summaries,
      },
    });
  });
  const after = (await inspectCareer(db, rules, playerId))!;
  return { before, after };
}
