// The categories' names in the page's language (server/tags.ts): a recipe keeps its tags as written (« desserts »),
// the page shows each one's label in the reader's language when there is one (« desserts » → « desserts », « pains » →
// « breads »), else the tag. Loaded once per language and session (a visitor gets only the public recipes' ones).
import type { TagLabels } from '../../shared/api.ts';
import { api } from './api.ts';
import { lang } from './lang.ts';
import { known } from './session.ts';

let labels: Record<string, string> = {};
let counts: Record<string, number> = {};
let loadedFor = '';
let loading: Promise<void> | null = null;

/**
 * The labels for the page's language and this session, fetched unless already there (or `fresh`, for the editor, which
 * offers the categories as they are now). A failure leaves the tags as written.
 */
export function loadTags(fresh = false): Promise<void> {
  const key = lang() + '|' + (known()?.signedIn ? 1 : 0);
  if (key === loadedFor && !fresh) return Promise.resolve();
  if (loading) return loading;
  loading = api<TagLabels>('GET', '/tags')
    .then(r => { labels = r.labels; counts = r.tags ?? {}; loadedFor = key; })
    .catch(() => { labels = {}; counts = {}; })
    .finally(() => { loading = null; });
  return loading;
}

/** A tag's name in the page's language: its label, else the tag as written. */
export const tagLabel = (tag: string): string => labels[tag] ?? tag;
/** The categories in one's reach (own recipes and those shared with one), with how many recipes each. */
export const reachableTags = (): Record<string, number> => counts;
