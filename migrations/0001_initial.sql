-- Popote: the recipes. The accounts and groups are Potluck's (binding PL); here, an account or a group is only its id.

-- A recipe belongs to one account (owner). It is private, shared with some of the owner's groups (recipe_groups),
-- public (anyone with its link, and listed in Explore), or both shared and public.
-- ingredients and steps are JSON arrays of lines; a line ending with ':' is a section heading.
-- parent: the recipe this one was adapted from (a variant), kept even when that one is deleted.
CREATE TABLE recipes (
  id          TEXT PRIMARY KEY,
  owner       TEXT NOT NULL,
  author      TEXT NOT NULL,
  title       TEXT NOT NULL,
  summary     TEXT,
  servings    REAL,
  yield       TEXT,
  prep        INTEGER,
  cook        INTEGER,
  ingredients TEXT NOT NULL DEFAULT '[]',
  steps       TEXT NOT NULL DEFAULT '[]',
  notes       TEXT,
  source      TEXT,
  source_url  TEXT,
  tags        TEXT NOT NULL DEFAULT '[]',
  public      INTEGER NOT NULL DEFAULT 0,
  parent      TEXT,
  photo       INTEGER NOT NULL DEFAULT 0,
  created     TEXT NOT NULL,
  updated     TEXT NOT NULL
);
CREATE INDEX recipes_owner ON recipes(owner);
CREATE INDEX recipes_public ON recipes(public, updated);
CREATE INDEX recipes_parent ON recipes(parent);

-- The Potluck groups a recipe is shared with: their active members read it.
CREATE TABLE recipe_groups (
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  group_id  TEXT NOT NULL,
  PRIMARY KEY (recipe_id, group_id)
);
CREATE INDEX recipe_groups_group ON recipe_groups(group_id);

-- A recipe's photo, apart so the lists stay light. recipes.photo is its version (0: none), for the photo's address.
CREATE TABLE photos (
  recipe_id TEXT PRIMARY KEY REFERENCES recipes(id) ON DELETE CASCADE,
  type      TEXT NOT NULL,
  data      BLOB NOT NULL
);
