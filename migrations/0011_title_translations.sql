-- Titles translated on their own, for the lists: a reader whose language a recipe is not translated into sees its title
-- in it, without the whole recipe being translated. Both the titles kept and the queue of those to make.
--
-- Apart from recipe_translations on purpose: nothing here says a recipe can be read in a language. A full translation's
-- title comes first (server/titles.ts, TITLE).
--
-- source, source_lang: the title translated, and its language. Another title or language now means this one is out of
--   date: it is no longer shown, and made again when a list next shows the recipe.
-- title: null until it is made.
-- status: queued, working (taken by a worker since `updated`), done, failed (after `tries` attempts).
-- Only adds a table: the version already online does not use it.
CREATE TABLE title_translations (
  recipe_id   TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  lang        TEXT NOT NULL,
  source      TEXT NOT NULL,
  source_lang TEXT,
  title       TEXT,
  status      TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'working', 'done', 'failed')),
  tries       INTEGER NOT NULL DEFAULT 0,
  model       TEXT,
  updated     TEXT NOT NULL,
  PRIMARY KEY (recipe_id, lang)
);
CREATE INDEX title_translations_next ON title_translations(status, tries, updated);
