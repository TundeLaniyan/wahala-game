-- Founder-controlled TEST SESSION (docs/ops/CONTROL_CENTRE.md): which private room is the open test, so an INVITED, signed-in player can ask for a
-- ticket for it without anybody typing a room code. Written ONLY from the match server's signed calls (`/internal/v1/test-sessions`).
-- A row holds a room code (a secret of the room): it is returned to authenticated players by the ticket route only, never listed, never logged.

CREATE TABLE test_sessions (
  room_code    text PRIMARY KEY CHECK (room_code ~ '^[A-Za-z0-9]{6}$'),
  max_players  int NOT NULL CHECK (max_players BETWEEN 1 AND 32),
  opened_at    timestamptz NOT NULL,
  closed_at    timestamptz
);
-- at most one open test session at a time (supervised testing: one active test match)
CREATE UNIQUE INDEX test_sessions_one_open_idx ON test_sessions ((true)) WHERE closed_at IS NULL;
