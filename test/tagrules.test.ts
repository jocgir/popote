// Categories worked out from a recipe's title and ingredients (shared/tagrules.ts). Made-up recipes. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruledTags } from '../shared/tagrules.ts';
import type { Ingredient } from '../shared/units.ts';
import type { Lang } from 'descaps-common';

const known = [
  'desserts',
  'gâteaux',
  'tartes',
  'biscuits et galettes',
  'barres et carrés',
  'muffins et pains',
  'pains',
  'soupes',
  'sauces et tartinades',
  'déjeuners',
  'plats principaux',
  'entrées',
  'poulet',
  'boeuf',
  'porc',
  'pâtes',
  'chocolat',
  'érable',
  'fromage',
  'oeufs',
  'noël',
  'végétariens',
].map(tag => ({ tag, labels: [] as string[] }));
const rules = (title: string, ingredients: Ingredient[], lang: Lang | null = 'fr') => ruledTags({ title, ingredients, lang }, known);
const applied = (...a: Parameters<typeof rules>) => rules(...a).apply.sort();
const offered = (...a: Parameters<typeof rules>) => rules(...a).suggest.sort();

test('meat counts by its weight; broth, seasoning and traces do not', () => {
  assert.deepEqual(applied('Casserole du mardi', [{ q: 500, u: 'g', t: 'poulet en cubes' }]), ['poulet']);
  assert.deepEqual(
    applied('Weeknight Skillet', ['1 1/2 lb ground beef', '1 onion'], 'en'),
    ['boeuf'],
    'text lines, as an import gives them',
  );
  assert.deepEqual(applied('Brochettes de poulet', [{ q: 2, t: 'poitrine de poulet', p: 'poitrines de poulet' }]), [
    'plats principaux',
    'poulet',
  ]);
  const none: Ingredient[] = [
    { q: 1, u: 'l', t: 'bouillon de poulet' },
    { q: 2, u: 'cup', t: 'beef broth' },
    { q: 1, u: 'can', t: 'cream of chicken soup' },
    { q: 2, u: 'tbsp', t: 'épices à steak' },
  ];
  assert.deepEqual(rules('Riz du jeudi', none), { apply: [], suggest: [] });
  assert.deepEqual(applied('Salade', [{ q: 1, u: 'tbsp', t: 'poulet haché' }]), []);
});

test('bacon and ham are only offered as pork', () => {
  assert.deepEqual(applied('Rôti du dimanche', [{ q: 1, u: 'kg', t: 'longe de porc' }]), ['porc']);
  const quiche: Ingredient[] = [
    { q: 8, u: 'oz', t: 'jambon cuit' },
    { q: 3, t: 'œuf', p: 'œufs' },
  ];
  assert.deepEqual(applied('Quiche au jambon', quiche), ['oeufs', 'plats principaux']);
  assert.deepEqual(offered('Quiche au jambon', quiche), ['porc']);
});

test('pasta is neither dough, pâté nor its sauce', () => {
  assert.deepEqual(applied('Souper vite fait', [{ q: 350, u: 'g', t: 'spaghettis' }]), ['plats principaux', 'pâtes']);
  assert.deepEqual(
    applied('Souper', [
      { q: 2, t: 'pâte à tarte', p: 'pâtes à tarte' },
      { q: 300, u: 'g', t: 'pâté de foie' },
      { q: 2, u: 'cup', t: 'sauce à spaghetti' },
    ]),
    [],
  );
});

test('cheese is applied when it makes the dish, else offered; a size in parentheses is read', () => {
  assert.deepEqual(applied('Party Wheel', ['1 (8-oz.) wheel brie', '1/2 cup jam'], 'en'), ['fromage']);
  assert.deepEqual(applied('Creamy Bake', ['2 (8-oz.) blocks cream cheese, softened'], 'en'), ['fromage']);
  assert.deepEqual(rules('Gratin', [{ q: 2, u: 'cup', t: 'cheddar râpé' }], null), { apply: [], suggest: ['fromage'] });
  assert.deepEqual(rules('Gratin', [{ q: 1, u: 'tbsp', t: 'parmesan' }], null), { apply: [], suggest: [] });
});

test('maple and chocolate: the title, or much of it', () => {
  const syrup = (q: number): Ingredient[] => [
    { q, u: 'cup', t: 'sirop d’érable' },
    { q: 1, u: 'kg', t: 'carottes' },
    { q: 1, t: 'oignon' },
  ];
  assert.deepEqual(applied('Carottes à l’érable', syrup(0.25)), ['érable']);
  assert.ok(offered('Carottes glacées', syrup(0.5)).includes('érable'));
  assert.ok(!offered('Carottes glacées', [{ q: 1, u: 'tsp', t: 'sirop d’érable' }]).includes('érable'));
  assert.deepEqual(applied('Petites douceurs', [{ q: 225, u: 'g', t: 'chocolat noir' }]), ['chocolat', 'desserts']);
  assert.ok(!applied('Gâteau sans chocolat', [{ q: 1, u: 'cup', t: 'sucre' }]).includes('chocolat'));
});

test('eggs in a cake do not make it an egg dish', () => {
  const cake: Ingredient[] = [
    { q: 5, t: 'œuf', p: 'œufs' },
    { q: 1, u: 'cup', t: 'sucre' },
    { q: 2, u: 'cup', t: 'farine' },
  ];
  assert.deepEqual(applied('Gâteau aux biscuits', cake), ['desserts', 'gâteaux'], 'nor what follows « aux » cookies');
  assert.deepEqual(applied('Omelette aux herbes', [{ q: 3, t: 'œuf', p: 'œufs' }]), ['oeufs']);
  assert.ok(!applied('Cabbage Egg Rolls', ['16 egg roll wrappers'], 'en').includes('oeufs'));
});

test('the kind of dish, from the title', () => {
  const sugar: Ingredient[] = [{ q: 1, u: 'cup', t: 'sucre' }],
    flour: Ingredient[] = [{ q: 3, u: 'cup', t: 'farine' }];
  assert.deepEqual(applied('Tarte au citron', sugar), ['desserts', 'tartes']);
  assert.deepEqual(applied('Noodle Pie', ['1/2 lb macaroni'], 'en'), ['plats principaux', 'pâtes'], 'no sugar: no dessert');
  assert.deepEqual(applied('Crab Cakes', ['1 lb crab meat'], 'en'), []);
  assert.deepEqual(applied('Pain aux bananes', sugar), ['desserts', 'muffins et pains']);
  assert.deepEqual(applied('Pain blanc', [...flour, { q: 0.25, u: 'cup', t: 'sucre' }, { q: 1, u: 'tbsp', t: 'levure' }]), ['pains']);
  assert.deepEqual(applied('Petits pains de viande', flour), []);
  assert.deepEqual(applied('Crème de poireaux', flour), ['soupes']);
  assert.deepEqual(applied('Warm Spinach Dip', ['1 cup spinach'], 'en'), ['entrées']);
  assert.deepEqual(applied('Holiday Biscuits', ['3 cups flour'], 'en'), [], 'in English, a biscuit is a bread');
  assert.deepEqual(applied('Punch de Noël', sugar), ['noël']);
});

test('vegetarian is offered at most, and only when nothing says otherwise', () => {
  const veg: Ingredient[] = [
    { q: 2, u: 'cup', t: 'lentilles' },
    { q: 1, u: 'l', t: 'bouillon de légumes' },
    { q: 1, t: 'oignon' },
  ];
  assert.deepEqual(rules('Mijoté de lentilles', veg), { apply: [], suggest: ['végétariens'] });
  for (const t of [
    'bacon',
    'bouillon de poulet',
    'bouillon',
    'sauce aux huîtres',
    'sauce Worcestershire',
    'gélatine',
    'filets d’anchois',
    'saindoux',
    'vinaigrette César',
  ])
    assert.deepEqual(rules('Mijoté de lentilles', [...veg, t]).suggest, [], t + ', even a trace');
  assert.deepEqual(rules('Mijoté de lentilles', veg, null).suggest, [], 'the language unknown');
  assert.deepEqual(rules('Mijoté', veg.slice(0, 1)).suggest, [], 'too short a list');
});

test('only one’s own categories, by tag or label; other languages give nothing', () => {
  const chicken: Ingredient[] = [{ q: 1, u: 'kg', t: 'poulet' }];
  const by = (tag: string, labels: string[] = []) =>
    ruledTags({ title: 'Souper', ingredients: chicken, lang: 'fr' }, [{ tag, labels }]).apply;
  assert.deepEqual(by('volailles', ['chicken']), ['volailles']);
  assert.deepEqual(by('Chickens'), ['Chickens']);
  assert.deepEqual(by('poulet frit'), []);
  assert.deepEqual(ruledTags({ title: 'Souper', ingredients: chicken }, []), { apply: [], suggest: [] });
  assert.deepEqual(rules('Pan de chocolate', ['200 g chocolate'], 'es'), { apply: [], suggest: [] });
});
