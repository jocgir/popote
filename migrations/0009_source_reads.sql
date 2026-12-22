-- What reading a recipe's source again told (server/sources.ts), for the source address it had then (url): where that
-- address leads now (moved_to: the recipe is known by it too), and whether its owner wants it left out of « Check the
-- sources » (dismissed: a photo not wanted, a dead page). Another source address starts afresh.
-- Only adds a table: the app deployed before it does not use it.
CREATE TABLE source_reads (
  recipe_id TEXT PRIMARY KEY REFERENCES recipes(id) ON DELETE CASCADE,
  url       TEXT NOT NULL,
  moved_to  TEXT,
  dismissed INTEGER NOT NULL DEFAULT 0
);
