// Comparing a recipe with its source (shared/compare.ts): what differs, and what does not. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareSource, diffLines } from '../shared/compare.ts';
import { cleanIngredients } from '../shared/recipe.ts';
import type { SourceRead } from '../shared/api.ts';

const ing = (lines: string[], lang: 'fr' | 'en' = 'fr') => cleanIngredients(lines, lang, 150, 400);
const mine = {
  lang: 'fr' as const,
  servings: 4,
  prep: 15,
  cook: null,
  ingredients: ing(['Pâte :', '1/2 tasse de farine', '', '2 œufs']),
  steps: ['Mélanger.', 'Cuire 10 minutes.'],
};
const source = (x: Partial<SourceRead> = {}): SourceRead => ({
  lang: 'fr',
  source: null,
  servings: 4,
  yield: null,
  prep: 15,
  cook: null,
  ingredients: mine.ingredients,
  steps: mine.steps,
  photoUrl: null,
  ...x,
});

test('the same recipe: nothing differs, however its lines are written or cut', () => {
  assert.deepEqual(compareSource(mine, source()), { differs: [], otherLang: false, missing: [] });
  assert.deepEqual(
    compareSource(mine, source({ ingredients: ing(['PÂTE', '½ tasse de farine', '2 œufs']), steps: ['Mélanger. Cuire  10 minutes'] }))
      .differs,
    [],
  );
});

test('what differs, and what the source does not give', () => {
  assert.deepEqual(
    compareSource(
      mine,
      source({
        servings: 6,
        prep: 20,
        cook: 30,
        ingredients: ing(['1 tasse de farine']),
        steps: ['Mélanger.'],
        photoUrl: 'https://x.example/a.jpg',
      }),
    ).differs,
    ['photo', 'servings', 'prep', 'cook', 'ingredients', 'steps'],
  );
  assert.deepEqual(
    compareSource(mine, source({ servings: null, prep: null, ingredients: [], steps: [], photoUrl: 'https://x.example/a.jpg' })),
    { differs: ['photo'], otherLang: false, missing: ['ingredients', 'steps'] },
  );
});

test('a source in another language: only what does not depend on it', () => {
  assert.deepEqual(
    compareSource(
      mine,
      source({ lang: 'en', servings: 6, ingredients: ing(['1 cup flour'], 'en'), steps: ['Mix.'], photoUrl: 'https://x.example/a.jpg' }),
    ),
    { differs: ['photo', 'servings'], otherLang: true, missing: [] },
  );
  assert.deepEqual(compareSource(mine, source({ lang: null, steps: ['Autre.'] })).differs, ['steps'], 'an unknown language is compared');
});

test('lines side by side', () => {
  assert.deepEqual(
    diffLines(['a', 'b', 'c'], ['A.', 'x', 'c', 'd']).map(l => l.in + ':' + l.text),
    ['both:a', 'mine:b', 'source:x', 'both:c', 'source:d'],
  );
  assert.deepEqual(diffLines([], ['a']), [{ in: 'source', text: 'a' }]);
});
