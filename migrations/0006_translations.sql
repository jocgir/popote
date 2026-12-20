-- Recipes in several languages. Each recipe is read in French and in English (its original, plus a machine translation
-- into the other); any other language is translated only when someone asks, within Workers AI's free daily quota.
--
-- recipes.lang (0003) is null for the recipes written before it. It cannot be detected in SQL: the server fills it the
-- first time such a recipe is read (guessLang, shared/units.ts, else French), and scripts/translations.ts does it for
-- all of them at once before the backfill.

-- One translation of a recipe into one language: its text fields only. Quantities and units are not translated: an
-- ingredient line keeps its structure ({ q, u, t, p }, with t and p translated) and, when shown, takes its quantity and
-- unit from the recipe as it is now, written in the translation's language from the unit catalogs (shared/units.ts).
--
-- origin: machine (a model's), or human (written or corrected by someone who may edit the recipe).
-- source_hash: the hash of the recipe's text when it was translated (shared/translation.ts, sourceHash): another hash
--   means the recipe changed since. A machine translation is then made again; a human one is marked to review.
-- review: 1 for a human translation whose recipe changed since; 0 once someone who may edit the recipe saves it again.
-- model: the model that made it (a Workers AI model id, or the one of the backfill), null for a human one.
CREATE TABLE recipe_translations (
  recipe_id   TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  lang        TEXT NOT NULL,
  title       TEXT NOT NULL,
  summary     TEXT,
  yield       TEXT,
  notes       TEXT,
  ingredients TEXT NOT NULL DEFAULT '[]',
  steps       TEXT NOT NULL DEFAULT '[]',
  origin      TEXT NOT NULL CHECK (origin IN ('machine', 'human')),
  review      INTEGER NOT NULL DEFAULT 0,
  source_hash TEXT NOT NULL,
  model       TEXT,
  edited_by   TEXT,
  created     TEXT NOT NULL,
  updated     TEXT NOT NULL,
  PRIMARY KEY (recipe_id, lang)
);
CREATE INDEX recipe_translations_lang ON recipe_translations(lang);

-- What is waiting to be translated. One open request (queued or working) per recipe and language.
-- priority: 0 someone is reading the recipe now (or just asked for it), 1 a recipe's French or English version after it
--   was written or changed, 2 a batch (« all my recipes »). The queue is drained by priority, then oldest first.
-- requested_by: the account that asked, null for the automatic French and English versions.
-- status: queued, working (taken by a worker since `updated`), done, failed (after `tries` attempts; `error` says why).
CREATE TABLE translation_requests (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  recipe_id    TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  lang         TEXT NOT NULL,
  requested_by TEXT,
  priority     INTEGER NOT NULL DEFAULT 1,
  status       TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'working', 'done', 'failed')),
  tries        INTEGER NOT NULL DEFAULT 0,
  error        TEXT,
  created      TEXT NOT NULL,
  updated      TEXT NOT NULL
);
CREATE UNIQUE INDEX translation_requests_open ON translation_requests(recipe_id, lang) WHERE status IN ('queued', 'working');
CREATE INDEX translation_requests_next ON translation_requests(status, priority, id);

-- Workers AI's neurons spent per day (UTC, as Cloudflare counts them). Translation stops for the day at a cap below the
-- free 10,000 (TRANSLATE_DAILY_NEURONS, 2,000 by default) and resumes the next day. A call reserves its estimate before it
-- runs, then the actual use replaces the estimate.
CREATE TABLE translation_budget (
  day     TEXT PRIMARY KEY,
  neurons REAL NOT NULL DEFAULT 0,
  calls   INTEGER NOT NULL DEFAULT 0
);

-- The languages an account reads (a JSON array of languages, the first one preferred). A recipe in none of them, and
-- not translated into any, offers to be translated. No row: the page's language only.
CREATE TABLE reading_langs (
  account_id TEXT PRIMARY KEY,
  langs      TEXT NOT NULL,
  updated    TEXT NOT NULL
);
