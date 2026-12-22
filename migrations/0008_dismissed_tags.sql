-- Categories not to suggest again for a recipe: a suggestion dismissed in « Review categories » (#review), or a category
-- taken off the recipe (the editor, « Remove a category »). For the recipe, whoever may edit it, in that view and in the
-- editor. The category itself can still be chosen by hand. Only adds a table: the app deployed before it does not use it.
CREATE TABLE dismissed_tags (
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  tag       TEXT NOT NULL,
  created   TEXT NOT NULL,
  PRIMARY KEY (recipe_id, tag)
);
