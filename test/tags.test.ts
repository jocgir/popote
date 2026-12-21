// Choosing categories in the editor (shared/tags.ts): what typing suggests, and when « Create » is offered. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existing, fold, suggest } from '../shared/tags.ts';

const tags = { desserts: 12, 'crème brûlée': 2, pains: 5, 'plats principaux': 9, 'pains sans gluten': 1 };
const labels: Record<string, string> = { desserts: 'desserts', pains: 'breads', 'plats principaux': 'main dishes' };
const label = (t: string): string => labels[t] ?? t;
const names = (q: string, chosen: string[] = []) => suggest(q, chosen, tags, label).map(o => 'tag' in o ? o.tag : '+' + o.create);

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
  assert.deepEqual(names(''), ['desserts', 'plats principaux', 'pains', 'crème brûlée', 'pains sans gluten'], 'nothing typed: the most used');
  assert.deepEqual(names('', ['desserts', 'pains']), ['plats principaux', 'crème brûlée', 'pains sans gluten']);
});

test('an imported category is an existing one when it names one', () => {
  assert.equal(existing('Breads', tags, label), 'pains');
  assert.equal(existing('creme brulee', tags, label), 'crème brûlée');
  assert.equal(existing('sweets', tags, label), null);
});
