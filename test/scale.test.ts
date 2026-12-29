// A recipe halved or doubled (shared/scale.ts): the quantities its steps repeat, what must stay as written, and the
// eggs that do not divide. Made-up recipes. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGS, type Lang } from 'descaps-common';
import { ovenNotes, type Measures } from '../shared/measures.ts';
import { cleanIngredients } from '../shared/recipe.ts';
import { isFactor } from '../shared/progress.ts';
import { eggPart, isTimes, stepNotes, tapped } from '../shared/scale.ts';

const LISTS: Partial<Record<Lang, string[]>> = {
  fr: [
    '½ tasse de sucre',
    '2 tasses de farine tout usage',
    '3 œufs',
    '250 ml de lait',
    '100 g de beurre, fondu',
    '1 tasse de confiture',
    '4 c. à soupe d’huile d’olive',
    '6 pommes de terre',
    '800 ml de lait de coco',
    '1 kg de pâte à pizza',
    'sel',
  ],
  en: [
    '½ cup granulated sugar',
    '2 cups all-purpose flour',
    '3 large eggs',
    '1 cup milk',
    '100 g butter, softened',
    '1 cup jam',
    '4 tbsp olive oil',
    '8 oz cream cheese',
    '2 cups chicken broth',
    'salt',
  ],
};
/** Steps as shown, the notes in place. */
const shown = (steps: string[], factor = 2, lang: Lang = 'fr', to: Measures = 'recipe', list = LISTS[lang] ?? []): string[] => {
  const notes = stepNotes(steps, cleanIngredients(list, lang, 150, 400), factor, lang, to);
  return steps.map((s, i) => {
    let out = '',
      from = 0;
    for (const n of [...ovenNotes(s, to), ...notes[i]].sort((a, b) => a.at - b.at)) {
      out += s.slice(from, n.at) + (n.inside ? '' : ' ') + n.text;
      from = n.at;
    }
    return out + s.slice(from);
  });
};
const table = (lang: Lang, factor: number, rows: [string, string][], to: Measures = 'recipe'): void => {
  for (const [step, want] of rows) assert.equal(shown([step], factor, lang, to)[0], want);
};
const kept = (lang: Lang, steps: string[], list?: string[]): void => {
  for (const s of steps) assert.equal(shown([s], 2, lang, 'recipe', list)[0], s);
};

test('a quantity of an ingredient, repeated in a step, is scaled beside the original', () => {
  table('fr', 2, [
    ['Ajouter ¼ tasse de sucre.', 'Ajouter ¼ tasse (→ ½ tasse) de sucre.'],
    ['Ajouter 1/4 tasse de sucre et mélanger.', 'Ajouter 1/4 tasse (→ ½ tasse) de sucre et mélanger.'],
    ['Battre les 3 œufs avec 100 g de beurre fondu.', 'Battre les 3 œufs (→ 6) avec 100 g (→ 200 g) de beurre fondu.'],
    ['Verser 2 c. à soupe d’huile d’olive dans la poêle.', 'Verser 2 c. à soupe (→ 4 c. à soupe) d’huile d’olive dans la poêle.'],
    ['Peler 6 pommes de terre.', 'Peler 6 pommes de terre (→ 12).'],
    ['Verser 400 ml de lait de coco.', 'Verser 400 ml (→ 800 ml) de lait de coco.'],
    // Written in two measures: one parenthesis.
    ['Ajouter 1 tasse (250 ml) de lait.', 'Ajouter 1 tasse (250 ml; → 2 tasses) de lait.'],
    ['Ajouter 250 ml / 1 tasse de lait.', 'Ajouter 250 ml / 1 tasse (→ 500 ml) de lait.'],
    ['Ajouter 1 à 2 tasses de farine.', 'Ajouter 1 à 2 tasses (→ 2–4 tasses) de farine.'],
  ]);
  table('en', 0.5, [
    ['Add ¼ cup sugar and stir.', 'Add ¼ cup (→ 2 tbsp) sugar and stir.'],
    ['Beat in 2 large eggs, then 1 cup of the flour.', 'Beat in 2 large eggs (→ 1), then 1 cup (→ ½ cup) of the flour.'],
    ['Add 2 tbsp. olive oil.', 'Add 2 tbsp. (→ 1 tbsp) olive oil.'],
    ['Beat 8 oz cream cheese until smooth.', 'Beat 8 oz (→ 4 oz) cream cheese until smooth.'],
    ['Whisk 3 eggs for 2 minutes.', 'Whisk 3 eggs (→ 1 ½) for 2 minutes.'],
  ]);
});

test('in doubt, the step stays as written', () => {
  kept('fr', [
    // Times, temperatures, pans.
    'Cuire 30 minutes à 180 °C.',
    'Beurrer un moule de 23 x 33 cm.',
    'Verser dans un moule de 2 l.',
    // For each piece, a few at a time, a part of.
    'Verser ¼ tasse de lait pour chaque crêpe.',
    'Ajouter 2 œufs à la fois.',
    'Ajouter la farine, ½ tasse de farine à la fois.',
    'Mettre ½ tasse de confiture par gâteau.',
    'Ajouter la moitié de 1 tasse de lait.',
    'Verser ½ tasse de lait. Cuire. Répéter avec le reste.',
    // A small part of it, and nothing about the rest: maybe on each one.
    'Déposer 1 c. à soupe de confiture au centre.',
    // Another ingredient, none, or more than the list has.
    'Ajouter ¼ tasse de sucre glace.',
    'Ajouter ½ tasse de lait concentré.',
    'Ajouter 2 tasses d’eau.',
    'Ajouter 2 tasses de sucre.',
    'Ajouter 1 tasse du mélange.',
    // The size of something, and longer amounts.
    'Ouvrir une boîte de 400 ml de lait de coco.',
    'Former des boules de 400 g de pâte à pizza.',
    'Ajouter 1 tasse + 2 c. à soupe d’huile d’olive.',
    'Ajouter 100 g ou ½ tasse de sucre.',
    'Ajouter 2 ou 3 œufs.',
    'Prendre 2 x 100 g de beurre.',
    'Ajouter le sucre.',
  ]);
  kept('en', [
    'Bake for 30 minutes at 350 °F.',
    'Grease a 9 x 13 inch pan.',
    'Pour ¼ cup milk for each pancake.',
    'Add the eggs, 2 eggs at a time.',
    'Use ½ cup jam per cake.',
    'Add half of the 1 cup milk.',
    'Add ½ cup milk powder.',
    'Add 2-1/2 cups flour.',
    'Place 1 tbsp jam in the center.',
    'Add 1 cup plus 2 tbsp olive oil.',
    'Add 1 cup cream.',
  ]);
  // Not scaled at all, and languages whose words are not known.
  assert.equal(shown(['Ajouter ¼ tasse de sucre.'], 1)[0], 'Ajouter ¼ tasse de sucre.');
  for (const lang of LANGS.filter(l => !['fr', 'en', 'es', 'pt', 'de', 'it'].includes(l)))
    assert.deepEqual(stepNotes(['2 g x'], [{ q: 2, u: 'g', t: 'x' }], 2, lang, 'recipe'), [[]], lang);
});

test('a small part is scaled when the steps account for the rest', () => {
  kept('fr', ['Mêler 2 c. à soupe de confiture et le lait.']);
  assert.deepEqual(shown(['Mêler 2 c. à soupe de confiture et le lait.', 'Napper avec le reste de confiture.']), [
    'Mêler 2 c. à soupe (→ 4 c. à soupe) de confiture et le lait.',
    'Napper avec le reste de confiture.',
  ]);
  assert.deepEqual(shown(['Add ¼ cup jam.', 'Add ¾ cup jam.'], 2, 'en'), ['Add ¼ cup (→ ½ cup) jam.', 'Add ¾ cup (→ 1 ½ cups) jam.']);
});

test('with the oven notes and the reader’s measures: one parenthesis for each', () => {
  table(
    'fr',
    2,
    [
      [
        'Four à 180 °C. Mêler 100 g de beurre et ½ tasse de sucre.',
        'Four à 180 °C (350 °F). Mêler 100 g (→ ≈ ¾ tasse + 1 c. à soupe) de beurre et ½ tasse (→ 1 tasse) de sucre.',
      ],
    ],
    'cups',
  );
  table(
    'fr',
    2,
    [['Mêler ½ tasse de lait et 2 tasses de farine.', 'Mêler ½ tasse (→ 250 ml) de lait et 2 tasses (→ ≈ 525 g) de farine.']],
    'metric',
  );
});

test('in Spanish, Portuguese, Italian and German too', () => {
  const rows: [Lang, string[], string, string, string][] = [
    [
      'es',
      ['2 tazas de harina', '2 huevos'],
      'Mezclar 1 taza de harina con 2 huevos.',
      'Mezclar 1 taza (→ 2 tazas) de harina con 2 huevos (→ 4).',
      'Poner 1 taza de harina en cada molde.',
    ],
    [
      'pt',
      ['200 g de açúcar', '2 ovos'],
      'Bata 2 ovos com 100 g de açúcar.',
      'Bata 2 ovos (→ 4) com 100 g (→ 200 g) de açúcar.',
      'Use 100 g de açúcar por bolo.',
    ],
    [
      'it',
      ['200 g di farina', '2 uova'],
      'Unire 100 g di farina e 2 uova.',
      'Unire 100 g (→ 200 g) di farina e 2 uova (→ 4).',
      'Usare 100 g di farina per ogni torta.',
    ],
    [
      'de',
      ['200 g Zucker', '2 Eier'],
      '100 g Zucker mit 2 Eier verrühren.',
      '100 g (→ 200 g) Zucker mit 2 Eier (→ 4) verrühren.',
      'Je 100 g Zucker in die Formen geben.',
    ],
  ];
  for (const [lang, list, step, want, not] of rows) {
    assert.equal(shown([step], 2, lang, 'recipe', list)[0], want);
    kept(lang, [not], list);
  }
});

test('eggs that do not divide: how much of a beaten one', () => {
  const egg = (line: string, factor: number, lang: Lang = 'fr') => eggPart(cleanIngredients([line], lang, 1, 400)[0], factor, lang);
  assert.deepEqual(egg('3 œufs', 0.5), { part: '½', ml: 25, spoons: { q: 1.5, u: 'tbsp' } });
  assert.deepEqual(egg('1 large egg', 0.5, 'en'), { part: '½', ml: 25, spoons: { q: 1.5, u: 'tbsp' } });
  assert.deepEqual(egg('3 œufs battus', 1.25), { part: '¾', ml: 35, spoons: { q: 2.5, u: 'tbsp' } });
  assert.equal(egg('1 gros œuf', 1 / 3)?.part, '⅓');
  for (const [lang, name] of [
    ['es', 'huevos'],
    ['pt', 'ovos'],
    ['de', 'Eier'],
    ['it', 'uova'],
    ['ru', 'яйца'],
    ['zh', '鸡蛋'],
    ['ja', '卵'],
    ['ko', '달걀'],
    ['hi', 'अंडे'],
    ['ht', 'ze'],
  ] as [Lang, string][])
    assert.equal(eggPart({ q: 3, t: name }, 0.5, lang)?.part, '½', lang);
  for (const [line, factor] of [
    ['4 œufs', 0.5],
    ['3 œufs', 1],
    ['3 œufs', 2],
    ['3 jaunes d’œufs', 0.5],
    ['3 blancs d’œufs', 0.5],
    ['3 œufs durs', 0.5],
    ['3 œufs de caille', 0.5],
    ['3 œufs, séparés', 0.5],
    ['3 pommes', 0.5],
    ['2 à 3 œufs', 0.5],
  ] as [string, number][])
    assert.equal(egg(line, factor), null, `${line} × ${factor}`);
  assert.equal(egg('3 egg whites', 0.5, 'en'), null);
});

test('a factor is the same one but for a division’s last digits', () => {
  assert.ok(isTimes((1.1 * 3) / 1.1, 3));
  assert.ok(!isTimes(7 / 4, 2));
});

test('each tap applies to what is shown, within limits, and comes back to once exactly', () => {
  const taps = (...by: number[]): number | null => by.reduce<number | null>((n, x) => (n === null ? n : tapped(n, x)), 1);
  assert.equal(taps(2, 2), 4);
  assert.equal(taps(2, 3), 6);
  assert.equal(taps(3, 0.5), 1.5);
  assert.equal(taps(2, 2, 2, 3), 24);
  assert.equal(taps(2, 2, 2, 3, 2), null);
  assert.equal(taps(0.5, 0.5, 0.5), 1 / 8);
  assert.equal(taps(0.5, 0.5, 0.5, 0.5), null);
  assert.equal(tapped((1.1 / 3) * (1 / 1.1), 3), 1);
  // From servings typed past the limits, one may still come back.
  assert.equal(tapped(100, 0.5), 50);
  assert.equal(tapped(0.01, 2), 0.02);
  // What the taps reach is kept and accepted by the server.
  for (const n of [1 / 8, 1.5, 24]) assert.ok(isFactor(n));
  assert.ok(!isFactor(25));
});
