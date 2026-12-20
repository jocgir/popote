// How recipe lines read (shared/recipe.ts): ingredient groups separated by a blank line, and « ou » between choices.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLines, isAlternative, isHeading } from '../shared/recipe.ts';

test('empty lines are dropped unless gaps are kept', () => {
  assert.deepEqual(cleanLines('a\n\n b \n', 10, 50), ['a', 'b']);
});

test('a kept gap separates two groups, once, and never at an edge or next to a heading', () => {
  const lines = ['', '2 tasses de jus', '', '', '4 tasses de limonade', 'ou', '3 tasses d\'eau', '', 'Optionnel:', '', 'Cerises', '', ''];
  assert.deepEqual(cleanLines(lines, 50, 50, true),
    ['2 tasses de jus', '', '4 tasses de limonade', 'ou', "3 tasses d'eau", 'Optionnel:', 'Cerises']);
  assert.deepEqual(cleanLines('a\n\nb\n\nc', 3, 50, true), ['a', '', 'b']);
  assert.deepEqual(cleanLines('a\n\nb', 2, 50, true), ['a']);
});

test('« ou » alone on a line is a choice, in every language, and not a heading', () => {
  for (const l of ['ou', 'OU', 'Ou :', '— or —', '(o)', 'oder', 'oppure', 'или', 'または', '或', '또는', 'या', 'oswa'])
    assert.ok(isAlternative(l), l);
  for (const l of ['ou bien du beurre', 'Orange', '1 oeuf', 'Glaçage :', '']) assert.ok(!isAlternative(l), l);
  assert.ok(isHeading('Ou :'));
});
