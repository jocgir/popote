// The categories' names in the page's language (server/tags.ts): a recipe keeps its tags as written (« desserts »),
// the page shows each one's label in the reader's language when there is one (« desserts » → « desserts », « pains » →
// « breads »), else the tag. Loaded once per language and session (a visitor gets only the public recipes' ones).
import type { NamedTag } from '../../shared/tags.ts';
import type { TagLabels } from '../../shared/api.ts';
import { api } from './api.ts';
import { lang } from './lang.ts';
import { known } from './session.ts';

let labels: Record<string, string> = {};
let counts: Record<string, number> = {};
let names: Record<string, string[]> = {};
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
    .then(r => {
      labels = r.labels;
      counts = r.tags ?? {};
      names = r.names ?? {};
      loadedFor = key;
    })
    .catch(() => {
      labels = {};
      counts = {};
      names = {};
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** A tag's name in the page's language: its label, else the tag as written. */
export const tagLabel = (tag: string): string => labels[tag] ?? tag;
/** The categories in one's reach (own recipes and those shared with one), with how many recipes each. */
export const reachableTags = (): Record<string, number> => counts;
/** The same with their names (the page's language, French and English), the most used first: what the rules look among. */
export const namedTags = (): NamedTag[] =>
  Object.keys(counts)
    .sort((a, b) => counts[b] - counts[a] || (a < b ? -1 : 1))
    .map(tag => ({ tag, labels: [...new Set([...(labels[tag] ? [labels[tag]] : []), ...(names[tag] ?? [])])] }));
