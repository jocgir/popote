// The categories' names in the page's language (server/tags.ts): a recipe keeps its tags as written (« desserts »),
// the page shows each one's label in the reader's language when there is one (« desserts » → « desserts », « pains » →
// « breads »), else the tag. Loaded once per language and session (a visitor gets only the public recipes' ones).
import type { TagLabels } from '../../shared/api.ts';
import { api } from './api.ts';
import { lang } from './lang.ts';
import { known } from './session.ts';

let labels: Record<string, string> = {};
let loadedFor = '';
let loading: Promise<void> | null = null;

/** The labels for the page's language and this session, fetched unless already there. A failure leaves the tags as written. */
export function loadTags(): Promise<void> {
  const key = lang() + '|' + (known()?.signedIn ? 1 : 0);
  if (key === loadedFor) return Promise.resolve();
  if (loading) return loading;
  loading = api<TagLabels>('GET', '/tags')
    .then(r => { labels = r.labels; loadedFor = key; })
    .catch(() => { labels = {}; })
    .finally(() => { loading = null; });
  return loading;
}

/** A tag's name in the page's language: its label, else the tag as written. */
export const tagLabel = (tag: string): string => labels[tag] ?? tag;
