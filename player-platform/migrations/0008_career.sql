-- Career Stage B (first vertical slice): persistent career XP, an append-only XP ledger and earned cosmetic banners.
-- Expand-only and additive: no existing table loses a column or a row. Existing match history is kept; every match recorded before this
-- migration gets source 'unknown', which can never earn XP (fail closed).
--
-- Nothing here is client-writable. XP exists only as ledger rows written inside the transaction that records a match server's signed
-- `finished` report; banners exist only as rows in career_unlocks written by that same code path.

-- 1. Provenance of a match, stamped by the MATCH SERVER and carried in its HMAC-signed report.
ALTER TABLE matches ADD COLUMN source text NOT NULL DEFAULT 'unknown'
  CHECK (source IN ('public', 'private', 'beta_test', 'simulated', 'unknown'));
ALTER TABLE matches ADD COLUMN winner_seat int CHECK (winner_seat IS NULL OR winner_seat BETWEEN 0 AND 63);
ALTER TABLE matches ADD COLUMN winner_team int CHECK (winner_team IS NULL OR winner_team BETWEEN 0 AND 15);
ALTER TABLE matches ADD COLUMN is_draw boolean;

-- 2. What each human seat actually did, as the match server's own simulation measured it (seconds of match time).
ALTER TABLE match_participants ADD COLUMN autopilot_seconds double precision CHECK (autopilot_seconds IS NULL OR autopilot_seconds >= 0);
ALTER TABLE match_participants ADD COLUMN absent_seconds double precision CHECK (absent_seconds IS NULL OR absent_seconds >= 0);
ALTER TABLE match_participants ADD COLUMN active_seconds double precision CHECK (active_seconds IS NULL OR active_seconds >= 0);
ALTER TABLE match_participants ADD COLUMN drops int CHECK (drops IS NULL OR drops >= 0);

-- 3. One career profile per player (created lazily, on the first finished match or the first read).
CREATE TABLE career_profiles (
  player_id        uuid PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  xp_total         int NOT NULL DEFAULT 0 CHECK (xp_total >= 0),
  rules_version    text NOT NULL,          -- the rules the LAST award used (history keeps its own version per ledger row)
  matches_awarded  int NOT NULL DEFAULT 0 CHECK (matches_awarded >= 0),
  equipped_banner  text,
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL
);

-- 4. Cosmetic banners a player earned. The composite key makes "equip a banner you do not own" impossible at the database level.
CREATE TABLE career_unlocks (
  player_id        uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  item_id          text NOT NULL CHECK (item_id ~ '^[a-z0-9_]{3,40}$'),
  granted_at       timestamptz NOT NULL,
  level_at_grant   int NOT NULL CHECK (level_at_grant >= 1),
  match_id         text,                    -- the match whose XP crossed the level (kept as text: history may be pruned)
  PRIMARY KEY (player_id, item_id)
);
ALTER TABLE career_profiles
  ADD CONSTRAINT career_profiles_equipped_owned
  FOREIGN KEY (player_id, equipped_banner) REFERENCES career_unlocks (player_id, item_id);

-- 5. Append-only XP ledger. One row per (player, match, reason): a duplicate delivery cannot add a second row.
CREATE TABLE xp_ledger (
  id               bigserial PRIMARY KEY,
  player_id        uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  match_id         text NOT NULL,
  reason           text NOT NULL CHECK (reason IN ('match_participation', 'match_win')),
  amount           int NOT NULL CHECK (amount > 0),
  rules_version    text NOT NULL,
  source           text NOT NULL CHECK (source IN ('public', 'private')),   -- only these can ever be written
  factors          jsonb NOT NULL,
  created_at       timestamptz NOT NULL,
  UNIQUE (player_id, match_id, reason)
);
CREATE INDEX xp_ledger_player_time_idx ON xp_ledger (player_id, created_at DESC);

-- 6. The outcome of every finished match for every ticketed human, awarded or not (the results panel and the history read this).
CREATE TABLE career_match_summaries (
  id               bigserial PRIMARY KEY,
  player_id        uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  match_id         text NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  source           text NOT NULL,
  eligible         boolean NOT NULL,
  reason_code      text NOT NULL,
  xp_awarded       int NOT NULL DEFAULT 0 CHECK (xp_awarded >= 0),
  xp_after         int NOT NULL CHECK (xp_after >= 0),
  level_before     int NOT NULL CHECK (level_before >= 1),
  level_after      int NOT NULL CHECK (level_after >= level_before),
  unlocked         jsonb NOT NULL DEFAULT '[]'::jsonb,
  detail           jsonb NOT NULL DEFAULT '{}'::jsonb,
  rules_version    text NOT NULL,
  created_at       timestamptz NOT NULL,
  UNIQUE (player_id, match_id),
  CHECK (eligible OR xp_awarded = 0)
);
CREATE INDEX career_match_summaries_player_idx ON career_match_summaries (player_id, id DESC);
