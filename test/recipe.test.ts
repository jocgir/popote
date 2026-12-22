// How recipe lines read (shared/recipe.ts): ingredient groups separated by a blank line, and « ou » between choices.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLines, cleanSteps, ingredientItems, isAlternative, isHeading, isStepLabel } from '../shared/recipe.ts';

test('empty lines are dropped unless gaps are kept', () => {
  assert.deepEqual(cleanLines('a\n\n b \n', 10, 50), ['a', 'b']);
});

test('a kept gap separates two groups, once, and never at an edge or next to a heading', () => {
  const lines = ['', '2 tasses de jus', '', '', '4 tasses de limonade', 'ou', "3 tasses d'eau", '', 'Optionnel:', '', 'Cerises', '', ''];
  assert.deepEqual(cleanLines(lines, 50, 50, true), [
    '2 tasses de jus',
    '',
    '4 tasses de limonade',
    'ou',
    "3 tasses d'eau",
    'Optionnel:',
    'Cerises',
  ]);
  assert.deepEqual(cleanLines('a\n\nb\n\nc', 3, 50, true), ['a', '', 'b']);
  assert.deepEqual(cleanLines('a\n\nb', 2, 50, true), ['a']);
});

test('« ou » alone on a line is a choice, in every language, and not a heading', () => {
  for (const l of ['ou', 'OU', 'Ou :', '— or —', '(o)', 'oder', 'oppure', 'или', 'または', '或', '또는', 'या', 'oswa'])
    assert.ok(isAlternative(l), l);
  for (const l of ['ou bien du beurre', 'Orange', '1 oeuf', 'Glaçage :', '']) assert.ok(!isAlternative(l), l);
  assert.ok(isHeading('Ou :'));
});

const line = (text: string) => ({ kind: 'line', text });

test('« ou » chooses between the groups around it, framed by blank lines', () => {
  assert.deepEqual(
    ingredientItems([
      '2 tasses de jus',
      '',
      '4 tasses de limonade',
      'ou',
      "3 tasses d'eau",
      '1/2 tasse de citron',
      '',
      "1 tasse de jus d'orange",
      'Optionnel:',
      'Cerises',
    ]),
    [
      line('2 tasses de jus'),
      { kind: 'choice', or: ['ou'], options: [[line('4 tasses de limonade')], [line("3 tasses d'eau"), line('1/2 tasse de citron')]] },
      line("1 tasse de jus d'orange"),
      { kind: 'heading', text: 'Optionnel:' },
      line('Cerises'),
    ],
  );
});

test('after a blank line or before a heading, « ou » chooses between whole sections', () => {
  assert.deepEqual(ingredientItems(['Sauce :', 'cassonade', 'eau', '', 'ou', 'Fruits :', 'fraises', 'Pâte :', 'farine']), [
    {
      kind: 'choice',
      or: ['ou'],
      options: [
        [{ kind: 'heading', text: 'Sauce :' }, line('cassonade'), line('eau')],
        [{ kind: 'heading', text: 'Fruits :' }, line('fraises')],
      ],
    },
    { kind: 'heading', text: 'Pâte :' },
    line('farine'),
  ]);
});

test('a side with nothing to close it is one line; choices chain; a stray « ou » stays a line', () => {
  assert.deepEqual(ingredientItems(['farine', 'lait', 'ou', 'lait en poudre', 'eau']), [
    line('farine'),
    { kind: 'choice', or: ['ou'], options: [[line('lait')], [line('lait en poudre')]] },
    line('eau'),
  ]);
  assert.deepEqual(ingredientItems(['beurre', 'ou', 'margarine', 'or', 'huile']), [
    { kind: 'choice', or: ['ou', 'or'], options: [[line('beurre')], [line('margarine')], [line('huile')]] },
  ]);
  assert.deepEqual(ingredientItems(['ou', 'sel']), [line('ou'), line('sel')]);
  assert.deepEqual(ingredientItems(['sel', 'ou']), [line('sel'), line('ou')]);
});

test('lines that only number a step are not steps', () => {
  for (const l of ['ÉTAPE 1', 'Étape 2', 'étape 3 :', 'Étape 1:', 'STEP 4', 'Step 5.', 'Paso 2', 'Schritt 3', '4.', '5)', '6'])
    assert.ok(isStepLabel(l), l);
  for (const l of ['Étape 1 : mélanger la farine', 'Step 2: whisk', 'Cuire à 350ºF.', 'Gâteau:', '2 minutes au micro-ondes'])
    assert.ok(!isStepLabel(l), l);
  assert.deepEqual(cleanSteps(['ÉTAPE 1', 'Battre les oeufs.', 'ÉTAPE 2', 'Cuire.'], 50, 500), ['Battre les oeufs.', 'Cuire.']);
});
