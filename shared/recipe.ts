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
