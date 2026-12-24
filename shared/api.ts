// The API's response and request types, shared by the server (which produces them) and the page (which reads them).

import type { Lang } from 'descaps-common';
import type { Measures } from './measures.ts';
import type { Progress } from './progress.ts';
import type { Ingredient } from './units.ts';
export interface Ok {
  ok: true;
}
export interface ErrorResponse {
  error: string;
  code: string;
}

/** A group (a family) of the signed-in account. */
/** A group of the account; `admin`: it manages it (« Manage the group »). */
export interface MyGroup {
  id: string;
  name: string;
  admin: boolean;
}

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
  /** The account's id, null when signed out: what a device keeps for one account is not shown to another. */
  account: string | null;
  /** The account's primary address (null when signed out, or for an old account without a confirmed address). */
  email: string | null;
  /** The name Popote signs new recipes with: the account's name in its groups, else its email's start. */
  name: string | null;
  lang: string | null;
  /** The account signs in with a password (else with emailed codes). */
  password: boolean;
  /** An old account with no confirmed address: it should add one to keep its families. */
  needsEmail: boolean;
  /** The image the account shows in Popote (its choice for Popote, else its default), a cacheable URL, or null. */
  image: string | null;
  groups: MyGroup[];
  /** The languages the account reads besides the page's (« My reading languages »): a recipe in none of them offers translation. */
  reading: Lang[];
  /** The measures the account wants recipes shown in; « recipe » (as written) signed out. */
  measures: Measures;
}

/** Whom a recipe is shared with, or who may edit it: a whole group, a family of a group, or a person of a group. */
export type ShareKind = 'group' | 'family' | 'member';
/** One of them, by its Potluck id (a group's, a family's or a member's). */
export interface ShareTarget {
  kind: ShareKind;
  id: string;
}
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
  /** Its main photo's address, or null. */
  photo: string | null;
  /** Total time in minutes (preparation and cooking), or null. */
  time: number | null;
  public: boolean;
  /** Shared with someone (a group, a family or a person). */
  shared: boolean;
  /** In the list « Not shared with <group> »: shared with a sub-group or a person of that group. */
  partly?: true;
  mine: boolean;
  /** In a list: the reader may change it (its owner, or one of its editors). */
  canEdit?: boolean;
  /** Imported from a web page (it has a source address): another site's content. */
  web?: boolean;
  updated: string;
}

/** The recipe this one was adapted from, when the reader may see it. */
export interface RecipeLink {
  id: string;
  title: string;
  author: string;
}

/** GET /api/recipes/:id */
export interface Recipe extends RecipeCard {
  /** The addresses of all its photos, the main one first. */
  photos: string[];
  servings: number | null;
  yield: string | null;
  prep: number | null;
  cook: number | null;
  /** Text lines (headings, blank lines between groups, « ou », lines without a quantity) and measured lines. */
  ingredients: Ingredient[];
  /** The language of the version shown (version.lang): its units are written in it. */
  lang: Lang | null;
  /** Which version is shown: the original or a translation, and the others. */
  version: VersionView;
  steps: string[];
  notes: string | null;
  source: string | null;
  sourceUrl: string | null;
  /** Who reads it (shared with) and who may also edit it: all of them for the owner, else those of the reader's groups. */
  readers: ShareView[];
  editors: ShareView[];
  /** The reader may edit its content (the owner, or one of its editors). Only the owner deletes it or changes its sharing. */
  canEdit: boolean;
  /** With ?v=original, for whoever may edit it: the categories not to suggest again (the editor). */
  dismissed?: string[];
  parent: RecipeLink | null;
  /** Variants of this recipe the reader may see. */
  variants: RecipeLink[];
  created: string;
}

/** A translation waiting: queued, being made, waiting for tomorrow's budget, or given up (in the last day). */
/**
 * GET /api/tags: the categories' names in a language, by tag (a tag without one is shown as written), and the
 * categories the editor offers (those of one's own recipes and of those shared with one), with how many recipes each.
 */
export interface TagLabels {
  lang: Lang;
  labels: Record<string, string>;
  tags: Record<string, number>;
  names: Record<string, string[]>;
}

export interface TranslationState {
  lang: Lang;
  status: 'queued' | 'working' | 'tomorrow' | 'failed';
}
/**
 * One line of « Waiting translations »: a recipe (its title in the reader's language) and the language asked for.
 * `reason`, for a failure: the answer did not fit the recipe, or the service did not answer.
 */
export interface WaitingTranslation extends TranslationState {
  id: number;
  recipe: string;
  title: string;
  reason?: 'answer' | 'service';
}
/**
 * GET /api/translations/waiting, and the answer of POST /api/translations/retry { id? } (one failure, or all of them):
 * the requests for the reader's own recipes, and those they asked for on a recipe they may still read. Failures first,
 * then in the queue's order. `ahead`: how many other requests come before their first waiting one, a count only.
 * `tomorrow`: the day's budget is spent.
 */
export interface WaitingView {
  requests: WaitingTranslation[];
  ahead: number;
  tomorrow: boolean;
}
/** Which version of a recipe is shown, and what else there is. */
export interface VersionView {
  /** The language shown: the original's, or a translation's. */
  lang: Lang;
  /** The language the recipe is written in. */
  original: Lang;
  /** The original, a machine translation (« Translated automatically »), or a human one (« Reviewed »). */
  origin: 'original' | 'machine' | 'human';
  /** A human translation whose recipe changed since: to review. */
  review: boolean;
  /** The recipe changed since this translation was made (a machine one is being made again). */
  stale: boolean;
  /** The model of a machine translation. */
  model: string | null;
  /** The version shown is in the page's language or one of the reader's: else the page offers to translate it. */
  readable: boolean;
  /** The languages it can be read in: the original's first, then its translations'. */
  available: Lang[];
  pending: TranslationState[];
  /**
   * The translation that opening this recipe starts for this reader (POST /api/recipes/:id/opened, sent by the page once
   * the recipe has been on screen a moment), or null: out-of-date, or in none of the languages they read.
   */
  auto: TranslationState | null;
}
/**
 * In a list, the recipes whose title is being translated into the page's language, and whether that waits for tomorrow.
 * GET /api/titles?ids=… answers the same, with the titles made since, by recipe.
 */
export interface TitlesView {
  waiting: string[];
  tomorrow: boolean;
  made?: Record<string, string>;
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
  /** A photo to fetch from the web (from an import), for a new recipe. */
  photoUrl?: string | null;
  /** Where an imported recipe comes from (« recipekeeper:<id> »): set on creation only, never shown. */
  origin?: string | null;
  /** With an origin: the hashes of its photos as exported, in order. The answer says which ones to send (missing). */
  photoHashes?: string[];
}

/**
 * Which recipes a list or the home page shows: all those of the signed-in account and shared with it (all), its own
 * (mine), those shared in one of its groups (g:<group id>) or with one of a group's sub-groups (s:<sub-group id>,
 * what Potluck calls a family), or the public ones of anyone (public, the only one without an account).
 */
export type RecipeFilter = 'all' | 'mine' | 'public' | `g:${string}` | `s:${string}`;
/**
 * The « Sharing » choice of a list, among the account's own recipes only: none (only visible to me: not public, shared
 * with nobody), private (not public, shared or not) or no:<group> (what the whole of one of my groups has not received,
 * public or not).
 */
export type RecipeSharing = 'none' | 'private' | `no:${string}`;
/** A group as a filter, with the sub-groups that recipes the account reads are shared with. */
export interface FilterGroup {
  id: string;
  name: string;
  subgroups: { id: string; name: string }[];
}
/** A category: a tag ('' for the recipes without one), how many recipes have it, and some of their photos. */
export interface Category {
  tag: string;
  count: number;
  /** The photo of the latest changed recipe with one: what a page from before `photos` shows. */
  photo: string | null;
  /** The main photos of a few of its recipes, picked at random at each request. Absent from an older API's answer. */
  photos?: string[];
}
/** GET /api/home?filter=…: the signed-in home page. */
export interface HomeView {
  filters: FilterGroup[];
  /** The categories of the recipes the filter shows, sorted by name, those without a tag last. */
  categories: Category[];
  /** The latest changed of them, a few. */
  recent: RecipeCard[];
  /** How many recipes the filter shows. */
  total: number;
  /** The titles of the latest ones on their way into the page's language, if any. */
  titles?: TitlesView;
}
/** GET /api/recipes?filter=…&sharing=…&tag=…&q=…&sort=title|recent&cursor=…: one page of a list. */
export interface ListView {
  recipes: RecipeCard[];
  /** The cursor of the next page, or null on the last one. */
  next: string | null;
  /** On the first page (no cursor): the filters, as in HomeView. */
  filters?: FilterGroup[];
  titles?: TitlesView;
}
/**
 * GET /api/recipes?…&cursor=…&names=1: the rest of a list from the cursor, ids and titles only, up to 1000 at a time:
 * how the End key reaches a long list's last recipe (src/ui/browse.ts).
 */
export interface ListNames {
  recipes: Pick<RecipeCard, 'id' | 'title'>[];
  next: string | null;
}
/** GET /api/explore?q=…: public recipes. */
export interface ExploreView {
  recipes: RecipeCard[];
  titles?: TitlesView;
}

/**
 * A recipe one may edit that a site's one looks like (server/similar.ts), for the person to say whether it is the same.
 * `known`: it has this very source.
 */
export interface SimilarRecipe {
  id: string;
  title: string;
  known?: true;
}
/** POST /api/import: a recipe read on a web page, to review before saving. */
export interface ImportedRecipe extends RecipeInput {
  photoUrl: string | null;
  sourceUrl: string;
  similar?: SimilarRecipe;
  /** Read from the page's text, which describes no recipe: to check. */
  fromText?: true;
  /** The page's text holds several recipes: this is the first one. */
  several?: true;
  /** How many other recipes a page read from its text links to: a bulk import of its address lists them. */
  leads?: number;
}

/** A recipe a bulk import offers: its address (as it is known: no #fragment, no tracking), its name when the page says it,
 * and my recipe imported from it already, if any, else the one with its title. */
export interface BulkLink {
  url: string;
  title: string | null;
  existing: string | null;
  similar?: SimilarRecipe;
  /** As in ImportedRecipe, when the page given is itself the recipe. */
  fromText?: true;
  several?: true;
}
/** POST /api/import/links: what a bulk import offers, at most LIMITS.bulk. */
export interface BulkLinks {
  links: BulkLink[];
  /** They were found in an article (not pasted, nor the page itself a recipe). */
  article: boolean;
  /** There were more than LIMITS.bulk: only the first ones are listed. */
  truncated: boolean;
  /** The article's pages read (its next pages followed), when it is an article. */
  pages?: number;
  /** How many items the article's own list (its schema.org ItemList) says it has, when more than the links found: the
   * page loads the others as one scrolls, which the « Send to Popote » bookmarklet reaches. */
  listed?: number;
  /** They were sent by the « Send to Popote » bookmarklet, from the page as the person's browser showed it. */
  sent?: boolean;
}
/**
 * POST /api/import/one: the recipe imported, or mine already imported from that address (existing); or, nothing
 * created, the one it looks like (similar).
 */
export type BulkImported =
  | { id: string; title: string; existing: boolean; photo?: boolean; fromText?: true; several?: true; similar?: undefined }
  | { title: string; similar: SimilarRecipe };

/** POST /api/import/sent: my recipe that has the page sent as its source, to compare; else the recipe read on it. */
export type SentRecipe = { existing: string } | { existing: null; recipe: ImportedRecipe };

/** GET /api/sources: my recipes with a source address and no photo, but those dismissed (« Check the sources »). */
export interface SourcesView {
  recipes: { id: string; title: string; url: string }[];
}
/**
 * POST /api/recipes/:id/source (nothing, what the bookmarklet sent: { page, recipe }, or { url }, an address that is not
 * its source yet): what a recipe's source says
 * now, to compare (shared/compare.ts). What the page does not give is null or empty.
 */
export interface SourceRead {
  /** The language of its text, as read; its ingredients are read in it. */
  lang: Lang | null;
  /** The source's name: its author and its site. */
  source: string | null;
  servings: number | null;
  yield: string | null;
  prep: number | null;
  cook: number | null;
  ingredients: Ingredient[];
  steps: string[];
  /** A photo that answers, is no logo or placeholder, and is not the one the recipe already has. */
  photoUrl: string | null;
  /** As in ImportedRecipe. */
  fromText?: true;
  several?: true;
}

/** PUT and POST /api/recipes/:id/photo: the address of the photo added (or of the same one, already there). */
export interface PhotoAdded {
  photo: string;
}
/** PUT /api/recipes/:id/photos { order, remove }: the addresses of its photos as they are now, the main one first. */
export interface PhotosArranged {
  photos: string[];
}

/** POST /api/recipes, POST /api/recipes/:id/copy */
export interface Created {
  id: string;
  /** The photo from photoUrl was fetched. */
  photo?: boolean;
  /** The photoHashes the recipe does not have, to send with PUT /api/recipes/:id/photo?origin=<hash>. None for a recipe edited since its import. */
  missing?: string[];
  /** A recipe with this origin was already in the book: nothing was created, id is that recipe. */
  existing?: boolean;
  /** That recipe, untouched since its import, took the contents just sent (they differed). */
  refreshed?: boolean;
}

/** One text of a recipe and its translation, for the correction form. */
export interface TranslationSegment {
  kind: 'title' | 'summary' | 'yield' | 'notes' | 'heading' | 'ingredient' | 'plural' | 'line' | 'step';
  source: string;
  text: string;
}
/** GET /api/recipes/:id/translations/:lang: a translation to correct, text by text (the original's beside it). */
export interface TranslationEdit {
  lang: Lang;
  original: Lang;
  title: string;
  /** Null when there is no translation into that language yet (the texts are then the original's). */
  origin: 'machine' | 'human' | null;
  review: boolean;
  stale: boolean;
  segments: TranslationSegment[];
}
/** PUT /api/recipes/:id/translations/:lang: the corrected texts, one per segment, in order. */
export interface TranslationInput {
  texts: string[];
}
/** POST /api/recipes/:id/translate */
export interface TranslateRequest {
  lang: Lang;
}
/** POST /api/translations/batch: all my recipes into a language. */
export interface BatchResult {
  queued: number;
}
/** PUT /api/measures: « My measures » */
export interface MeasuresChoice {
  measures: Measures;
}
/** GET and PUT /api/reading-langs */
export interface ReadingLangs {
  langs: Lang[];
}

/**
 * POST /api/recipes/bulk: one action on several recipes (a list's selection). Making them public or private and
 * sharing them is for their owner; adding or removing categories, for whoever may edit them. `share` adds `readers` to whom each
 * is already shared with; `tag` adds `tags` to each one's categories, `untag` removes them. « Review categories »:
 * `dismiss` keeps `tags` from being suggested again for them, `sure` adds the categories the rules are sure of.
 */
export type BulkAction = 'public' | 'private' | 'share' | 'tag' | 'untag' | 'dismiss' | 'sure';
export interface BulkRequest {
  ids: string[];
  action: BulkAction;
  readers?: ShareTarget[];
  tags?: string[];
}
/**
 * GET /api/categories/review?cursor=…: a recipe the reader may edit, its categories, and those its title and
 * ingredients call for: sure ones (apply) and possible ones (suggest). It has at least one of those, or no category.
 */
export interface ReviewRecipe {
  id: string;
  title: string;
  tags: string[];
  apply: string[];
  suggest: string[];
}
/** Some of them, and where the next ones start: every page is read before the list is complete (or sorted). */
export interface ReviewView {
  recipes: ReviewRecipe[];
  next: string | null;
}
/** What became of each recipe: changed (or already so), or refused with the reason, in the request's language. */
export interface BulkResult {
  done: string[];
  failed: { id: string; code: string; error: string }[];
}
/** On those requests: the account the page is signed in to (SessionView.account); refused (401) when it no longer is. */
export const ACCOUNT_HEADER = 'popote-account';
/**
 * GET and PUT /api/recipes/:id/progress: how far the account is in a recipe, on all its devices. `progress` is there when
 * the device does not have it: newer than the version it asked about, or another device's copy, which came before the
 * one it sent (then not kept: to merge and send again).
 */
export interface ProgressView {
  /** The server's clock, in milliseconds. */
  now: number;
  /** The version kept, 0 for none. */
  version: number;
  progress?: Progress | null;
}
