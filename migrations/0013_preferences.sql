-- What each account prefers in Popote; for now, the measures recipes are shown in (« My measures », on the account page):
-- as in the recipe, cups and spoons, or metric (shared/measures.ts). Display only: no recipe changes. No row: as in the
-- recipe. The reading languages stay in their own table (0006); the page's language is on the shared account.
-- Only adds a table: the version already online does not use it.
CREATE TABLE preferences (
  account_id TEXT PRIMARY KEY,
  measures   TEXT NOT NULL,
  updated    TEXT NOT NULL
);
