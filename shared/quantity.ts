// Scaling a recipe: the quantity at the start of an ingredient line, multiplied by the ratio of servings.
// « 2 1/2 tasses de farine », « 1,5 kg », « ½ c. à thé », « 2-3 gousses », « 1½ cup » are read; the rest of the line
// is left as written. The result keeps the line's style: fractions stay fractions, a decimal comma stays a comma.

const UNICODE: Record<string, number> = {
  '½': 1 / 2,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '¼': 1 / 4,
  '¾': 3 / 4,
  '⅕': 1 / 5,
  '⅖': 2 / 5,
  '⅗': 3 / 5,
  '⅘': 4 / 5,
  '⅙': 1 / 6,
  '⅚': 5 / 6,
  '⅛': 1 / 8,
  '⅜': 3 / 8,
  '⅝': 5 / 8,
  '⅞': 7 / 8,
};
const FRACTIONS: [number, string][] = [
  [1 / 8, '⅛'],
  [1 / 4, '¼'],
  [1 / 3, '⅓'],
  [3 / 8, '⅜'],
  [1 / 2, '½'],
  [5 / 8, '⅝'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
  [7 / 8, '⅞'],
];
/** The fractions written as one character. */
export const U = Object.keys(UNICODE).join('');

// One amount: « 2 1/2 », « 2½ », « ½ », « 1/2 », « 1,5 », « 1.5 », « 3 ».
export const AMOUNT = `(?:\\d+\\s*[${U}]|\\d+\\s+\\d+\\s*/\\s*\\d+|\\d+\\s*/\\s*\\d+|[${U}]|\\d+(?:[.,]\\d+)?)`;
// A leading amount or range (« 2-3 », « 2 à 3 », « 2 to 3 »), then the rest of the line.
const LEAD = new RegExp(`^(\\s*)(${AMOUNT})(?:(\\s*(?:-|–|—|à|a|to|bis|〜|~)\\s*)(${AMOUNT}))?(?=$|[^\\d/.,])`, 'i');

/** The value of one amount, or null. */
export function amountValue(s: string): number | null {
  s = s.trim();
  let m: RegExpMatchArray | null;
  if ((m = s.match(new RegExp(`^(\\d+)\\s*([${U}])$`)))) return Number(m[1]) + UNICODE[m[2]];
  if ((m = s.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/))) return Number(m[3]) ? Number(m[1]) + Number(m[2]) / Number(m[3]) : null;
  if ((m = s.match(/^(\d+)\s*\/\s*(\d+)$/))) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : null;
  if (UNICODE[s] !== undefined) return UNICODE[s];
  if (/^\d+(?:[.,]\d+)?$/.test(s)) return Number(s.replace(',', '.'));
  return null;
}

/** An amount written back: as a fraction when the original was one and it falls near a common one, else a short decimal. */
export function formatAmount(n: number, style: { fraction: boolean; comma: boolean }): string {
  if (style.fraction) {
    const whole = Math.floor(n + 1e-9),
      rest = n - whole;
    if (rest < 0.04) return whole ? String(whole) : '⅛';
    if (rest > 0.96) return String(whole + 1);
    const near = FRACTIONS.find(([v]) => Math.abs(v - rest) < 0.04);
    if (near) return whole ? `${whole} ${near[1]}` : near[1];
    // Between the common fractions: the nearest eighth, as measuring cups and spoons go (never less than ⅛).
    const eighths = Math.max(whole ? 0 : 1, Math.round(rest * 8));
    if (eighths === 8) return String(whole + 1);
    const f = FRACTIONS.find(([v]) => Math.abs(v - eighths / 8) < 1e-9)?.[1];
    if (!eighths) return String(whole);
    return whole ? `${whole} ${f}` : (f as string);
  }
  const r = n >= 10 ? Math.round(n) : n >= 1 ? Math.round(n * 10) / 10 : Math.round(n * 100) / 100;
  const s = String(r || Math.round(n * 1000) / 1000);
  return style.comma ? s.replace('.', ',') : s;
}

/** An ingredient line with its leading quantity multiplied by `factor`; unchanged when it has none or factor is 1. */
export function scaleLine(line: string, factor: number): string {
  if (!Number.isFinite(factor) || factor <= 0 || Math.abs(factor - 1) < 1e-9) return line;
  const m = line.match(LEAD);
  if (!m) return line;
  const [all, space, first, sep, second] = m;
  // Fractions stay fractions; a small whole number may become one (2 → 1 ½), a weight in grams does not (250 → 125).
  const one = (a: string): string | null => {
    const v = amountValue(a);
    if (v === null) return null;
    const fraction = /[/]/.test(a) || new RegExp(`[${U}]`).test(a) || (!/[.,]/.test(a) && v * factor < 10);
    return formatAmount(v * factor, { fraction, comma: /,/.test(a) });
  };
  const a = one(first);
  if (a === null) return line;
  const b = second ? one(second) : null;
  return space + a + (second && b !== null ? sep + b : '') + line.slice(all.length);
}

/** The first number of a yield (« 4 portions », « Serves 6-8 », « 12 »), or null. */
export function servingsOf(raw: unknown): number | null {
  const m = String(raw ?? '').match(new RegExp(AMOUNT));
  const v = m ? amountValue(m[0]) : null;
  return v && v > 0 ? v : null;
}

/** The amount (or range) a line starts with, and the rest of the line; null when it starts with none. */
export function leadingAmount(line: string): { q: number; q2: number | null; rest: string } | null {
  const m = line.match(LEAD);
  if (!m) return null;
  const q = amountValue(m[2]),
    q2 = m[4] ? amountValue(m[4]) : null;
  if (q === null || !(q > 0)) return null;
  return { q, q2: q2 !== null && q2 > q ? q2 : null, rest: line.slice(m[0].length) };
}
