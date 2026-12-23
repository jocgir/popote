// Reading a recipe from a page's text alone (server/pagetext.ts), on made-up pages: no text of a real one.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageRecipe, recipeFromHtml } from '../server/extract.ts';

const AT = 'https://journal.example/recettes/galettes';
const HEAD = `<html lang="fr"><head><title>Une galette d’hiver | Le Journal</title><meta property="og:title" content="Une galette d’hiver">
  <meta property="og:site_name" content="Le Journal"><meta property="og:image" content="/img/galettes.jpg">
  <script type="application/ld+json">{"@type":"NewsArticle","headline":"Une galette d’hiver"}</script></head>`;
const ul = (...items: string[]): string => `<ul class="listModule">${items.map(i => `<li>${i}</li>`).join('\n')}</ul>`;
const LONG = 'Une phrase inventée qui parle de la saison froide, des cuisines qui sentent bon et des voisins qui passent. '.repeat(2);
const GALLERY = `<div class="photoGalleryModule"><ul class="photoGalleryModule__roll"><li><figure><img src="a.jpg"><figcaption><p class="credit">PHOTO ANNE EXEMPLE, LE JOURNAL</p><p>La pâte repose.</p></figcaption></figure></li></ul>
  <ul class="photoGalleryModule__navigation"><li>&nbsp;</li><li>&nbsp;</li></ul></div>`;
const ING = `<h3>Ingrédients pour les galettes à l’avoine</h3>${ul('250 ml (1 tasse) de flocons d’avoine', '1 œuf', 'Sel')}
  <h3>Ingrédients pour le glaçage au citron</h3>${ul('60 ml de sucre glace', '1 c. à soupe de jus de citron')}`;
const HOW = `<h3>Préparation</h3>${GALLERY}${ul('1. Mélanger l’avoine et l’œuf.<br>', '2. Cuire 12 minutes à 180 °C.<br>', '3. Glacer.')}`;
const DISH = `<h2>Galettes à l’avoine glacées</h2><p>Préparation : 20 minutes<br>Cuisson : 1 h 15<br>Rendement : 12 galettes</p>`;
/** A newspaper's article: menus, prose, photos, the recipe, then other articles. */
const article = (recipe: string): string =>
  `${HEAD}<body class="has-sidebar"><nav>${ul('Accueil', 'Recettes')}</nav><article><h1>Une galette d’hiver</h1><p>${LONG}</p><h3>Simple comme tout</h3><p>${LONG}</p>
  <figure><img src="b.jpg"><figcaption>PHOTO ANNE EXEMPLE, LE JOURNAL</figcaption></figure>${recipe}</article>
  <aside><h3>Articles similaires</h3>${ul('<a href="/x">Une soupe</a>')}</aside><footer>${ul('Contact')}</footer></body></html>`;

test('an article with a recipe in its text: its name, times, yield, photo, sections and clean steps', () => {
  const r = recipeFromHtml(article(DISH + ING + HOW + '<p>Note : elles se gardent trois jours.</p>'), AT);
  assert.deepEqual(r, {
    title: 'Galettes à l’avoine glacées',
    summary: null,
    servings: 12,
    yield: '12 galettes',
    prep: 20,
    cook: 75,
    ingredients: [
      'Galettes à l’avoine :',
      '250 ml (1 tasse) de flocons d’avoine',
      '1 œuf',
      'Sel',
      'Glaçage au citron :',
      '60 ml de sucre glace',
      '1 c. à soupe de jus de citron',
    ],
    steps: ['Mélanger l’avoine et l’œuf.', 'Cuire 12 minutes à 180 °C.', 'Glacer.'],
    lang: 'fr',
    tags: [],
    source: 'Le Journal',
    sourceUrl: AT,
    photoUrl: 'https://journal.example/img/galettes.jpg',
    fromText: true,
  });
});

test('its title: the page’s, without the site’s name, when no heading names the dish', () => {
  const of = (title: string): string | undefined =>
    recipeFromHtml(
      `<title>${title}</title><meta property="og:site_name" content="Le Journal"><h2>Ingredients</h2>${ul('1 cup oats', '1 egg')}<h2>Method</h2><p>Mix and bake.</p>`,
      AT,
    )?.title;
  assert.equal(of('Oat cakes | Le Journal'), 'Oat cakes');
  assert.equal(of('Le Journal - Oat cakes'), 'Oat cakes');
  assert.equal(of('Winter | Oat cakes'), 'Winter | Oat cakes', 'not the site’s name: kept');
});

test('steps in parts, in paragraphs, without ads, credits nor links to other articles', () => {
  const r = recipeFromHtml(
    `<h1>Pie</h1><p>Serves 4 to 6 people</p><h2>Ingredients</h2><h3>Crust</h3>${ul('2 cups flour', '1 cup butter')}<h3>Filling</h3>${ul('3 apples', 'Cinnamon')}
    <h2>Directions</h2><h3>Crust</h3><p>Step 1: Rub the butter in.</p><div class="ad-slot"><p>Buy now</p></div><p>Advertisement</p>
    <h3>Filling</h3><p>Slice the apples.</p><p><a href="/tart">Our best tart</a></p><p>Photo: Ann Example</p><p>Read more: tarts</p><p>Bake.</p>
    <h2>You may also like</h2><p>Soup.</p>`,
    AT,
  );
  assert.deepEqual(r?.ingredients, ['Crust :', '2 cups flour', '1 cup butter', 'Filling :', '3 apples', 'Cinnamon']);
  assert.deepEqual(r?.steps, ['Crust :', 'Rub the butter in.', 'Filling :', 'Slice the apples.', 'Bake.']);
  assert.deepEqual([r?.title, r?.yield, r?.servings], ['Pie', '4 to 6 people', 4]);
});

test('a simple blog: headings in bold, lines separated by <br>', () => {
  const r = recipeFromHtml(
    `<h1>Crêpes de mamie</h1><p>Pour 4 personnes</p><p><strong>Ingrédients :</strong><br>250 g de farine<br>3 œufs<br>1 pincée de sel</p>
    <p><b>Préparation</b></p><p>Mélanger la farine et les œufs.<br>Cuire à la poêle.</p>`,
    AT,
  );
  assert.deepEqual(r?.ingredients, ['250 g de farine', '3 œufs', '1 pincée de sel']);
  assert.deepEqual(r?.steps, ['Mélanger la farine et les œufs.', 'Cuire à la poêle.']);
  assert.deepEqual([r?.title, r?.servings], ['Crêpes de mamie', 4]);
});

test('several recipes: the first one, and it is said', () => {
  const second = `<h2>Soupe</h2><h3>Ingrédients</h3>${ul('1 oignon', '1 litre d’eau')}<h3>Préparation</h3>${ul('1. Couper.', '2. Bouillir.')}`;
  const r = recipeFromHtml(article(DISH + ING + HOW + second), AT);
  assert.equal(r?.title, 'Galettes à l’avoine glacées');
  assert.equal(r?.steps?.length, 3);
  assert.equal(r?.several, true);
});

test('no recipe: talk of ingredients, one part without the other, a roundup, comments', () => {
  const none = (html: string, why: string): void => assert.equal(recipeFromHtml(article(html), AT), null, why);
  none(ING, 'no method');
  none(HOW, 'no ingredients');
  none(`<h2>Ingrédients locaux</h2><p>${LONG}</p><h2>Préparation des Fêtes</h2><p>${LONG}</p>`, 'prose under both');
  none(`<h2>Ingrédients à surveiller</h2>${ul('Le sucre ajouté', 'Le sel', 'Les colorants')}<h2>Méthode</h2><p>${LONG}</p>`, 'no amounts');
  none(`<h2>Ingrédients</h2>${ul('<a href="/a">Pomme</a>', '<a href="/b">Poire</a>')}<h2>Étapes</h2><p>${LONG}</p>`, 'links');
  none(
    `<h2>Tarte</h2><p>1 abaisse.</p><p><a href="/recettes/tarte">Voir la recette</a></p><h2>Soupe</h2><p><a href="/recettes/soupe">Voir la recette</a></p>`,
    'a roundup',
  );
  none(
    `<h2>Tarte</h2><h3>Ingrédients</h3>${ul('1 pomme', '2 œufs')}<h2>Soupe</h2><h3>Préparation</h3><p>Bouillir le tout.</p>`,
    'of two dishes',
  );
  none(`<div id="comments"><ol class="comment-list"><li class="comment">${DISH}${ING}${HOW}</li></ol></div>`, 'a comment');
});

test('a page with a Recipe is read as before, even when its text holds one too', () => {
  const ld = (o: object): string => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', ...o })}</script>`;
  const r = recipeFromHtml(
    ld({ name: 'Pain', recipeIngredient: ['farine'], recipeInstructions: 'Cuire.' }) + article(DISH + ING + HOW),
    AT,
  );
  assert.deepEqual([r?.title, r?.ingredients, r?.fromText], ['Pain', ['farine'], undefined]);
  assert.equal(pageRecipe(ld({ name: 'Pain' }) + '<p>Rien</p>', AT).fromText, undefined);
});

test('text only, and in bounded time on an odd or huge page', () => {
  const r = recipeFromHtml(
    `<h1>A <i>b</i></h1><h2>Ingredients</h2>${ul('1 cup <script>alert(1)</script>oats', '2 &lt;b&gt;eggs&lt;/b&gt;')}<h2>Method</h2><p>Mix <img src=x onerror=alert(1)>well.</p>`,
    AT,
  );
  assert.deepEqual([r?.title, r?.ingredients, r?.steps], ['A b', ['1 cup oats', '2 eggs'], ['Mix well.']]);
  const fill = (s: string): string => s.repeat(Math.ceil(2_000_000 / s.length));
  for (const s of [
    '<',
    '<b>x',
    '<li>',
    '<ul>',
    '<p class="ad">',
    '<b>x</b>y<br>',
    '<a "',
    'x ',
    '&nbsp;',
    '<h2>Ingredients</h2><li>1 egg',
    '<svg>',
    '1. ',
  ]) {
    const t = Date.now();
    recipeFromHtml(DISH + ING + '<h3>Préparation</h3>' + fill(s), AT);
    assert.ok(Date.now() - t < 5000, `${s}: ${Date.now() - t} ms`);
  }
});
