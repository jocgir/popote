-- The home page's categories are the recipes' tags. recipes.tags (a JSON array) stays the recipe's own list; this
-- table repeats it one row per tag, indexed, so the categories are counted and a category's recipes found without
-- reading every recipe's JSON. Triggers keep it in step with recipes.tags, whoever writes it (the API, the import script).
CREATE TABLE recipe_tags (
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  tag       TEXT NOT NULL,
  PRIMARY KEY (recipe_id, tag)
);
CREATE INDEX recipe_tags_tag ON recipe_tags(tag);
INSERT OR IGNORE INTO recipe_tags (recipe_id, tag)
  SELECT r.id, trim(j.value) FROM recipes r, json_each(CASE WHEN json_valid(r.tags) THEN r.tags ELSE '[]' END) j WHERE trim(j.value) <> '';

CREATE TRIGGER recipe_tags_insert AFTER INSERT ON recipes BEGIN
  INSERT OR IGNORE INTO recipe_tags (recipe_id, tag)
    SELECT NEW.id, trim(value) FROM json_each(CASE WHEN json_valid(NEW.tags) THEN NEW.tags ELSE '[]' END) WHERE trim(value) <> '';
END;
CREATE TRIGGER recipe_tags_update AFTER UPDATE OF tags ON recipes BEGIN
  DELETE FROM recipe_tags WHERE recipe_id = NEW.id;
  INSERT OR IGNORE INTO recipe_tags (recipe_id, tag)
    SELECT NEW.id, trim(value) FROM json_each(CASE WHEN json_valid(NEW.tags) THEN NEW.tags ELSE '[]' END) WHERE trim(value) <> '';
END;
CREATE TRIGGER recipe_tags_delete AFTER DELETE ON recipes BEGIN
  DELETE FROM recipe_tags WHERE recipe_id = OLD.id;
END;

-- The filters: a group's recipes (any share in it), and the lists sorted by title.
CREATE INDEX recipe_shares_group ON recipe_shares(group_id);
CREATE INDEX recipes_owner_title ON recipes(owner, title COLLATE NOCASE);
