// A recipe in the reader's measures (shared/measures.ts, shared/foods.ts): what is shown, and what stays as written.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGS } from 'descaps-common';
import { FOODS, foodOf } from '../shared/foods.ts';
import { inCups, isMeasures, ovenNotes, showIngredient, type Measures } from '../shared/measures.ts';
import { UNITS, formatIngredient, parseIngredient, type Measure } from '../shared/units.ts';

/** A line as shown, its original measure in brackets: « ≈ 1 tasse de farine [125 g] ». */
const show = (line: string, to: Measures, lang: 'fr' | 'en' = 'fr', factor = 1): string => {
  const m = parseIngredient(line, lang);
  assert.ok(m, line);
  const { text, was } = showIngredient(m, factor, lang, to);
  return text + (was ? ` [${was}]` : '');
};
const table = (to: Measures, lang: 'fr' | 'en', rows: [string, string][]): void => {
  for (const [line, shown] of rows) assert.equal(show(line, to, lang), shown, line);
};
/** Shown exactly as in the recipe. */
const kept = (to: Measures, lang: 'fr' | 'en', lines: string[]): void => {
  for (const line of lines) assert.equal(show(line, to, lang), formatIngredient(parseIngredient(line, lang) as Measure, 1, lang), line);
};

test('volumes in cups and spoons: one simple measure, a cup with tablespoons only when none is close', () => {
  table('cups', 'fr', [
    // The owner's examples.
    ['200 ml de crème', '¾ tasse de crème [200 ml]'],
    ['20 cl de crème', '¾ tasse de crème [200 ml]'],
    ['330 ml de lait', '1 ⅓ tasse de lait [330 ml]'],
    ['50 ml de lait', '3 ½ c. à soupe de lait [50 ml]'],
    ['100 ml de lait', '⅓ tasse + 1 c. à soupe de lait [100 ml]'],
    ['150 ml de lait', '½ tasse + 2 c. à soupe de lait [150 ml]'],
    ['250 ml de lait', '1 tasse de lait [250 ml]'],
    ['1 l de lait', '4 tasses de lait [1 l]'],
    ['15 ml de vanille', '1 c. à soupe de vanille [15 ml]'],
    ['5 ml de vanille', '1 c. à thé de vanille [5 ml]'],
    ['200 à 250 ml de lait', '¾–1 tasse de lait [200–250 ml]'],
  ]);
  kept('cups', 'fr', [
    '1 tasse de lait',
    '2 c. à soupe d’huile',
    '1 c. à thé de sel',
    '10 l d’eau',
    '2 œufs',
    '1 boîte de tomates (796 ml)',
  ]);
});

test('any amount up to 16 cups has a measure within 8.5 % (or half a millilitre, for a few), without tablespoons and teaspoons together', () => {
  const ML: Record<string, number> = { cup: 250, tbsp: 15, tsp: 5 };
  for (let v = 5; v <= 4000; v += 0.5) {
    const out = inCups(v);
    assert.ok(out, `${v} ml`);
    const total = out.reduce((n, a) => n + (a.q as number) * ML[a.u as string], 0);
    assert.ok(Math.abs(total - v) <= Math.max(0.085 * v, 0.5) + 1e-6, `${v} ml → ${total}`);
    if (out.length > 1) assert.deepEqual([out.length, out[0].u, out[1].u], [2, 'cup', 'tbsp'], `${v} ml`);
  }
});

test('weights in cups, by the food', () => {
  table('cups', 'fr', [
    ['125 g de farine', '≈ 1 tasse de farine [125 g]'],
    ['200 g de sucre', '≈ 1 tasse de sucre [200 g]'],
    ['10 g de sucre', '≈ 2 ½ c. à thé de sucre [10 g]'],
    ['120 g de beurre + 20 g pour le moule', '≈ ½ tasse de beurre + 20 g pour le moule [120 g]'],
    ['100 g de beurre demi-sel, fondu', '≈ ⅓ tasse + 1 c. à soupe de beurre demi-sel, fondu [100 g]'],
    ['250 g de farine de blé T55', '≈ 2 tasses de farine de blé T55 [250 g]'],
    ['1 lb de beurre', '≈ 2 tasses de beurre [1 lb]'],
    ['3 g de sel', '≈ ½ c. à thé de sel [3 g]'],
    ['100 à 150 g de sucre', '≈ ½–¾ tasse de sucre [100–150 g]'],
  ]);
  table('cups', 'en', [
    ['8 oz cream cheese', '≈ 1 cup cream cheese [8 oz]'],
    ['240 g grated cheddar', '≈ 2 cups grated cheddar [240 g]'],
  ]);
});

test('metric: cups of a known food weighed, liquids and unknown foods in ml, spoons stay spoons', () => {
  table('metric', 'fr', [
    ['1 tasse de lait', '250 ml de lait [1 tasse]'],
    ['1 tasse de farine', '≈ 130 g de farine [1 tasse]'],
    ['250 ml de farine', '≈ 130 g de farine [250 ml]'],
    ['1 tasse de sucre', '≈ 210 g de sucre [1 tasse]'],
    ['⅓ tasse de miel', '≈ 120 g de miel [⅓ tasse]'],
    ['4 tasses de bouillon de poulet', '1 l de bouillon de poulet [4 tasses]'],
    ['2 tasses de basilic', '500 ml de basilic [2 tasses]'],
    ['1 lb de boeuf haché', '450 g de boeuf haché [1 lb]'],
    ['3 lb de pommes', '1,4 kg de pommes [3 lb]'],
    ['1 c. à thé de sel', '1 c. à café de sel'],
    ['2 c. à soupe de sucre', '2 c. à soupe de sucre'],
  ]);
  kept('metric', 'fr', [
    '200 g de farine',
    '20 cl de crème',
    '1,5 kg de farine',
    '15 ml de sucre',
    '3 œufs',
    '1 oz de rhum',
    '8 oz de miel',
  ]);
  table('metric', 'en', [
    ['1 tsp salt', '1 tsp salt'],
    ['12 oz chicken breast', '340 g chicken breast [12 oz]'],
    ['8 oz milk', '240 ml milk [8 oz]'],
  ]);
});

test('the most specific name wins, and a name with an unknown word is not guessed', () => {
  const grams: ['fr' | 'en', string, number | null][] = [
    ['fr', 'farine', 132],
    ['fr', 'farine tout usage', 132],
    ['fr', 'farine pour tout usage', 132],
    ['fr', "farine d'amande", 101],
    ['fr', 'poudre d’amandes', 101],
    ['fr', 'farine de blé entier', 127],
    ['fr', 'farine sans gluten', null],
    ['fr', 'farine de coco', null],
    ['fr', 'sucre', 211],
    ['fr', 'sucre glace', 127],
    ['fr', 'sucre à glacer', 127],
    ['fr', 'sucre en poudre', null],
    ['fr', 'sucre vanillé', null],
    ['fr', 'cassonade tassée', 233],
    ['fr', 'sucre roux', 233],
    ['fr', 'beurre mou ou fondu', 240],
    ['fr', 'beurre ou margarine', 240],
    ['fr', 'margarine', 240],
    ['fr', 'margarine fondue', 240],
    ['en', 'unsalted margarine', 240],
    ['fr', 'beurre d’arachide', 273],
    ['fr', 'beurre de cacao', null],
    ['fr', 'farine ou fécule de maïs', 132],
    ['fr', 'sucre ou cassonade', null],
    ['fr', 'sucre ou 100 g de miel', null],
    ['fr', 'crème de tartre', 155],
    ['fr', 'crème pâtissière', null],
    ['fr', 'crème 35 % M.G.', 252],
    ['fr', 'crème fraîche épaisse', 243],
    ['fr', 'noix de muscade', null],
    ['fr', 'noix, hachées', 124],
    ['fr', 'noix de coco râpée', 96],
    ['fr', 'raisins', null],
    ['fr', 'raisins secs', 153],
    ['fr', 'levure', null],
    ['fr', 'levure de boulanger fraîche', null],
    ['fr', 'levure chimique', 235],
    ['fr', 'pois chiches', null],
    ['fr', 'riz cuit', 167],
    ['fr', 'lait en poudre', null],
    ['fr', 'bouillon de poulet en cube', null],
    ['fr', 'pépites de chocolat noir à 70 %', 178],
    ['fr', 'chocolat noir', null],
    // By the piece or by weight.
    ['fr', 'bœuf haché', null],
    ['fr', 'filet de saumon', null],
    ['fr', 'carottes', null],
    ['fr', 'carottes, pelées et râpées', 116],
    ['fr', 'gruyère', null],
    ['fr', 'gruyère râpé', 114],
    ['fr', 'pommes de terre', null],
    ['en', 'flour', 132],
    ['en', 'almond flour', 101],
    ['en', 'icing sugar', 127],
    ['en', "confectioners' sugar", 127],
    ['en', 'packed brown sugar', 233],
    ['en', 'brown sugar, packed', 233],
    ['en', 'butter, softened', 240],
    ['en', 'butter lettuce', null],
    ['en', 'dry breadcrumbs', 114],
    ['en', 'fresh breadcrumbs', null],
    ['en', 'raisins', 153],
    ['en', 'kosher salt', null],
    ['en', 'cheddar cheese', null],
    ['en', 'ground beef', null],
    ['en', 'buttermilk', 259],
    ['en', 'milk powder', null],
  ];
  for (const [lang, name, g] of grams) assert.equal(foodOf(name, lang)?.g ?? null, g, name);
  assert.equal(foodOf('Mehl', 'de'), null, 'French and English only');
  kept('cups', 'fr', [
    '100 g de farine sans gluten',
    '500 g de boeuf haché',
    '1 lb de carottes',
    '200 g de gruyère',
    '100 g de sucre en poudre',
  ]);
});

test('every name in the table finds its own food, and weighs something plausible', () => {
  const choices = (s: string): string[] => {
    const m = s.match(/\{([^}]*)\}/);
    return m ? m[1].split(',').flatMap(x => choices(s.replace(m[0], x))) : [s];
  };
  for (const food of FOODS) {
    assert.ok((food.cnf ?? food.usda ?? 0) > 0 && food.g >= 20 && food.g <= 400, food.fr);
    for (const lang of ['fr', 'en'] as const)
      for (const name of food[lang].split('|').flatMap(choices)) assert.equal(foodOf(name.trim(), lang), food, `${lang}: ${name.trim()}`);
  }
});

test('the servings apply first; as in the recipe, nothing changes in any language', () => {
  assert.equal(show('100 g de farine', 'cups', 'fr', 2.5), '≈ 2 tasses de farine [250 g]');
  assert.equal(show('½ tasse de lait', 'metric', 'fr', 3), '375 ml de lait [1 ½ tasse]');
  for (const lang of LANGS)
    for (const u of [undefined, ...Object.keys(UNITS)])
      for (const factor of [1, 0.25, 3]) {
        const m: Measure = { q: 2, q2: 3, t: 'x', ...(u ? { u } : {}) };
        assert.deepEqual(showIngredient(m, factor, lang, 'recipe'), { text: formatIngredient(m, factor, lang) });
      }
  // Another language: volumes still convert, the name where the language puts it.
  assert.deepEqual(showIngredient({ q: 200, u: 'ml', t: '牛乳' }, 1, 'ja', 'cups'), { text: '牛乳 ¾カップ', was: '200ml' });
  assert.equal(isMeasures('cups'), true);
  assert.equal(isMeasures('toString'), false);
});

test('the oven: the other scale is added, as a dial has it, unless the step gives it', () => {
  const step = (text: string, to: Measures): string => {
    let out = '',
      from = 0;
    for (const n of ovenNotes(text, to)) {
      out += `${text.slice(from, n.at)} ${n.text}`;
      from = n.at;
    }
    return out + text.slice(from);
  };
  const rows: [string, string, string][] = [
    // The step, with °F for cups, with °C for metric.
    ['Préchauffer le four à 180 °C.', 'Préchauffer le four à 180 °C (350 °F).', ''],
    ['Bake at 350 °F for 30 minutes.', '', 'Bake at 350 °F (180 °C) for 30 minutes.'],
    ['Bake at 425F.', '', 'Bake at 425F (220 °C).'],
    ['Four à 180° pendant 1 h', 'Four à 180° (350 °F) pendant 1 h', ''],
    ['Four à 180-200 °C', 'Four à 180-200 °C (350–400 °F)', ''],
    ['Four à 210 °C puis 160 °C', 'Four à 210 °C (410 °F) puis 160 °C (325 °F)', ''],
    ['Cuire au four, th 6.', 'Cuire au four, th 6 (350 °F).', 'Cuire au four, th 6 (180 °C).'],
    ['Four à 180 °C (th 6)', 'Four à 180 °C (350 °F) (th 6)', ''],
    ['オーブンを180度に予熱する', 'オーブンを180度 (350 °F)に予熱する', ''],
    // Given in both already, whichever comes first.
    ['Préchauffer le four à 180 °C (350 °F).', '', ''],
    ['Preheat the oven to 350°F / 180°C.', '', ''],
    ['Four à 400 °F (200°)', '', ''],
    ['Four à 350 °F (180 °C, th 6)', '', ''],
    // Not the oven's.
    ['Tourner le moule de 180°.', '', ''],
    ['Le cœur doit être à 63 °C.', '', ''],
    ['Ajouter 200 c. à soupe', '', ''],
    ['Four à 250°', '', ''],
    // Sugar is read to the degree.
    ['Cuire le sirop à 118 °C', 'Cuire le sirop à 118 °C (244 °F)', ''],
  ];
  for (const [text, cups, metric] of rows) {
    assert.equal(step(text, 'cups'), cups || text);
    assert.equal(step(text, 'metric'), metric || text);
    assert.equal(step(text, 'recipe'), text);
  }
});
