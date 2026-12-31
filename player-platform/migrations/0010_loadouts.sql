-- Fighter loadouts of online players (docs/CAREER_ARSENAL_PROGRESSION.md): one book per player, four named slots and the slot in use.
-- Expand-only and additive. `revision` is the lost-update protection: a save must name the revision it replaces. The server
-- validates every field (src/loadouts/service.ts); ownership of an outfit look stays in career_unlocks / entitlements.
CREATE TABLE loadout_books (
  player_id    uuid PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  revision     int NOT NULL CHECK (revision >= 1),
  active_slot  int NOT NULL CHECK (active_slot BETWEEN 0 AND 3),
  slots        jsonb NOT NULL CHECK (jsonb_typeof(slots) = 'array' AND jsonb_array_length(slots) = 4),
  updated_at   timestamptz NOT NULL
);
