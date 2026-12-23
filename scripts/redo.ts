// Which machine translations to make again after the prompts or the models changed, and the SQL that queues them
// (« translations.ts redo »). No database here, so the tests can run it on their own.
//
// Only what Workers AI made (model @cf/…) before the given moment: never a person's translation, nor the backfill made
// outside it, some of it corrected by hand. What is queued keeps showing until its new version takes its place.
import { isLang, type Lang } from 'descaps-common';
import { segments, type Segment, type Translatable } from '../shared/translation.ts';
import { PRIORITY, DEFAULT_MODEL, estimate, trapsIn } from '../server/translate.ts';

/** A translation as REDO_ROWS gives it, with its recipe's text. */
export interface RedoRow {
  id: string;
  /** The language it is written in, and the one it was translated into. */
  from: string | null;
  to: string;
  kind: 'recipe' | 'title';
  title: string;
  summary: string | null;
  yield: string | null;
  notes: string | null;
  ingredients: string;
  steps: string;
}
const quote = (s: string): string => `'${s.replace(/'/g, "''")}'`;
/** Made by Workers AI before a moment. */
const made = (before: string, t = ''): string => `${t}model LIKE '@cf/%' AND ${t}updated < ${quote(before)}`;
const TEXT = 'r.id, r.lang "from", t.lang "to", r.title, r.summary, r.yield, r.notes, r.ingredients, r.steps';
/** The machine translations made before a moment, and the titles made alone that a list still shows. */
export const redoRows = (before: string): string =>
  `SELECT 'recipe' kind, ${TEXT} FROM recipe_translations t JOIN recipes r ON r.id=t.recipe_id
     WHERE t.origin='machine' AND ${made(before, 't.')}
   UNION ALL SELECT 'title' kind, ${TEXT} FROM title_translations t JOIN recipes r ON r.id=t.recipe_id
     WHERE t.status='done' AND ${made(before, 't.')}
       AND NOT EXISTS (SELECT 1 FROM recipe_translations f WHERE f.recipe_id=t.recipe_id AND f.lang=t.lang)`;

const list = (s: string): unknown[] => {
  try {
    const v = JSON.parse(s || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const textOf = (r: RedoRow): Translatable => ({
  title: r.title,
  summary: r.summary,
  yield: r.yield,
  notes: r.notes,
  ingredients: list(r.ingredients) as Translatable['ingredients'],
  steps: list(r.steps).map(String),
});

export interface Redo {
  recipes: RedoRow[];
  titles: RedoRow[];
  /** About what making them again costs. */
  neurons: number;
  sql: string[];
}
/**
 * Those to make again: the ones whose original holds a trap of the prompts (trapsIn), or all of them (`all`, for a
 * language whose model changed), into the given languages. The SQL may be run twice: what is queued or made since stays.
 */
export function redo(
  rows: RedoRow[],
  o: { before: string; now: string; to?: Lang[]; all?: boolean; models?: Partial<Record<Lang, string>> },
): Redo {
  const out: Redo = { recipes: [], titles: [], neurons: 0, sql: [] };
  const batches = new Map<string, Segment[]>();
  for (const r of rows) {
    const { from, to } = r;
    if (!isLang(from) || !isLang(to) || from === to || (o.to && !o.to.includes(to))) continue;
    const segs: Segment[] = r.kind === 'title' ? [{ kind: 'title', text: r.title }] : segments(textOf(r));
    const texts = segs.map(s => s.text);
    if (!o.all && !trapsIn(texts, from, to).length) continue;
    const at = `recipe_id=${quote(r.id)} AND lang=${quote(to)}`;
    if (r.kind === 'title') {
      out.titles.push(r);
      batches.set(`${from}>${to}`, [...(batches.get(`${from}>${to}`) ?? []), ...segs]);
      out.sql.push(`UPDATE title_translations SET status='queued', tries=0 WHERE ${at} AND status='done' AND ${made(o.before)};`);
      continue;
    }
    out.recipes.push(r);
    out.neurons += estimate(o.models?.[to] ?? DEFAULT_MODEL, segs, from, to);
    // Without the hash of its text, it is out of date for the app: made again from the queue, or when someone opens it.
    out.sql.push(
      `UPDATE recipe_translations SET source_hash='' WHERE ${at} AND origin='machine' AND ${made(o.before)};`,
      `INSERT INTO translation_requests (recipe_id, lang, priority, status, created, updated)
  SELECT recipe_id, lang, ${PRIORITY.batch}, 'queued', ${quote(o.now)}, ${quote(o.now)} FROM recipe_translations WHERE ${at} AND origin='machine' AND source_hash=''
  ON CONFLICT DO NOTHING;`,
    );
  }
  for (const [pair, segs] of batches) {
    const [from, to] = pair.split('>') as [Lang, Lang];
    out.neurons += estimate(o.models?.[to] ?? DEFAULT_MODEL, segs, from, to);
  }
  return out;
}
