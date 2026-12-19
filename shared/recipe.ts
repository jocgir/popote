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

/** Lines from a text box or a list: trimmed, empty ones dropped, each and the whole clipped. */
export function cleanLines(raw: unknown, max: number, each: number): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/\r?\n/) : [];
  return list.map(x => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, each)).filter(Boolean).slice(0, max);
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
