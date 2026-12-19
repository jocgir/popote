// Scaling the quantities of a recipe (shared/quantity.ts). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountValue, scaleLine, servingsOf } from '../shared/quantity.ts';

test('amounts: whole, decimal (point or comma), fractions, mixed, unicode', () => {
  assert.equal(amountValue('3'), 3);
  assert.equal(amountValue('1,5'), 1.5);
  assert.equal(amountValue('1.5'), 1.5);
  assert.equal(amountValue('1/2'), 0.5);
  assert.equal(amountValue('2 1/2'), 2.5);
  assert.equal(amountValue('½'), 0.5);
  assert.equal(amountValue('1½'), 1.5);
  assert.equal(amountValue('1/0'), null);
  assert.equal(amountValue('abc'), null);
});

test('a line keeps its words and its style; only the leading quantity changes', () => {
  assert.equal(scaleLine('2 tasses de farine', 2), '4 tasses de farine');
  assert.equal(scaleLine('3 œufs', 0.5), '1 ½ œufs');
  assert.equal(scaleLine('1/2 tasse de sucre', 3), '1 ½ tasse de sucre');
  assert.equal(scaleLine('½ c. à thé de sel', 2), '1 c. à thé de sel');
  assert.equal(scaleLine('2 1/2 cups flour', 2), '5 cups flour');
  assert.equal(scaleLine('1,5 kg de bœuf', 2), '3 kg de bœuf');
  assert.equal(scaleLine('1,5 kg de bœuf', 1.5), '2,3 kg de bœuf');
  assert.equal(scaleLine('250 g de beurre', 0.5), '125 g de beurre');
  assert.equal(scaleLine('250 g de beurre', 1 / 3), '83 g de beurre');
  assert.equal(scaleLine('200g chocolate', 1.5), '300g chocolate');
  assert.equal(scaleLine('2-3 gousses d\'ail', 2), '4-6 gousses d\'ail');
  assert.equal(scaleLine('2 à 3 gousses', 2), '4 à 6 gousses');
  assert.equal(scaleLine('1 1/2 cup milk', 1 / 3), '½ cup milk');
  assert.equal(scaleLine('1/2 tasse de crème', 3 / 8), '¼ tasse de crème', 'the nearest eighth');
  assert.equal(scaleLine('1 c. à thé de sel', 1 / 12), '⅛ c. à thé de sel', 'never less than ⅛');
  assert.equal(scaleLine('2 tasses', 1.45), '2 ⅞ tasses');
});

test('lines without a leading quantity, or no change, stay as written', () => {
  assert.equal(scaleLine('Sel et poivre', 2), 'Sel et poivre');
  assert.equal(scaleLine('Une pincée de muscade', 2), 'Une pincée de muscade');
  assert.equal(scaleLine('2 tasses de farine', 1), '2 tasses de farine');
  assert.equal(scaleLine('2 tasses', 0), '2 tasses');
  assert.equal(scaleLine('2 avocats', 2), '4 avocats');
  assert.equal(scaleLine('2x4 lasagnes', 2), '4x4 lasagnes');
});

test('servings from a yield', () => {
  assert.equal(servingsOf('4 portions'), 4);
  assert.equal(servingsOf('Serves 6-8'), 6);
  assert.equal(servingsOf('12'), 12);
  assert.equal(servingsOf('un gâteau'), null);
  assert.equal(servingsOf(null), null);
});
