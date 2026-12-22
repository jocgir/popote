// Reading a recipe on a web page (server/extract.ts): schema.org Recipe in JSON-LD, as recipe sites publish it.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minutes, plain, recipeFromHtml, steps } from '../server/extract.ts';

const page = (ld: unknown, head = ''): string =>
  `<html><head>${head}<script type="application/ld+json">${JSON.stringify(ld)}</script></head><body>…</body></html>`;

test('durations and text', () => {
  assert.equal(minutes('PT1H30M'), 90);
  assert.equal(minutes('PT45M'), 45);
  assert.equal(minutes('P0DT0H20M'), 20);
  assert.equal(minutes('P1D'), 1440);
  assert.equal(minutes(''), null);
  assert.equal(minutes('vingt minutes'), null);
  assert.equal(plain('Fouetter &amp; <b>servir</b>&nbsp;chaud &#233;'), 'Fouetter & servir chaud é');
});

test('a recipe in a @graph, with sections of steps and an image object', () => {
  const r = recipeFromHtml(page({ '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebPage', name: 'Page' },
    { '@type': ['Recipe', 'NewsArticle'], name: 'Tarte au sucre', description: '<p>La meilleure.</p>', recipeYield: ['8', '8 portions'],
      prepTime: 'PT20M', cookTime: 'PT45M', recipeIngredient: ['1 abaisse', '1 tasse de cassonade', '1/2 tasse de crème 35 %'],
      recipeInstructions: [{ '@type': 'HowToSection', name: 'Garniture', itemListElement: [{ '@type': 'HowToStep', text: 'Mélanger.' }, { '@type': 'HowToStep', text: 'Verser.' }] },
        { '@type': 'HowToStep', text: 'Cuire 45 minutes.' }],
      image: { '@type': 'ImageObject', url: '/img/tarte.jpg' }, author: { '@type': 'Person', name: 'Rita' }, recipeCategory: 'Dessert', recipeCuisine: 'Québécoise', keywords: 'sucre, Québec' }
  ] }, '<meta property="og:site_name" content="Recettes d’ici">'), 'https://recettes.example/tarte');
  assert.ok(r);
  assert.equal(r.title, 'Tarte au sucre');
  assert.equal(r.summary, 'La meilleure.');
  assert.equal(r.servings, 8);
  assert.equal(r.yield, '8');
  assert.equal(r.prep, 20);
  assert.equal(r.cook, 45);
  assert.deepEqual(r.ingredients, ['1 abaisse', '1 tasse de cassonade', '1/2 tasse de crème 35 %']);
  assert.deepEqual(r.steps, ['Garniture:', 'Mélanger.', 'Verser.', 'Cuire 45 minutes.']);
  assert.equal(r.photoUrl, 'https://recettes.example/img/tarte.jpg');
  assert.equal(r.source, 'Rita · Recettes d’ici');
  assert.equal(r.sourceUrl, 'https://recettes.example/tarte');
  assert.deepEqual(r.tags, ['dessert', 'québécoise'], 'its category and cuisine, not its keywords');
});

test('steps as one text, numbered; an image list; og:image as a fallback', () => {
  assert.deepEqual(steps('1. Préchauffer.\n2. Cuire.'), ['Préchauffer.', 'Cuire.']);
  const r = recipeFromHtml(page([{ '@type': 'Recipe', name: 'Soupe', recipeIngredient: ['1 oignon'], recipeInstructions: 'Couper.<br>Cuire.', image: ['https://x.example/a.jpg', 'https://x.example/b.jpg'] }]), 'https://x.example/soupe');
  assert.deepEqual(r?.steps, ['Couper.', 'Cuire.']);
  assert.equal(r?.photoUrl, 'https://x.example/a.jpg');
  const o = recipeFromHtml(page({ '@type': 'Recipe', name: 'Pain', recipeIngredient: ['farine'] }, '<meta property="og:image" content="https://x.example/pain.jpg">'), 'https://x.example/pain');
  assert.equal(o?.photoUrl, 'https://x.example/pain.jpg');
  assert.equal(o?.servings, null);
});

test('no recipe: a page without one, a broken block, a recipe with nothing in it', () => {
  assert.equal(recipeFromHtml('<html><title>Rien</title></html>', 'https://x.example'), null);
  assert.equal(recipeFromHtml('<script type="application/ld+json">{ broken</script>', 'https://x.example'), null);
  assert.equal(recipeFromHtml(page({ '@type': 'Recipe', name: 'Vide' }), 'https://x.example'), null);
  assert.ok(recipeFromHtml('<script type="application/ld+json">{ broken</script>' + page({ '@type': 'Recipe', name: 'B', recipeIngredient: ['x'] }), 'https://x.example'));
});

test('tags: the category and the cuisine, without the keywords nor the « … Cuisine » that name an ingredient or a tool', () => {
  const r = recipeFromHtml(page({ '@type': 'Recipe', name: 'Spinach Dip', recipeIngredient: ['1 cup spinach'],
    recipeCategory: ['appetizers', 'Super Bowl'], recipeCuisine: ['Spinach Cuisine', 'Italian', 'Kosher Salt Cuisine', 'Skillet Cuisine'],
    keywords: 'best spinach dip recipe, content-type: recipe, locale: us, easy party dip' }), 'https://cooking.example/dip');
  assert.deepEqual(r?.tags, ['appetizers', 'super bowl', 'italian']);
  const many = Array.from({ length: 20 }, (_, i) => 'Occasion ' + i);
  assert.equal(recipeFromHtml(page({ '@type': 'Recipe', name: 'Dip', recipeIngredient: ['1 cup spinach'], recipeCategory: [...many, 'Dessert'] }), 'https://cooking.example/d')?.tags.at(-1),
    'dessert', 'all of them: those that name no category are dropped later');
  const none = recipeFromHtml(page({ '@type': 'Recipe', name: 'Toast', recipeIngredient: ['1 slice bread'], keywords: 'toast, breakfast' }), 'https://cooking.example/toast');
  assert.deepEqual(none?.tags, [], 'keywords alone give no tags');
});
