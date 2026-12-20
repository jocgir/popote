-- Finer sharing: a recipe is shared with any mix of whole groups, families of a group (Potluck's sub-groups) and
-- people of a group (Potluck members), and the owner separately chooses who may also edit it, with the same choices.
-- Only ids are kept here: who is in a group or a family is read in Potluck's database each time, so a change there
-- (someone leaves a family, a newcomer joins it) takes effect without touching the recipes.
--
-- role: read (shared with) or edit (may also change its content; editing implies reading).
-- kind: group (target is a group id), family (a family id) or member (a member id).
-- group_id: the group the target belongs to (the target itself for a group): whose names a reader may see.
CREATE TABLE recipe_shares (
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  role      TEXT NOT NULL CHECK (role IN ('read', 'edit')),
  kind      TEXT NOT NULL CHECK (kind IN ('group', 'family', 'member')),
  target    TEXT NOT NULL,
  group_id  TEXT NOT NULL,
  PRIMARY KEY (recipe_id, role, target)
);
CREATE INDEX recipe_shares_target ON recipe_shares(target, role);

-- The groups recipes were shared with become whole-group read shares.
INSERT INTO recipe_shares (recipe_id, role, kind, target, group_id) SELECT recipe_id, 'read', 'group', group_id, group_id FROM recipe_groups;
DROP TABLE recipe_groups;
