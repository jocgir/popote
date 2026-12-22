// Choosing categories in the editor (shared/tags.ts): what typing suggests, and when « Create » is offered. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existing, fold, siteTags, suggest } from '../shared/tags.ts';

const tags = { desserts: 12, 'crème brûlée': 2, pains: 5, 'plats principaux': 9, 'pains sans gluten': 1 };
const labels: Record<string, string> = { desserts: 'desserts', pains: 'breads', 'plats principaux': 'main dishes' };
const label = (t: string): string => labels[t] ?? t;
const names = (q: string, chosen: string[] = []) => suggest(q, chosen, tags, label).map(o => ('tag' in o ? o.tag : '+' + o.create));

test('matching ignores accents, case and extra spaces', () => {
  assert.equal(fold('  Crème   BRÛLÉE '), 'creme brulee');
  assert.deepEqual(names('CREME'), ['crème brûlée', '+CREME']);
});

test('typing suggests by label or tag, those starting with it first, then the most used', () => {
  assert.deepEqual(names('bre'), ['pains', '+bre'], 'by its label in the page’s language');
  assert.deepEqual(names('pain'), ['pains', 'pains sans gluten', '+pain'], 'as written too');
  assert.deepEqual(names('dish'), ['plats principaux', '+dish'], 'a word of the label');
  assert.deepEqual(names('gluten'), ['pains sans gluten', '+gluten']);
});

test('« Create » only when no category is exactly what is typed, and never for nothing', () => {
  assert.deepEqual(names('Desserts'), ['desserts']);
  assert.deepEqual(names('Breads'), ['pains']);
  assert.deepEqual(names('desserts', ['desserts']), [], 'already chosen: nothing to add');
  assert.equal(names('x'.repeat(31)).length, 0, 'too long for a tag');
  assert.deepEqual(
    names(''),
    ['desserts', 'plats principaux', 'pains', 'crème brûlée', 'pains sans gluten'],
    'nothing typed: the most used',
  );
  assert.deepEqual(names('', ['desserts', 'pains']), ['plats principaux', 'crème brûlée', 'pains sans gluten']);
});

test('a new category typed is an existing one when it names one', () => {
  assert.equal(existing('Breads', tags, label), 'pains');
  assert.equal(existing('creme brulee', tags, label), 'crème brûlée');
  assert.equal(existing('sweets', tags, label), null);
});

test('a website’s categories: those that name an existing one, by tag or label in any language, singular or plural', () => {
  const known = [
    { tag: 'desserts', labels: ['desserts', 'postres', 'デザート'] },
    { tag: 'accompagnements', labels: ['side dishes', 'guarniciones'] },
    { tag: 'collations', labels: ['snacks'] },
    { tag: 'déjeuners', labels: ['breakfasts'] },
    { tag: 'cocktails', labels: ['cocktails'] },
    { tag: 'plats principaux', labels: ['main dishes'] },
    { tag: 'gâteaux', labels: ['cakes'] },
    { tag: 'pains', labels: ['breads', 'panes', 'パン'] },
    { tag: 'hors-d’œuvre', labels: ['appetizers'] },
    { tag: 'pâtisseries', labels: ['pastries'] },
  ];
  const kept = (...values: string[]) => siteTags(values, known);
  // The duplicates a bulk import made.
  assert.deepEqual(kept('side dish', 'snack', 'dessert', 'breakfast'), ['accompagnements', 'collations', 'desserts', 'déjeuners']);
  assert.deepEqual(kept('Plat principal'), ['plats principaux']);
  assert.deepEqual(kept('GATEAU', 'cake'), ['gâteaux'], 'each once');
  assert.deepEqual(kept('postre', 'pan', 'Pastry', "Hors d'oeuvres"), ['desserts', 'pains', 'pâtisseries', 'hors-d’œuvre']);
  assert.deepEqual(kept('デザート', 'ハン'), ['desserts'], 'a mark that makes another letter counts');
  assert.deepEqual(kept('Dessert, Snacks'), ['desserts', 'collations'], 'a list in one text');
  // Whole names only; anything else is dropped.
  assert.deepEqual(kept('cocktail party', 'dish', 'side', 'Super Bowl', 'gluten-free desserts', 'bread pudding', '', ' – ', ','), []);
  assert.deepEqual(siteTags(['dessert'], []), [], 'no category yet: none');
  // Dropped ones do not take the place of those kept, at most 6.
  assert.deepEqual(kept('a', 'b', 'c', 'd', 'e', 'f', 'g', 'dessert'), ['desserts']);
  assert.equal(kept(...known.map(k => k.tag)).length, 6);
});

test('a website’s category that fits several: the exact name first, a tag before a label, then the first', () => {
  const known = [
    { tag: 'soupes', labels: ['stew'] },
    { tag: 'soupe', labels: ['stews'] },
    { tag: 'stews', labels: [] },
  ];
  assert.deepEqual(siteTags(['soupe'], known), ['soupe']);
  assert.deepEqual(siteTags(['stews'], known), ['stews']);
  assert.deepEqual(siteTags(['stew'], known), ['soupes'], 'an exact label before another number');
  assert.deepEqual(
    siteTags(
      ['tarte'],
      [
        { tag: 'tartes', labels: [] },
        { tag: 'pies', labels: ['tartes'] },
      ],
    ),
    ['tartes'],
  );
});
