-- A category's name in other languages. recipes.tags (and recipe_tags) keep each tag as it was written, in the
-- recipe's language (« desserts »): the filters, counts and links go by that. A reader sees its label in their language
-- when there is one, else the tag itself. Labels are made by a model (origin machine: the tags of French recipes into
-- English and back, like the recipes) or written by someone (origin human, never replaced by a model's).
CREATE TABLE tag_labels (
  tag     TEXT NOT NULL,
  lang    TEXT NOT NULL,
  label   TEXT NOT NULL,
  origin  TEXT NOT NULL CHECK (origin IN ('machine', 'human')),
  model   TEXT,
  updated TEXT NOT NULL,
  PRIMARY KEY (tag, lang)
);
-- A label typed in the editor is read back as its tag: found by language and label.
CREATE INDEX tag_labels_label ON tag_labels(lang, label);
