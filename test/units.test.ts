// Measured ingredient lines (shared/units.ts): reading them from text, and writing them back in the recipe's language,
// the unit agreeing with the quantity once scaled. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanMeasure,
  formatIngredient,
  guessLang,
  parseIngredient,
  sameAmount,
  unitName,
  withUnit,
  type Measure,
} from '../shared/units.ts';
import { cleanIngredients } from '../shared/recipe.ts';

test('a line is read into its quantity, unit and ingredient, whatever the spelling', () => {
  assert.deepEqual(parseIngredient('2 tasses de jus de canneberges', 'fr'), { q: 2, u: 'cup', t: 'jus de canneberges' });
  assert.deepEqual(parseIngredient("1/2 cuil. à thé d'extrait de vanille", 'fr'), { q: 0.5, u: 'tsp', t: 'extrait de vanille' });
  assert.deepEqual(parseIngredient('2 cuillères à table huile', 'fr'), { q: 2, u: 'tbsp', t: 'huile' });
  assert.deepEqual(parseIngredient('2½ cups of flour', 'en'), { q: 2.5, u: 'cup', t: 'flour' });
  assert.deepEqual(parseIngredient('3/4 de tasse de margarine', 'fr'), { q: 0.75, u: 'cup', t: 'margarine' });
  assert.deepEqual(parseIngredient('¾ de tasse (175 ml ) de lait', 'fr'), { q: 0.75, u: 'cup', t: 'lait' });
  assert.deepEqual(parseIngredient('1/2 of a cup sugar', 'en'), { q: 0.5, u: 'cup', t: 'sugar' });
  assert.deepEqual(parseIngredient('2 de lait', 'fr'), { q: 2, t: 'de lait' });
  assert.deepEqual(parseIngredient('• 1 ¼ tasse de beurre', 'fr'), { q: 1.25, u: 'cup', t: 'beurre' });
  assert.deepEqual(parseIngredient('- 2 œufs', 'fr'), { q: 2, t: 'œuf', p: 'œufs' });
  assert.deepEqual(parseIngredient('1,5 kg de bœuf', 'fr'), { q: 1.5, u: 'kg', t: 'bœuf' });
  assert.deepEqual(parseIngredient('2 à 3 gousses d’ail', 'fr'), { q: 2, q2: 3, u: 'clove', t: 'ail' });
  assert.equal(parseIngredient('Sel et poivre', 'fr'), null);
  assert.equal(parseIngredient('2 tasses', 'fr'), null, 'a unit without an ingredient stays text');
});

test('a size stays with its container; the same amount in another unit is dropped', () => {
  assert.deepEqual(parseIngredient('1 boîte (796 ml) de tomates', 'fr'), { q: 1, u: 'can', t: 'tomates (796 ml)' });
  assert.deepEqual(parseIngredient('2 tasses (500 ml) de farine', 'fr'), { q: 2, u: 'cup', t: 'farine' });
  assert.deepEqual(parseIngredient('1/4 tasse / 50 g de beurre fondu', 'fr'), { q: 0.25, u: 'cup', t: 'beurre fondu' });
});

test('without a unit, the ingredient itself has a singular and a plural (French and English)', () => {
  assert.deepEqual(parseIngredient('3 grosses pommes de terre', 'fr'), { q: 3, t: 'grosse pomme de terre', p: 'grosses pommes de terre' });
  assert.deepEqual(parseIngredient('2 œufs battus', 'fr'), { q: 2, t: 'œuf battu', p: 'œufs battus' });
  assert.deepEqual(parseIngredient('4 gros oeufs', 'fr'), { q: 4, t: 'gros oeuf', p: 'gros oeufs' });
  assert.deepEqual(parseIngredient('3 large eggs, beaten', 'en'), { q: 3, t: 'large egg, beaten', p: 'large eggs, beaten' });
  assert.deepEqual(parseIngredient('1 citron', 'fr'), { q: 1, t: 'citron' });
  assert.deepEqual(parseIngredient('2 Eier', 'de'), { q: 2, t: 'Eier' }, 'other languages: as written');
});

test('written back: the unit agrees with the scaled quantity, « de » is elided, fractions or decimals as the unit reads', () => {
  const jus = { q: 2, u: 'cup', t: 'jus de canneberges' };
  assert.equal(formatIngredient(jus, 1, 'fr'), '2 tasses de jus de canneberges');
  assert.equal(formatIngredient(jus, 0.5, 'fr'), '1 tasse de jus de canneberges');
  assert.equal(formatIngredient(jus, 0.25, 'fr'), '½ tasse de jus de canneberges');
  assert.equal(formatIngredient({ q: 1, u: 'cup', t: 'eau' }, 1.5, 'fr'), '1 ½ tasse d’eau', 'French: 1,5 is singular');
  assert.equal(formatIngredient({ q: 1, u: 'cup', t: 'water' }, 1.5, 'en'), '1 ½ cups water');
  assert.equal(formatIngredient({ q: 1, u: 'cup', t: 'water' }, 0.5, 'en'), '½ cup water');
  assert.equal(formatIngredient({ q: 1, u: 'tbsp', t: 'huile' }, 1, 'fr'), '1 c. à soupe d’huile');
  assert.equal(formatIngredient({ q: 1, u: 'cup', t: 'haricots' }, 1, 'fr'), '1 tasse de haricots', 'aspirated h');
  assert.equal(formatIngredient({ q: 250, u: 'g', t: 'beurre' }, 1.5, 'fr'), '375 g de beurre');
  assert.equal(formatIngredient({ q: 1, u: 'kg', t: 'bœuf' }, 1.5, 'fr'), '1,5 kg de bœuf');
  assert.equal(formatIngredient({ q: 2, q2: 3, u: 'clove', t: 'ail' }, 2, 'fr'), '4–6 gousses d’ail');
  assert.equal(formatIngredient({ q: 2, t: 'œuf', p: 'œufs' }, 0.5, 'fr'), '1 œuf');
  assert.equal(formatIngredient({ q: 2, t: 'œuf', p: 'œufs' }, 1, 'fr'), '2 œufs');
  assert.equal(formatIngredient({ t: 'sel', u: 'pinch' }, 2, 'fr'), 'pincée de sel');
  // Too little for the unit: the next spoon down; never nothing.
  assert.equal(formatIngredient({ q: 2, u: 'cup', t: 'jus' }, 1 / 20, 'fr'), '1 ⅝ c. à soupe de jus');
  assert.equal(formatIngredient({ q: 0.5, u: 'tbsp', t: 'sel' }, 1, 'fr'), '1 ½ c. à thé de sel');
  assert.equal(formatIngredient({ q: 0.25, u: 'tsp', t: 'sel' }, 0.1, 'fr'), '⅛ c. à thé de sel');
});

test('each language its own order and agreement', () => {
  assert.equal(formatIngredient({ q: 2, u: 'cup', t: 'harina' }, 1, 'es'), '2 tazas de harina');
  assert.equal(formatIngredient({ q: 2, u: 'cup', t: 'Mehl' }, 1, 'de'), '2 Tassen Mehl');
  assert.equal(formatIngredient({ q: 2, u: 'cup', t: '小麦粉' }, 1, 'ja'), '小麦粉 2カップ');
  assert.equal(formatIngredient({ q: 1, u: 'tsp', t: '塩' }, 1, 'ja'), '塩 小さじ1');
  assert.equal(formatIngredient({ q: 2, u: 'cup', t: 'мука' }, 1, 'ru'), 'мука — 2 стакана');
  assert.equal(formatIngredient({ q: 5, u: 'cup', t: 'мука' }, 1, 'ru'), 'мука — 5 стаканов');
  assert.equal(unitName('tsp', 'ja'), '小さじ');
});

test('stored lines are checked; text lines read on saving; the language is guessed only when clear', () => {
  assert.deepEqual(cleanMeasure({ q: -1, u: 'nope', t: '  sel  ', p: 'sel' }, 50), { t: 'sel' });
  assert.equal(cleanMeasure({ q: 2 }, 50), null);
  assert.deepEqual(
    cleanIngredients(['2 tasses de farine', '', 'Glaçage:', '1 tasse de sucre', 'ou', { q: 1, u: 'cup', t: 'miel' }, 'Sel'], 'fr', 50, 200),
    [{ q: 2, u: 'cup', t: 'farine' }, 'Glaçage:', { q: 1, u: 'cup', t: 'sucre' }, 'ou', { q: 1, u: 'cup', t: 'miel' }, 'Sel'],
  );
  assert.equal(guessLang(['2 cups of flour', 'Mix the butter and sugar until fluffy.']), 'en');
  assert.equal(guessLang(['2 tasses de farine', 'Mélanger le beurre et le sucre.']), 'fr');
  assert.equal(guessLang(['Punch']), null);
});

test('a lone short line after a blank line, before measured lines, is a heading', () => {
  assert.deepEqual(
    cleanIngredients(['1 tasse de sucre', '', 'Glace au citron', '½ tasse de sucre en poudre', '', 'Sel, au goût'], 'fr', 50, 200),
    [{ q: 1, u: 'cup', t: 'sucre' }, 'Glace au citron :', { q: 0.5, u: 'cup', t: 'sucre en poudre' }, '', 'Sel, au goût'],
  );
  // Not when no measured line follows, nor at the very start.
  assert.deepEqual(cleanIngredients(['Beurre', '1 tasse de sucre', '', 'Sel', 'Poivre'], 'fr', 50, 200), [
    'Beurre',
    { q: 1, u: 'cup', t: 'sucre' },
    '',
    'Sel',
    'Poivre',
  ]);
});

test('older spellings: « t. », « demiard », « on. », « cuil. a soupe », « cil. à thé »', () => {
  assert.deepEqual(parseIngredient('4 t. de cassonade', 'fr'), { q: 4, u: 'cup', t: 'cassonade' });
  assert.deepEqual(parseIngredient('1 t de sucre', 'fr'), { q: 1, u: 'cup', t: 'sucre' });
  assert.deepEqual(parseIngredient('1 1/4 t - Eau', 'fr'), { q: 1.25, u: 'cup', t: 'Eau' });
  assert.deepEqual(parseIngredient('1 demiard de crème à fouetter', 'fr'), { q: 1, u: 'cup', t: 'crème à fouetter' });
  assert.deepEqual(parseIngredient('10 on. de lait', 'fr'), { q: 10, u: 'oz', t: 'lait' });
  assert.deepEqual(parseIngredient('2 cuil. a soupe de sucre glace', 'fr'), { q: 2, u: 'tbsp', t: 'sucre glace' });
  assert.deepEqual(parseIngredient('1 cil. à thé de bicarbonate de soude', 'fr'), { q: 1, u: 'tsp', t: 'bicarbonate de soude' });
  // A word starting with t is not « t »; a bare « cuil. » (which spoon?) stays in the name.
  assert.deepEqual(parseIngredient('2 tomates', 'fr')?.u, undefined);
  assert.deepEqual(parseIngredient("1 cuil. d'essence de ratafia", 'fr')?.u, undefined);
});

test('a measured line saved before its unit was known gets it', () => {
  assert.deepEqual(withUnit({ q: 4, t: 't. de cassonade' }, 'fr'), { q: 4, u: 'cup', t: 'cassonade' });
  assert.deepEqual(withUnit({ q: 1, t: 'demiard de crème à fouetter', p: 'demiards de crème à fouetter' }, 'fr'), {
    q: 1,
    u: 'cup',
    t: 'crème à fouetter',
  });
  const egg = { q: 2, t: 'oeuf', p: 'oeufs' };
  assert.equal(withUnit(egg, 'fr'), egg);
  assert.deepEqual(cleanIngredients([{ q: 0.5, t: 't de sucre' }], 'fr', 50, 200), [{ q: 0.5, u: 'cup', t: 'sucre' }]);
});

test('« c. » is a cup in English recipes only (as some sites write it in their recipe data)', () => {
  assert.deepEqual(parseIngredient('1/2 c. whole berry cranberry sauce', 'en'), { q: 0.5, u: 'cup', t: 'whole berry cranberry sauce' });
  assert.deepEqual(parseIngredient('1/4 C. finely chopped pecans', 'en'), { q: 0.25, u: 'cup', t: 'finely chopped pecans' });
  // Longer forms still win: « c. à soupe » stays a tablespoon, in any language.
  assert.equal(parseIngredient('1 c. à soupe de sucre', 'en')?.u, 'tbsp');
  assert.equal(parseIngredient('1 c. à soupe de sucre', 'fr')?.u, 'tbsp');
  // In French, « c. » alone is not a cup: it stays in the name.
  assert.equal(parseIngredient('1 c. sucre', 'fr')?.u, undefined);
  assert.equal(formatIngredient(parseIngredient('1/2 c. sugar', 'en')!, 1, 'en'), '½ cup sugar');
});

test('one amount in two measures: the first is kept, with a clean name', () => {
  assert.deepEqual(parseIngredient('125 mL ou 1/2 tasse farine', 'fr'), { q: 125, u: 'ml', t: 'farine' });
  assert.deepEqual(parseIngredient('300 mL or 1 can condensed milk', 'en'), { q: 300, u: 'ml', t: 'condensed milk' });
  assert.deepEqual(parseIngredient('125 ml ou 1/2 tasse (115 g) de beurre', 'fr'), { q: 125, u: 'ml', t: 'beurre' });
  assert.deepEqual(
    parseIngredient('1 mL ou 1/4 c. à thé à thé poudre à pâte', 'fr'),
    { q: 1, u: 'ml', t: 'poudre à pâte' },
    'rounded, and doubled words',
  );
  assert.deepEqual(parseIngredient('2 c. à soupe à soupe de miel', 'fr'), { q: 2, u: 'tbsp', t: 'miel' });
  const also: Measure[] = [];
  parseIngredient('1 tasse (250 ml) de lait', 'fr', also);
  assert.deepEqual(also, [{ q: 250, u: 'ml', t: '' }]);
  // Choices, not the same amount: the line says both.
  assert.equal(parseIngredient('1 tasse ou 1 c. à soupe de sucre', 'fr')?.t, 'ou 1 c. à soupe de sucre');
  assert.equal(parseIngredient('1 gousse ou 1 c. à thé d’ail', 'fr')?.t, 'ou 1 c. à thé d’ail');
  assert.equal(parseIngredient('1 tasse de lait ou 2 tasses d’eau', 'fr')?.t, 'lait ou 2 tasses d’eau');
});
test('the same amount in two units', () => {
  const same = (a: string, b: string) => sameAmount(parseIngredient(a + ' x', 'en')!, parseIngredient(b + ' x', 'en')!);
  for (const [a, b] of [
    ['1 cup', '240 ml'],
    ['1/3 cup', '75 ml'],
    ['1 lb', '454 g'],
    ['2 tbsp', '1 oz'],
    ['2-3 cups', '3 cups'],
    ['1/2 tsp', '2 ml'],
  ])
    assert.equal(same(a, b), true, `${a} = ${b}`);
  for (const [a, b] of [
    ['1 cup', '1 tbsp'],
    ['1 cup', '3/4 cup'],
    ['1 lb', '300 g'],
    ['2 eggs', '3 eggs'],
  ])
    assert.equal(same(a, b), false, `${a} ≠ ${b}`);
  for (const [a, b] of [
    ['14 oz', '300 ml'],
    ['1 cup', '120 g'],
    ['1 can', '300 ml'],
    ['2 eggs', '1 cup'],
  ])
    assert.equal(same(a, b), null, `${a} ? ${b}`);
});

test('measures of elsewhere are read as the unit they are an exact number of', () => {
  const read = (line: string, lang: 'fr' | 'en' | 'de' | 'es' = 'fr'): string => {
    const m = parseIngredient(line, lang);
    return m ? `${m.q}${m.q2 ? `-${m.q2}` : ''} ${m.u ?? '-'} ${m.t}` : 'text';
  };
  for (const [line, want] of [
    ['20 cl Crème liquide', '200 ml Crème liquide'],
    ['20cl de crème', '200 ml crème'],
    ['10 à 15 cl de lait', '100-150 ml lait'],
    ['2 dL de lait', '200 ml lait'],
    ['1,5 dl de lait', '150 ml lait'],
    ['5 centilitres de rhum', '50 ml rhum'],
    ['1 demi-litre de lait', '500 ml lait'],
    ['500 mg de safran', '0.5 g safran'],
    ['250 g de farine', '250 g farine'],
    ['25 cl (250 ml) de lait', '250 ml lait'],
    ['1 cc de sel', '1 tsp sel'],
    ['250 cc de lait', '250 ml lait'],
    ['2 CS de sucre', '2 tbsp sucre'],
    ['1 cuil. à s. de sucre', '1 tbsp sucre'],
    ['1 cuiller à soupe de miel', '1 tbsp miel'],
    ['1 dose de levure', '1 - dose de levure'],
    ['1 quart de citron', '1 - quart de citron'],
    ['1 t. de sucre', '1 cup sucre'],
  ])
    assert.equal(read(line), want, line);
  for (const [line, want] of [
    ['1 t salt', '1 tsp salt'],
    ['1 t. salt', '1 tsp salt'],
    ['1 T sugar', '1 tbsp sugar'],
    ['2 T. sugar', '2 tbsp sugar'],
    ['1 pint cherry tomatoes', '2 cup cherry tomatoes'],
    ['2 qt. water', '8 cup water'],
    ['8 fl. oz. milk', '240 ml milk'],
    ['8 fluid ounces milk', '240 ml milk'],
    ['8 oz. cheese', '8 oz cheese'],
    ['2 tomatoes', '2 - tomato'],
  ])
    assert.equal(read(line, 'en'), want, line);
  assert.equal(read('1 Dose Tomaten', 'de'), '1 can Tomaten');
  assert.equal(read('33 cl de leche', 'es'), '330 ml leche');
});

test('a line saved before its unit was known gets the amount of the unit kept', () => {
  assert.deepEqual(withUnit({ q: 20, t: 'cl Crème liquide' }, 'fr'), { q: 200, u: 'ml', t: 'Crème liquide' });
  assert.deepEqual(withUnit({ q: 2, q2: 3, t: 'dl de lait' }, 'fr'), { q: 200, q2: 300, u: 'ml', t: 'lait' });
});
