-- Guest recovery codes (decision RC7): a guest account can be moved to another device without a third-party sign-in.
-- Expand-only. One live code per player; only its SHA-256 is stored (the code itself has about 99 bits of randomness, so no salt is needed
-- and it cannot be guessed). A code works once: using it deletes the row in the same transaction that issues the new session.
CREATE TABLE recovery_codes (
  player_id   uuid PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  code_hash   text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL
);
