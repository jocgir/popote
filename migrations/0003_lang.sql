-- The language a recipe is written in: its units are written in it (« 2 tasses », « 2 cups »). Null for the recipes
-- written before it, read in the reader's language until they are saved again or converted
-- (scripts/structure-ingredients.ts).
ALTER TABLE recipes ADD COLUMN lang TEXT;
