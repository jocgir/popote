// The API's response and request types, shared by the server (which produces them) and the page (which reads them).

import type { Lang } from 'descaps-common';
import type { Ingredient } from './units.ts';
export interface Ok { ok: true }
export interface ErrorResponse { error: string; code: string }

/** A group (a family) of the signed-in account. */
export interface MyGroup { id: string; name: string }

/** GET /api/session: who is signed in, and where to sign in. */
export interface SessionView {
  /** Sign-up and sign-in are offered (the shared database and the accounts' secret are set). */
  enabled: boolean;
  /** Where to sign in: Popote's own page (#signin), or null when accounts are not available. */
  login: string | null;
  /** Popote's address on the shared domain (pages.dev sends people there, to share the session). */
  site: string | null;
  /** Someone is signed in (an old account may have no address yet: see needsEmail). */
  signedIn: boolean;
  /** The account's primary address (null when signed out, or for an old account without a confirmed address). */
  email: string | null;
  /** The name Popote signs new recipes with: the account's name in its groups, else its email's start. */
  name: string | null;
  lang: string | null;
  /** The account signs in with a password (else with emailed codes). */
  password: boolean;
  /** An old account with no confirmed address: it should add one to keep its families. */
  needsEmail: boolean;
  groups: MyGroup[];
}

/** POST /api/auth/start: how this address signs in. `known`: an account has it (else the code creates one).
 *  `devCode`: locally, without a mail key, the code that was not emailed. */
export type SignInStart = { method: 'password' } | { method: 'code'; known: boolean; devCode?: string };
/** A code was (or would be) emailed; locally, without a mail key, `devCode` is that code. */
export interface CodeSent { ok: true; devCode?: string }
/** POST /api/auth/code: signed in; `created` when the code made a new account. */
export interface SignedIn { ok: true; created: boolean }
/** GET /api/account: the account's addresses and password. */
export interface AccountView {
  /** Confirmed addresses, the primary one first. */
  emails: { email: string; primary: boolean }[];
  /** Addresses waiting for their code. */
  pending: string[];
  password: boolean;
  needsEmail: boolean;
}

/** A recipe in a list. */
export interface RecipeCard {
  id: string;
  title: string;
  summary: string | null;
  author: string;
  tags: string[];
  /** The photo's address, or null. */
  photo: string | null;
  /** Total time in minutes (preparation and cooking), or null. */
  time: number | null;
  public: boolean;
  /** Shared with at least one group. */
  shared: boolean;
  mine: boolean;
  updated: string;
}

/** The recipe this one was adapted from, when the reader may see it. */
export interface RecipeLink { id: string; title: string; author: string }

/** GET /api/recipes/:id */
export interface Recipe extends RecipeCard {
  servings: number | null;
  yield: string | null;
  prep: number | null;
  cook: number | null;
  /** Text lines (headings, blank lines between groups, « ou », lines without a quantity) and measured lines. */
  ingredients: Ingredient[];
  /** The language it is written in: its units are written in it. Null for older recipes (then the reader's). */
  lang: Lang | null;
  steps: string[];
  notes: string | null;
  source: string | null;
  sourceUrl: string | null;
  /** The groups it is shared with: their ids (the owner only) and the names the reader may see. */
  groups: string[];
  groupNames: string[];
  parent: RecipeLink | null;
  /** Variants of this recipe the reader may see. */
  variants: RecipeLink[];
  created: string;
}

/** POST /api/recipes and PUT /api/recipes/:id: what the editor sends. */
export interface RecipeInput {
  title: string;
  summary?: string | null;
  author?: string | null;
  servings?: number | string | null;
  yield?: string | null;
  prep?: number | string | null;
  cook?: number | string | null;
  /** Measured and text lines, or text only (an import, a paste): text lines with a quantity are read on saving. */
  ingredients?: Ingredient[] | string;
  /** The recipe's language; when missing, the account's (new recipe) or the one it had. */
  lang?: Lang | null;
  steps?: string[] | string;
  notes?: string | null;
  source?: string | null;
  sourceUrl?: string | null;
  tags?: string[] | string;
  public?: boolean;
  groups?: string[];
  /** A photo to fetch from the web (from an import), when there is none yet. */
  photoUrl?: string | null;
  /** Where an imported recipe comes from (« recipekeeper:<id> »): set on creation only, never shown. */
  origin?: string | null;
}

/** GET /api/recipes: the logged-in account's book, and what its groups share. */
export interface BookView { mine: RecipeCard[]; family: RecipeCard[] }
/** GET /api/explore?q=…: public recipes. */
export interface ExploreView { recipes: RecipeCard[] }

/** POST /api/import: a recipe read on a web page, to review before saving. */
export interface ImportedRecipe extends RecipeInput { photoUrl: string | null; sourceUrl: string }

/** POST /api/recipes, POST /api/recipes/:id/copy */
export interface Created {
  id: string;
  /** The photo from photoUrl was fetched. */
  photo?: boolean;
  /** A recipe with this origin was already in the book: nothing was created, id is that recipe. */
  existing?: boolean;
  /** That recipe, untouched since its import, took the contents just sent (they differed). */
  refreshed?: boolean;
}
