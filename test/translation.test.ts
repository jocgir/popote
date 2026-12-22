// What of a recipe is translated and how it is put back, when a translation is out of date, and which version a reader
// sees (shared/translation.ts). Made-up recipes only.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applySegments, chooseVersion, mergeIngredients, segments, sourceHash, type Translatable } from '../shared/translation.ts';
import { formatIngredient } from '../shared/units.ts';

const tarte: Translatable = {
  title: 'Tarte au sucre',
  summary: 'La tarte de grand-maman.',
  yield: '1 tarte',
  notes: null,
  ingredients: [
    { q: 1, t: 'abaisse' },
    '',
    { q: 1, u: 'cup', t: 'cassonade' },
    { q: 2, t: 'œuf', p: 'œufs' },
    'ou',
    { q: 1, u: 'cup', t: 'sirop d’érable' },
    'Garniture :',
    'Sel et poivre',
  ],
  steps: ['Cuisson :', 'Mélanger.', 'Cuire 45 minutes à 180 °C.'],
};
/** What the fake translator does: each text marked with the language. */
const mark = (r: Translatable, to: string): string[] =>
  segments(r).map(s => (s.kind === 'heading' ? `[${to}] ${s.text.replace(/\s*:$/, '')}` : `[${to}] ${s.text}`));

test('segments: the texts only, in order, with what each one is', () => {
  assert.deepEqual(
    segments(tarte).map(s => [s.kind, s.text]),
    [
      ['title', 'Tarte au sucre'],
      ['summary', 'La tarte de grand-maman.'],
      ['yield', '1 tarte'],
      ['ingredient', 'abaisse'],
      ['plural', 'abaisse'],
      ['ingredient', 'cassonade'],
      ['ingredient', 'œuf'],
      ['plural', 'œufs'],
      ['ingredient', 'sirop d’érable'],
      ['heading', 'Garniture :'],
      ['line', 'Sel et poivre'],
      ['heading', 'Cuisson :'],
      ['step', 'Mélanger.'],
      ['step', 'Cuire 45 minutes à 180 °C.'],
    ],
  );
});

test('applySegments: quantities and units stay, headings keep a colon, « ou » becomes the language’s word', () => {
  const en = applySegments(
    tarte,
    [
      'Sugar pie',
      'Grandma’s pie.',
      '1 pie',
      'pie crust',
      'pie crusts',
      'brown sugar',
      'egg',
      'eggs',
      'maple syrup',
      'Topping',
      'Salt and pepper',
      'Baking:',
      'Mix.',
      'Bake 45 minutes at 180 °C.',
    ],
    'en',
  )!;
  assert.deepEqual(en.ingredients, [
    { q: 1, t: 'pie crust', p: 'pie crusts' },
    '',
    { q: 1, u: 'cup', t: 'brown sugar' },
    { q: 2, t: 'egg', p: 'eggs' },
    'or',
    { q: 1, u: 'cup', t: 'maple syrup' },
    'Topping:',
    'Salt and pepper',
  ]);
  assert.deepEqual(en.steps, ['Baking:', 'Mix.', 'Bake 45 minutes at 180 °C.']);
  assert.equal(en.notes, null);
  // The unit is written in the translation's language, from the catalogs.
  assert.equal(formatIngredient(en.ingredients[2] as never, 2, 'en'), '2 cups brown sugar');
  assert.equal(formatIngredient(en.ingredients[3] as never, 1, 'en'), '2 eggs');
  const fr = applySegments(tarte, mark(tarte, 'fr'), 'fr')!;
  assert.equal(fr.ingredients[6], '[fr] Garniture :', 'French spaces its colon');
  assert.equal(applySegments(tarte, mark(tarte, 'ja'), 'ja')!.steps[0], '[ja] Cuisson：');
});

test('applySegments refuses an answer that does not fit', () => {
  const texts = mark(tarte, 'en');
  assert.equal(applySegments(tarte, texts.slice(1), 'en'), null, 'one missing');
  assert.equal(applySegments(tarte, [...texts, 'extra'], 'en'), null, 'one too many');
  assert.equal(
    applySegments(
      tarte,
      texts.map((t, k) => (k === 3 ? '  ' : t)),
      'en',
    ),
    null,
    'an empty one',
  );
  assert.equal(
    applySegments(
      tarte,
      texts.map((t, k) => (k === 3 ? 42 : t)),
      'en',
    ),
    null,
    'not text',
  );
  assert.equal(
    applySegments(
      tarte,
      texts.map((t, k) => (k === 0 ? 'x'.repeat(500) : t)),
      'en',
    )!.title.length,
    120,
    'clipped',
  );
});

test('mergeIngredients: a translation takes the recipe’s current quantities and units', () => {
  const en = applySegments(tarte, mark(tarte, 'en'), 'en')!;
  const now = tarte.ingredients.map(x => (typeof x === 'object' && x.u === 'cup' ? { ...x, q: 3 } : x));
  const merged = mergeIngredients(now, en.ingredients);
  assert.deepEqual(merged[2], { q: 3, u: 'cup', t: '[en] cassonade' });
  assert.deepEqual(merged[3], { q: 2, t: '[en] œuf', p: '[en] œufs' });
  assert.deepEqual(mergeIngredients(now.slice(1), en.ingredients), en.ingredients, 'lines added or removed: as translated');
});

test('sourceHash: the text and its language, not the quantities', async () => {
  const h = await sourceHash(tarte, 'fr');
  assert.match(h, /^[0-9a-f]{24}$/);
  assert.equal(
    await sourceHash({ ...tarte, ingredients: tarte.ingredients.map(x => (typeof x === 'object' ? { ...x, q: 9 } : x)) }, 'fr'),
    h,
    'a quantity changed',
  );
  assert.notEqual(await sourceHash({ ...tarte, steps: [...tarte.steps, 'Servir.'] }, 'fr'), h, 'a step added');
  assert.notEqual(await sourceHash({ ...tarte, title: 'Tarte au sucre!' }, 'fr'), h, 'the title changed');
  assert.notEqual(await sourceHash(tarte, 'en'), h, 'another language');
});

test('chooseVersion: the reader’s language, else one they read, else the original with an offer', () => {
  // A French recipe translated into English.
  assert.deepEqual(chooseVersion('fr', 'fr', [], ['en']), { show: null, readable: true }, 'French reader: the original');
  assert.deepEqual(chooseVersion('fr', 'en', [], ['en']), { show: 'en', readable: true }, 'English reader: the translation');
  assert.deepEqual(chooseVersion('fr', 'en', [], []), { show: null, readable: false }, 'not made yet: the original (and it is queued)');
  assert.deepEqual(
    chooseVersion('fr', 'de', [], ['en']),
    { show: null, readable: false },
    'German reader: the original, offer to translate',
  );
  assert.deepEqual(chooseVersion('fr', 'de', ['en'], ['en']), { show: 'en', readable: true }, 'who also reads English: the English one');
  assert.deepEqual(chooseVersion('fr', 'de', ['fr', 'en'], ['en']), { show: null, readable: true }, 'who reads French first: the original');
  assert.deepEqual(chooseVersion('fr', 'de', ['en'], ['en', 'de']), { show: 'de', readable: true }, 'once in German: German');
  // Asked for: the original, or a version there is.
  assert.deepEqual(chooseVersion('fr', 'en', [], ['en'], 'original'), { show: null, readable: false });
  assert.deepEqual(chooseVersion('fr', 'en', [], ['en', 'it'], 'it'), { show: 'it', readable: false });
  assert.deepEqual(chooseVersion('fr', 'en', [], ['en'], 'it'), { show: 'en', readable: true }, 'a version there is not: as if not asked');
  assert.deepEqual(chooseVersion('fr', 'en', [], ['en'], 'fr'), { show: null, readable: false }, 'its own language is the original');
});
