// The environment, the table rows and the request bodies.

export interface Env {
  DB: D1Database;
  /** Potluck's database: its sessions, accounts and groups. */
  PL?: D1Database;
  POTLUCK_URL?: string;
  POPOTE_URL?: string;
}

/** An untrusted JSON body: each handler reads the fields it needs and checks them. */
export type Body = Record<string, unknown>;

export interface RecipeRow {
  id: string;
  owner: string;
  author: string;
  title: string;
  summary: string | null;
  servings: number | null;
  yield: string | null;
  prep: number | null;
  cook: number | null;
  ingredients: string;
  steps: string;
  notes: string | null;
  source: string | null;
  source_url: string | null;
  tags: string;
  public: number;
  parent: string | null;
  /** Where an imported recipe comes from (« recipekeeper:<id> »), or null. */
  origin: string | null;
  photo: number;
  /** The language it is written in (a descaps-common Lang), or null for older recipes. */
  lang: string | null;
  created: string;
  updated: string;
}
