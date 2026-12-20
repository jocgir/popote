// What a recipe may hold, and how its lines read: shared by the server (which enforces it) and the page.

export const LIMITS = {
  title: 120, summary: 600, author: 80, yield: 60, source: 200, url: 600, notes: 6000,
  line: 400, ingredients: 150, step: 3000, steps: 80, tag: 30, tags: 12, servings: 1000, minutes: 100000,
  photoBytes: 1_900_000
} as const;

/** A line ending with ':' is a section heading (« Glaçage : »), neither an ingredient nor a step. */
export const isHeading = (line: string): boolean => /[:：]\s*$/.test(line) && line.trim().length > 1;
/** The heading without its colon. */
export const headingText = (line: string): string => line.replace(/\s*[:：]\s*$/, '');

/**
 * « ou », « or » alone on a line, between two ingredients or two groups of them: the choice between them, not an
 * ingredient to tick. Checked before isHeading, so « ou : » is one too.
 */
export const isAlternative = (line: string): boolean =>
  /^[\s(\-–—]*(?:ou|ou bien|or|o|oppure|oder|ou então|или|либо|または|もしくは|或|或者|또는|या|oswa)[\s)\-–—:：]*$/iu.test(line);

/**
 * Lines from a text box or a list: trimmed, each and the whole clipped. Empty ones are dropped, unless gaps is set: then
 * an empty line between two others is kept, once, as a group separator (the ingredients of the cake, then those of the
 * frosting), except next to a heading, which already separates.
 */
export function cleanLines(raw: unknown, max: number, each: number, gaps = false): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/\r?\n/) : [];
  const lines = list.map(x => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, each));
  if (!gaps) return lines.filter(Boolean).slice(0, max);
  const out: string[] = [];
  for (const l of lines) {
    if (l) out.push(l);
    else if (out.length && out[out.length - 1] && !isHeading(out[out.length - 1])) out.push('');
  }
  // A gap before a heading or at the end separates nothing.
  return out.filter((l, i) => l || (i + 1 < out.length && !isHeading(out[i + 1]))).slice(0, max)
    .filter((l, i, a) => l || i + 1 < a.length);
}
/** Tags: from a list or « a, b, c », lowercased, without duplicates. */
export function cleanTags(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,;#\n]/) : [];
  const out: string[] = [];
  for (const x of list) {
    const t = String(x ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase().slice(0, LIMITS.tag);
    if (t && !out.includes(t)) out.push(t);
  }
  return out.slice(0, LIMITS.tags);
}

/** An ingredient list as it reads: lines, headings, gaps between groups, and choices between groups of lines. */
export type IngredientItem =
  | { kind: 'line' | 'heading'; text: string }
  | { kind: 'gap' }
  | { kind: 'choice'; or: string[]; options: IngredientItem[][] };

const isBound = (l: string): boolean => !l || isHeading(l);

/**
 * The ingredients grouped for reading. « ou » chooses between whole groups: what comes before it back to the previous
 * blank line or heading, and what comes after it up to the next one (« 4 cups lemonade / or / 3 cups water, ½ cup lemon
 * juice, ⅓ cup sugar »). After a blank line, or before a heading, the choice is between whole sections (a sauce or
 * fruits). A side that runs to the very start or end of the list, with nothing to close it, is a single line, since
 * nothing says how far it reaches.
 */
export function ingredientItems(lines: string[]): IngredientItem[] {
  const out: IngredientItem[] = [];
  const item = (l: string): IngredientItem => !l ? { kind: 'gap' } : isHeading(l) ? { kind: 'heading', text: l } : { kind: 'line', text: l };
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    const prev = out[out.length - 1];
    const next = lines[i + 1];
    if (!isAlternative(l) || !prev || next === undefined || isAlternative(next) || !next) { out.push(isAlternative(l) ? { kind: 'line', text: l } : item(l)); i++; continue; }
    // The side after: a whole section after a heading, else the lines up to the next blank line, heading or « ou ».
    let end = i + 1;
    if (isHeading(next)) { end++; while (end < lines.length && lines[end] && !isHeading(lines[end]) && !isAlternative(lines[end])) end++; }
    else {
      while (end < lines.length && !isBound(lines[end]) && !isAlternative(lines[end])) end++;
      if (end === lines.length && end - i > 2) end = i + 2;
    }
    const after = lines.slice(i + 1, end).map(item);
    if (prev.kind === 'choice') { prev.or.push(l); prev.options.push(after); i = end; continue; }
    // The side before: taken back from what is already read.
    let from = out.length;
    if (prev.kind === 'gap') {
      out.pop(); from = out.length;
      while (from > 0 && out[from - 1].kind !== 'gap' && out[from - 1].kind !== 'heading') from--;
      if (from > 0 && out[from - 1].kind === 'heading') from--;
    } else {
      while (from > 0 && out[from - 1].kind === 'line') from--;
      if (from === 0 && out.length > 1) from = out.length - 1;
    }
    const before = out.splice(from);
    out.push({ kind: 'choice', or: [l], options: [before, after] });
    i = end;
  }
  // The choice's frame already sets it apart: no gap beside it.
  return out.filter((it, k) => it.kind !== 'gap' || (out[k - 1]?.kind !== 'choice' && out[k + 1]?.kind !== 'choice'));
}
