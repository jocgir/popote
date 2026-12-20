// The environment, the table rows and the request bodies.

export interface Env {
  DB: D1Database;
  /** The shared database of descaps.ca (Potluck's): the accounts, their sessions and addresses, and the groups. */
  PL?: D1Database;
  /** The secret every app of descaps.ca holds (a Pages secret): it keys the emailed codes and decrypts the mail key. */
  ACCOUNTS_SECRET?: string;
  /** The domain the session cookie is set for (descaps.ca), so that one sign-in is valid in every app. */
  COOKIE_DOMAIN?: string;
  /** '1' on a local run: without a mail key, the codes are not emailed but shown on the page. */
  DEV?: string;
  /** '1' with DEV=1 (the tests): new passwords are not checked against known breaches, so nothing leaves the machine. */
  OFFLINE?: string;
  /** Popote's address on the shared domain: elsewhere (pages.dev), people are sent there, to share the session. */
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
