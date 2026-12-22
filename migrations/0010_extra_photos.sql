-- Several photos per recipe. The main one stays where it was (photos, with recipes.photo as its version), so its address
-- is the same and the app deployed before this one keeps reading and changing it; the others are here, in order. Only
-- adds: a table, and a column the earlier app does not name.
--
-- id: never used again (AUTOINCREMENT): it is the photo's address, kept long by the browsers.
-- origin: what the photo was made from, to import again without doubling it: the hash of a Recipe Keeper photo as
--   exported, or the web address it was fetched from. Null for one added by hand, and for the photos before this.
CREATE TABLE extra_photos (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  pos       INTEGER NOT NULL,
  type      TEXT NOT NULL,
  data      BLOB NOT NULL,
  origin    TEXT
);
CREATE INDEX extra_photos_recipe ON extra_photos(recipe_id, pos);
ALTER TABLE photos ADD COLUMN origin TEXT;
