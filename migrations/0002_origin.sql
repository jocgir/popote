-- Where an imported recipe comes from, as « app:id » (recipekeeper:<its Recipe Keeper id>). Importing the same export
-- again finds the recipes already there, by their owner and origin, instead of doubling them.
ALTER TABLE recipes ADD COLUMN origin TEXT;
CREATE UNIQUE INDEX recipes_origin ON recipes(owner, origin) WHERE origin IS NOT NULL;
