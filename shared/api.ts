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
/** Whom a recipe is shared with, or who may edit it: a whole group, a family of a group, or a person of a group. */
export type ShareKind = 'group' | 'family' | 'member';
/** One of them, by its Potluck id (a group's, a family's or a member's). */
export interface ShareTarget { kind: ShareKind; id: string }
/** One of them as the recipe page shows it. */
export interface ShareView {
  kind: ShareKind;
  /** The group's, the family's or the person's name. */
  name: string;
  /** The name of the group it belongs to (the group itself for a whole group). */
  group: string;
  /** Its id: for the owner only, who edits the sharing. */
  id?: string;
}
/** GET /api/share-options: one of my groups, with its families and its people (me apart), for the sharing picker. */
export interface ShareGroup {
  id: string;
  name: string;
  families: { id: string; name: string }[];
  members: { id: string; name: string }[];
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
  /** Shared with someone (a group, a family or a person). */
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
  /** Who reads it (shared with) and who may also edit it: all of them for the owner, else those of the reader's groups. */
  readers: ShareView[];
  editors: ShareView[];
  /** The reader may edit its content (the owner, or one of its editors). Only the owner deletes it or changes its sharing. */
  canEdit: boolean;
  parent: RecipeLink | null;
  /** Variants of this recipe the reader may see. */
  variants: RecipeLink[];
  created: string;
}

/** POST /api/recipes and PUT /api/recipes/:id: what the editor sends. */
export interface RecipeInput {
  title: string;
  summary?: string | null;
  /** The name it is signed with: the owner's choice, kept when an editor saves. */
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
  /** Owner only, like readers and editors; ignored when an editor saves. */
  public?: boolean;
  /** Whom it is shared with (read only). When missing, the sharing stays as it is. */
  readers?: ShareTarget[];
  /** Who may also edit its content. When missing, they stay as they are. */
  editors?: ShareTarget[];
  /** A photo to fetch from the web (from an import), when there is none yet. */
  photoUrl?: string | null;
  /** Where an imported recipe comes from (« recipekeeper:<id> »): set on creation only, never shown. */
  origin?: string | null;
}

/**
 * Which recipes a list or the home page shows: all those of the signed-in account and shared with it (all), its own
 * (mine), those shared in one of its groups (g:<group id>) or with one of a group's sub-groups (s:<sub-group id>,
 * what Potluck calls a family), or the public ones of anyone (public, the only one without an account).
 */
export type RecipeFilter = 'all' | 'mine' | 'public' | `g:${string}` | `s:${string}`;
/** A group as a filter, with the sub-groups that recipes the account reads are shared with. */
export interface FilterGroup { id: string; name: string; subgroups: { id: string; name: string }[] }
/** A category: a tag ('' for the recipes without one), how many recipes have it, and one of their photos. */
export interface Category { tag: string; count: number; photo: string | null }
/** GET /api/home?filter=…: the signed-in home page. */
export interface HomeView {
  filters: FilterGroup[];
  /** The categories of the recipes the filter shows, sorted by name, those without a tag last. */
  categories: Category[];
  /** The latest changed of them, a few. */
  recent: RecipeCard[];
  /** How many recipes the filter shows. */
  total: number;
}
/** GET /api/recipes?filter=…&tag=…&q=…&sort=title|recent&cursor=…: one page of a list. */
export interface ListView {
  recipes: RecipeCard[];
  /** The cursor of the next page, or null on the last one. */
  next: string | null;
  /** On the first page (no cursor): the filters, as in HomeView. */
  filters?: FilterGroup[];
}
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
