// Recognizing a recipe one already has without its source (server/similar.ts), measured on made-up recipes: the same one
// written otherwise, and near misses, which must never be proposed. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Lang } from 'descaps-common';
import { closeTitle, likeness, sameTitle } from '../server/similar.ts';
import { cleanIngredients } from '../shared/recipe.ts';
import type { Ingredient } from '../shared/units.ts';

interface Text {
  title: string;
  lines: string[];
  lang?: Lang;
}
/** Mine as it is stored, the site's as it is read. */
const alike = (mine: Text, site: Text): boolean => {
  const lang = mine.lang ?? 'fr';
  return (
    closeTitle(site.title, mine.title) &&
    likeness({ ingredients: site.lines, lang: site.lang ?? 'fr' }, { ingredients: cleanIngredients(mine.lines, lang, 150, 400), lang }) > 0
  );
};

const squares: Text = {
  title: 'Carrés croquants au caramel',
  lines: [
    '1/2 tasse de beurre',
    '1/2 tasse de cassonade',
    '1 tasse de farine',
    'Garniture :',
    '14 oz de lait condensé',
    '1/4 tasse de sirop de maïs',
    '2 c. à soupe de beurre',
    '1 c. à thé de vanille',
    '3 tasses de céréales de riz',
    '1 tasse de pépites de chocolat',
    'sel au goût',
  ],
};
const bananaBread: Text = {
  title: 'Pain aux bananes',
  lines: [
    '3 bananes mûres',
    '2 tasses de farine',
    '1 tasse de sucre',
    '1/2 tasse de beurre',
    '2 œufs',
    '1 c. à thé de bicarbonate de soude',
    '1/2 c. à thé de sel',
    '1 c. à thé de vanille',
  ],
};
const whiteBread: Text = {
  title: 'Pain blanc',
  lines: [
    '6 tasses de farine',
    '2 tasses d’eau tiède',
    '2 c. à soupe de sucre',
    '1 c. à soupe de levure',
    '2 c. à thé de sel',
    '2 c. à soupe d’huile',
  ],
};
const crepes: Text = {
  title: 'Crêpes',
  lines: ['1 tasse de farine', '1 1/4 tasse de lait', '2 œufs', '1 pincée de sel', '1 c. à soupe de beurre fondu'],
};

const SAME: [string, Text, Text][] = [
  [
    'in metric and in cups',
    squares,
    {
      title: 'Carrés au caramel croquants',
      lines: [
        '125 mL ou 1/2 tasse beurre ramolli',
        '125 mL ou 1/2 tasse cassonade tassée',
        '250 mL ou 1 tasse farine tout usage',
        '300 mL ou 1 boîte lait condensé',
        '60 mL ou 1/4 tasse sirop de maïs',
        '30 mL ou 2 c. à soupe beurre',
        '5 mL ou 1 c. à thé vanille',
        '750 mL ou 3 tasses céréales de riz',
        '250 mL ou 1 tasse pépites de chocolat',
        '1 pincée sel',
      ],
    },
  ],
  [
    'metric only',
    squares,
    {
      title: 'Carrés croquants au caramel',
      lines: [
        '125 ml de beurre',
        '125 ml de cassonade',
        '250 ml de farine',
        '300 ml de lait condensé',
        '60 ml de sirop de maïs',
        '30 ml de beurre',
        '5 ml de vanille',
        '750 ml de céréales de riz',
        '250 ml de pépites de chocolat',
        '1 pincée de sel',
      ],
    },
  ],
  [
    'one quantity changed, one ingredient left out',
    bananaBread,
    {
      title: 'Le pain aux bananes moelleux',
      lines: [
        '3 bananes',
        '2 tasses de farine',
        '3/4 tasse de sucre',
        '1/2 tasse de beurre',
        '2 oeufs',
        '1 c. à thé de bicarbonate de soude',
        '1/2 c. à thé de sel',
      ],
    },
  ],
  [
    'short, in another order',
    crepes,
    { title: 'Recette de crêpes', lines: ['2 oeufs', '300 ml de lait', '250 ml de farine', '15 ml de beurre', 'Sel'] },
  ],
  // What real sites do: a spoon's name doubled, « (e) », a typo in a line without a quantity, a brand on one side.
  [
    'a site with typos, and a brand',
    {
      title: 'Barres tendres à l’érable',
      lines: [
        '1/3 tasse de beurre ou de margarine fondue',
        '1 tasse de noix hachées',
        '1/4 c. à thé de poudre à pâte',
        '1 pincée de sel',
        '14 oz de lait Vache Bleue',
        '2 tasses de flocons d’avoine',
        '1/2 tasse de sirop d’érable',
      ],
    },
    {
      title: 'Barres tendres érable',
      lines: [
        '75 mL ou 1/3 tasse beurre ou margarine fondu(e)',
        '250 mL ou 1 tasse noix haché',
        '1 mL ou 1/4 c. à thé à thé poudre à pâte',
        'pincé sell sel',
        '300 mL ou 1 boîte lait concentré sucré',
        '500 mL ou 2 tasses flocons d’avoine',
        '125 mL ou 1/2 tasse sirop d’érable',
      ],
    },
  ],
  [
    'in English',
    {
      title: 'Oat cookies',
      lang: 'en',
      lines: ['1 cup butter, softened', '2 eggs', '2 cups rolled oats', '1 1/2 cups flour', '1 tsp baking soda'],
    },
    {
      title: 'Oat Cookie',
      lang: 'en',
      lines: [
        '1 cup (240 ml) butter',
        '2 large eggs',
        '2 cups oats',
        '1 1/2 cups all-purpose flour',
        '1 teaspoon baking soda',
        'Salt to taste',
      ],
    },
  ],
];
const OTHER: [string, Text, Text][] = [
  [
    'another banana bread, the same ingredients',
    bananaBread,
    {
      title: 'Pain aux bananes',
      lines: [
        '4 bananes mûres',
        '1 1/2 tasse de farine',
        '3/4 tasse de sucre',
        '1/3 tasse de beurre',
        '1 œuf',
        '1 c. à thé de bicarbonate de soude',
        '1/2 c. à thé de sel',
        '1 c. à thé de vanille',
      ],
    },
  ],
  [
    'another banana bread, other ingredients',
    bananaBread,
    {
      title: 'Pain aux bananes',
      lines: [
        '3 bananes',
        '2 tasses de farine',
        '1/2 tasse de miel',
        '1/2 tasse d’huile',
        '2 œufs',
        '1 c. à soupe de poudre à pâte',
        '1/2 tasse de yogourt',
        '1/2 tasse de noix',
      ],
    },
  ],
  [
    'another white bread',
    whiteBread,
    {
      title: 'Pain blanc',
      lines: [
        '3 tasses de farine',
        '1 tasse d’eau',
        '1 c. à soupe de sucre',
        '2 c. à thé de levure',
        '1 c. à thé de sel',
        '2 c. à soupe de beurre',
      ],
    },
  ],
  [
    'a bread in grams: nothing says the quantities agree',
    whiteBread,
    { title: 'Pain blanc', lines: ['500 g de farine', '320 g d’eau', '10 g de sucre', '8 g de levure', '10 g de sel', '20 g d’huile'] },
  ],
  [
    'other pancakes',
    crepes,
    {
      title: 'Crêpes américaines',
      lines: [
        '1 1/2 tasse de farine',
        '1 1/4 tasse de lait',
        '1 œuf',
        '1 c. à soupe de sucre',
        '1 c. à soupe de poudre à pâte',
        '3 c. à soupe de beurre fondu',
        '1/2 c. à thé de sel',
      ],
    },
  ],
  ['the same ingredients, another dish', bananaBread, { ...bananaBread, title: 'Muffins du dimanche' }],
  [
    'only two ingredients: too few to tell',
    { title: 'Limonade', lines: ['1 tasse de sucre', '4 citrons'] },
    { title: 'Limonade', lines: ['1 tasse de sucre', '4 citrons'] },
  ],
  [
    'the same names, no quantities on the site',
    whiteBread,
    { title: 'Pain blanc', lines: ['farine', 'eau tiède', 'sucre blanc', 'levure sèche', 'sel fin', 'huile'] },
  ],
  ['the site gives no ingredients', crepes, { title: 'Crêpes', lines: [] }],
];

test('the same recipe written otherwise is recognized', () => {
  for (const [what, mine, site] of SAME) assert.equal(alike(mine, site), true, what);
});
test('near misses are not: a title or ingredients in common are not enough', () => {
  for (const [what, mine, site] of OTHER) assert.equal(alike(mine, site), false, what);
  const mine = [squares, bananaBread, whiteBread, crepes];
  for (const a of mine) for (const b of mine) assert.equal(alike(a, b), a === b, `${a.title} / ${b.title}`);
});
test('the likest wins: the same quantities over about the same', () => {
  const of = (lines: Ingredient[]) => ({ ingredients: lines, lang: 'fr' as const });
  const exact = likeness(of(bananaBread.lines), of(bananaBread.lines));
  assert.equal(exact, 1);
  assert.ok(likeness(of([...bananaBread.lines.slice(1), '4 bananes']), of(bananaBread.lines)) < exact);
});
test('a line saved before second measures were read counts by both', () => {
  const old: Ingredient[] = [
    { q: 300, u: 'ml', t: 'ou 1 boîte lait condensé' },
    { q: 125, u: 'ml', t: 'ou 1/2 tasse farine' },
    { q: 2, t: 'œuf', p: 'œufs' },
  ];
  assert.ok(
    likeness({ ingredients: old, lang: 'fr' }, { ingredients: ['1 boîte de lait condensé', '1/2 tasse de farine', '2 œufs'], lang: 'fr' }) >
      0,
  );
});
test('titles', () => {
  assert.ok(sameTitle('Crème brûlée à l’érable', 'CREMES BRULEES ERABLE'));
  assert.ok(sameTitle('Pain aux bananes', 'Bananes : le pain'));
  assert.ok(!sameTitle('Pain aux bananes', 'Pain aux bananes et noix'));
  assert.ok(!sameTitle('', ''));
  assert.ok(closeTitle('Pain aux bananes', 'Pain aux bananes et noix'));
  assert.ok(!closeTitle('Tarte au sucre', 'Soupe au chou'));
});
