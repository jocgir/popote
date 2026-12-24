-- How far each account is in the recipes it is cooking (ingredients ticked, steps done, servings chosen), so that it
-- follows the person from one device to another (server/progress.ts). One small row per recipe and account, kept 48
-- hours after the last change. No text of the recipe: a line is known by its number and a short hash.
--
-- account: an account of the shared database (descaps-common), as recipes.owner is.
-- version: changes with every write. A device says which one it had; if another came first, it merges and tries again.
-- changed: when the last tick, clearing or choice of servings was made, in milliseconds. Past 48 hours, the row is no
--   longer read, and goes when somebody starts a recipe.
-- data: the progress, checked (shared/progress.ts, cleanProgress), as JSON.
-- Only adds a table: the version already online does not use it. The key starts with the recipe, for its deletion.
CREATE TABLE cooking_progress (
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  account   TEXT NOT NULL,
  version   INTEGER NOT NULL,
  changed   INTEGER NOT NULL,
  data      TEXT NOT NULL,
  PRIMARY KEY (recipe_id, account)
) WITHOUT ROWID;
