// Reading a recipe on a web page (server/extract.ts): schema.org Recipe in JSON-LD, as recipe sites publish it.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPhotoUrl, minutes, pageRecipe, plain, recipeFromHtml, sentRecipe, shownRecipe, steps } from '../server/extract.ts';

const page = (ld: unknown, head = ''): string =>
  `<html><head>${head}<script type="application/ld+json">${JSON.stringify(ld)}</script></head><body>…</body></html>`;

test('durations and text', () => {
  assert.equal(minutes('PT1H30M'), 90);
  assert.equal(minutes('PT45M'), 45);
  assert.equal(minutes('P0DT0H20M'), 20);
  assert.equal(minutes('P1D'), 1440);
  assert.equal(minutes('20'), 20, 'a bare number, as text');
  assert.equal(minutes('0'), null);
  assert.equal(minutes(''), null);
  assert.equal(minutes('vingt minutes'), null);
  assert.equal(plain('a&#99999999;b'), 'ab', 'no such character');
  assert.equal(plain('Fouetter &amp; <b>servir</b>&nbsp;chaud &#233;'), 'Fouetter & servir chaud é');
});

test('a recipe in a @graph, with sections of steps and an image object', () => {
  const r = recipeFromHtml(
    page(
      {
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'WebPage', name: 'Page' },
          {
            '@type': ['Recipe', 'NewsArticle'],
            name: 'Tarte au sucre',
            description: '<p>La meilleure.</p>',
            recipeYield: ['8', '8 portions'],
            prepTime: 'PT20M',
            cookTime: 'PT45M',
            recipeIngredient: ['1 abaisse', '1 tasse de cassonade', '1/2 tasse de crème 35 %'],
            recipeInstructions: [
              {
                '@type': 'HowToSection',
                name: 'Garniture',
                itemListElement: [
                  { '@type': 'HowToStep', text: 'Mélanger.' },
                  { '@type': 'HowToStep', text: 'Verser.' },
                ],
              },
              { '@type': 'HowToStep', text: 'Cuire 45 minutes.' },
            ],
            image: { '@type': 'ImageObject', url: '/img/tarte.jpg' },
            author: { '@type': 'Person', name: 'Rita' },
            recipeCategory: 'Dessert',
            recipeCuisine: 'Québécoise',
            keywords: 'sucre, Québec',
          },
        ],
      },
      '<meta property="og:site_name" content="Recettes d’ici">',
    ),
    'https://recettes.example/tarte',
  );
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
  // Numbered on one line.
  assert.deepEqual(steps('1. Préchauffer le four à 180 °C (350 °F). 2. Ajouter 1 1/4 cup de lait et 2.5 g de sel. 3. Cuire 3 min.'), [
    'Préchauffer le four à 180 °C (350 °F).',
    'Ajouter 1 1/4 cup de lait et 2.5 g de sel.',
    'Cuire 3 min.',
  ]);
  assert.deepEqual(steps(['1) Diviser la pâte en 2. Étaler. 2) Cuire!']), ['Diviser la pâte en 2. Étaler.', 'Cuire!']);
  assert.deepEqual(steps('1. Mélanger 2. Verser 3. Cuire'), ['Mélanger', 'Verser', 'Cuire'], 'without periods');
  // Numbers that are not steps.
  assert.deepEqual(steps('1. Diviser la pâte en 2. Étaler.'), ['Diviser la pâte en 2. Étaler.']);
  assert.deepEqual(steps('Diviser en 2. Cuire 2. Servir.'), ['Diviser en 2. Cuire 2. Servir.']);
  assert.deepEqual(steps('1 1/4 tasse. 2. Cuire'), ['1 1/4 tasse. 2. Cuire']);
  const r = recipeFromHtml(
    page([
      {
        '@type': 'Recipe',
        name: 'Soupe',
        recipeIngredient: ['1 oignon'],
        recipeInstructions: 'Couper.<br>Cuire.',
        image: ['https://x.example/a.jpg', 'https://x.example/b.jpg'],
      },
    ]),
    'https://x.example/soupe',
  );
  assert.deepEqual(r?.steps, ['Couper.', 'Cuire.']);
  assert.equal(r?.photoUrl, 'https://x.example/a.jpg');
  const o = recipeFromHtml(
    page(
      { '@type': 'Recipe', name: 'Pain', recipeIngredient: ['farine'] },
      '<meta property="og:image" content="https://x.example/pain.jpg">',
    ),
    'https://x.example/pain',
  );
  assert.equal(o?.photoUrl, 'https://x.example/pain.jpg');
  assert.equal(o?.servings, null);
});

test('no recipe: a page without one, a broken block, a recipe with nothing in it', () => {
  assert.equal(recipeFromHtml('<html><title>Rien</title></html>', 'https://x.example'), null);
  assert.equal(recipeFromHtml('<script type="application/ld+json">{ broken</script>', 'https://x.example'), null);
  assert.equal(recipeFromHtml(page({ '@type': 'Recipe', name: 'Vide' }), 'https://x.example'), null);
  assert.ok(
    recipeFromHtml(
      '<script type="application/ld+json">{ broken</script>' + page({ '@type': 'Recipe', name: 'B', recipeIngredient: ['x'] }),
      'https://x.example',
    ),
  );
});

test('tags: the category and the cuisine, without the keywords nor the « … Cuisine » that name an ingredient or a tool', () => {
  const r = recipeFromHtml(
    page({
      '@type': 'Recipe',
      name: 'Spinach Dip',
      recipeIngredient: ['1 cup spinach'],
      recipeCategory: ['appetizers', 'Super Bowl'],
      recipeCuisine: ['Spinach Cuisine', 'Italian', 'Kosher Salt Cuisine', 'Skillet Cuisine'],
      keywords: 'best spinach dip recipe, content-type: recipe, locale: us, easy party dip',
    }),
    'https://cooking.example/dip',
  );
  assert.deepEqual(r?.tags, ['appetizers', 'super bowl', 'italian']);
  const many = Array.from({ length: 20 }, (_, i) => 'Occasion ' + i);
  assert.equal(
    recipeFromHtml(
      page({ '@type': 'Recipe', name: 'Dip', recipeIngredient: ['1 cup spinach'], recipeCategory: [...many, 'Dessert'] }),
      'https://cooking.example/d',
    )?.tags.at(-1),
    'dessert',
    'all of them: those that name no category are dropped later',
  );
  const none = recipeFromHtml(
    page({ '@type': 'Recipe', name: 'Toast', recipeIngredient: ['1 slice bread'], keywords: 'toast, breakfast' }),
    'https://cooking.example/toast',
  );
  assert.deepEqual(none?.tags, [], 'keywords alone give no tags');
});

test("a photo, never the site's logo nor a placeholder", () => {
  for (const u of [
    '/assets/img/logo.png',
    '/assets/img/frontend/na.jpg',
    '/img/site-logo-1200.png',
    '/img/no-image.jpg',
    '/img/noimage_600.png',
    '/p/placeholder.webp',
    '/p/default-recipe.jpg',
    '/p/photo-non-disponible.jpg',
    '/icons/logo.svg',
    '/p/image_not_available.gif',
  ])
    assert.ok(!isPhotoUrl('https://x.example' + u), u);
  for (const u of [
    '/p/tarte.jpg',
    '/emp/recettes-_-7a57-_-phpsfz?impolicy=resize&width=1500',
    '/p/banana-bread.jpg',
    '/p/chocologo-cake.jpg',
    '/id/42/default.jpg',
    '/logo/tarte.jpg',
  ])
    assert.ok(isPhotoUrl('https://x.example' + u), u);
  assert.ok(!isPhotoUrl('data:image/png;base64,AAAA'));
  const of = (image: unknown, og: string) =>
    recipeFromHtml(
      page({ '@type': 'Recipe', name: 'Soupe', recipeIngredient: ['1 oignon'], image }, `<meta property="og:image" content="${og}">`),
      'https://x.example/soupe',
    )?.photoUrl;
  assert.equal(of(undefined, '/assets/img/logo.png'), null);
  assert.equal(of('/assets/img/na.jpg', '/img/backgrounds/cuisine.jpg'), null, 'no photo: the page’s image is the site’s');
  assert.equal(of('', '/img/soupe.jpg'), 'https://x.example/img/soupe.jpg', 'none given: the page’s');
  assert.equal(of(['/img/logo.png', { '@type': 'ImageObject', url: '/img/soupe-2.jpg' }], ''), 'https://x.example/img/soupe-2.jpg');
});

// A page whose Recipe has no ingredients nor steps: they are only in what it shows.
const HOLLOW = {
  '@type': 'Recipe',
  name: 'crêpes du manoir',
  image: 'https://img.example/crepes?w=1500',
  prepTime: 'PT15M',
  cookTime: 'PT20M',
  recipeYield: '15 portions',
  recipeIngredient: [],
  recipeInstructions: '',
};
const SHOWN = `<nav><ul><li>Accueil</li></ul></nav><h4>Infolettre</h4><p>Abonnez-vous.</p><h1>Crêpes du manoir</h1><h6>Préparation : 15 min</h6>
  <section><h4>Ingrédients</h4><h6>Beurre :</h6><ul><li><input type="checkbox"> <label><span> 6 </span> oeufs </label></li></ul>
  <h6>Pâte :</h6><ul><li><span>1 tasse</span> <a href="/x">farine</a></li></ul></section>
  <section><h4>Préparation</h4><p><strong>ÉTAPE 1</strong></p><p>Mélanger la farine.</p><p>ÉTAPE 2</p><p>Cuire.</p></section>
  <h6>Catégories</h6><ul><li>Desserts</li></ul><h2>Plus de recettes</h2><p>Tarte</p>`;

test('ingredients and steps the Recipe leaves out: read from what the page shows', () => {
  const r = recipeFromHtml(page(HOLLOW).replace('…', SHOWN), 'https://recettes.example/crepes');
  assert.deepEqual(r?.ingredients, ['Beurre :', '6 oeufs', 'Pâte :', '1 tasse farine']);
  assert.deepEqual(r?.steps, ['Mélanger la farine.', 'Cuire.']);
  assert.deepEqual([r?.prep, r?.cook, r?.servings, r?.photoUrl], [15, 20, 15, 'https://img.example/crepes?w=1500']);
  // What the Recipe gives is kept as it gives it.
  assert.deepEqual(
    recipeFromHtml(page({ ...HOLLOW, recipeIngredient: ['2 œufs'] }).replace('…', SHOWN), 'https://x.example')?.ingredients,
    ['2 œufs'],
  );
  assert.deepEqual(shownRecipe(['## Ingredients', '1 egg', '## Method', 'Bake.', '### Notes', 'Freezes well.']), {
    ingredients: ['1 egg'],
    steps: ['Bake.'],
  });
  assert.deepEqual(shownRecipe(['# Zutaten', '# Zubereitung']), { ingredients: [], steps: [] });
});

test('a photo without readable ingredients: enough to compare, not to import', () => {
  const html = page(HOLLOW);
  assert.equal(recipeFromHtml(html, 'https://recettes.example/crepes'), null);
  const r = pageRecipe(html, 'https://recettes.example/crepes');
  assert.deepEqual([r.described, r.photoUrl, r.prep, r.ingredients], [true, 'https://img.example/crepes?w=1500', 15, []]);
  const bare = pageRecipe(
    '<meta property="og:image" content="/img/tarte.jpg"><h2>Ingrédients</h2><li>1 oeuf</li>',
    'https://recettes.example/tarte',
  );
  assert.deepEqual([bare.described, bare.photoUrl, bare.ingredients], [false, 'https://recettes.example/img/tarte.jpg', []]);
});

test('a recipe sent by the bookmarklet: read as text, or refused', () => {
  const text = ['#### Ingrédients', '6 oeufs', '#### Préparation', 'Cuire <script>alert(1)</script>.', 42];
  const r = sentRecipe(
    JSON.stringify({ ld: { ...HOLLOW, name: '<b>Crêpes</b>', image: '' }, lang: 'fr-CA', site: 'Recettes', image: '/i.jpg', text }),
    'https://recettes.example/crepes',
  );
  assert.deepEqual(
    [r?.title, r?.lang, r?.source, r?.photoUrl, r?.ingredients],
    ['Crêpes', 'fr', 'Recettes', 'https://recettes.example/i.jpg', ['6 oeufs']],
  );
  for (const bad of ['', 'x', '[]', '{}', '{"ld":"x"}', 'null']) assert.equal(sentRecipe(bad, 'https://x.example'), null, bad);
  assert.ok(sentRecipe('{"ld":{},"text":"x"}', 'https://x.example'));
});
