// Finding the recipes of an article that lists them (server/links.ts), from a made-up roundup page (no network), and
// the address an imported recipe is known by, which tells an import already done.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isRecipeUrl, nextPage, otherRecipes, readArticle, recipeLinks, samePage, sentLinks, sourceKey } from '../server/links.ts';

const ARTICLE = 'https://magazine.example/food/g12345678/party-bites/';
const fixture = readFileSync(new URL('./fixtures/roundup.html', import.meta.url), 'utf8');

test("a roundup's recipe links, each once, in order, named by their heading", () => {
  assert.deepEqual(recipeLinks(fixture, ARTICLE), [
    { url: 'https://cooking.example/cooking/recipe-ideas/a1001/tiny-crab-cakes-recipe/', title: 'Tiny Crab Cakes' },
    { url: 'https://www.bakes.example/2024/03/fig-goat-cheese-toasts/', title: 'Fig & Goat Cheese Toasts' },
    { url: 'https://recettes.example/recette/4321-bouchees-au-brie', title: 'Brie Bites' },
    { url: 'https://cooking.example/recipes/hot-spinach-dip', title: 'Spinach Dip' },
  ]);
});

test('a page without recipe links finds none', () => {
  assert.deepEqual(
    recipeLinks('<html><body><a href="/about/">About</a><a href="https://cooking.example/recipes/">Recipes</a></body></html>', ARTICLE),
    [],
  );
});

test('an ItemList of other pages gives their addresses and names', () => {
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, url: 'https://cooking.example/recipes/maple-glazed-nuts', name: 'Maple Glazed Nuts' },
      {
        '@type': 'ListItem',
        position: 2,
        item: { '@type': 'Recipe', url: 'https://cooking.example/recipe/42/cheese-straws', name: 'Cheese Straws' },
      },
    ],
  };
  const html = `<script type="application/ld+json">${JSON.stringify(ld)}</script>`;
  assert.deepEqual(recipeLinks(html, ARTICLE), [
    { url: 'https://cooking.example/recipes/maple-glazed-nuts', title: 'Maple Glazed Nuts' },
    { url: 'https://cooking.example/recipe/42/cheese-straws', title: 'Cheese Straws' },
  ]);
});

test("an ItemList of this page's slides: the recipe link its names hold, and how many items it lists", () => {
  const slide = (n: number, name: string, description = '') => ({
    '@type': 'ListItem',
    position: n,
    url: `${ARTICLE}#slide-${n}`,
    name,
    description,
  });
  const ld = {
    '@type': 'ItemList',
    numberOfItems: 30,
    itemListElement: [
      slide(1, '<p><a href="https://cooking.example/cooking/recipe-ideas/a2001/cheese-log-recipe/">Cheese Log</a></p>'),
      slide(
        2,
        'Pretzel Bites',
        'Salty and soft. Get the recipe from <a href="https://www.bakes.example/2023/11/soft-pretzel-bites/">Bakes</a>.',
      ),
      slide(3, 'Olives', 'No link here.'),
    ],
  };
  const r = readArticle(`<script type="application/ld+json">${JSON.stringify(ld)}</script>`, ARTICLE);
  assert.deepEqual(r.links, [
    { url: 'https://cooking.example/cooking/recipe-ideas/a2001/cheese-log-recipe/', title: 'Cheese Log' },
    { url: 'https://www.bakes.example/2023/11/soft-pretzel-bites/', title: 'Pretzel Bites' },
  ]);
  assert.equal(r.listed, 30, 'numberOfItems, more than the items given');
  assert.equal(readArticle(fixture, ARTICLE).listed, 2);
  assert.equal(readArticle('<p>No list</p>', ARTICLE).listed, null);
});

test("an article's next page: rel=next, or an obvious « page 2 » link on its own site; never a guess it does not link to", () => {
  assert.equal(
    nextPage('<link rel="next" href="/food/g12345678/party-bites/2/">', ARTICLE),
    'https://magazine.example/food/g12345678/party-bites/2/',
  );
  assert.equal(nextPage('<a class="more" rel="nofollow next" href="?page=2">More</a>', ARTICLE), ARTICLE + '?page=2');
  assert.equal(
    nextPage('<a href="https://magazine.example/food/g12345678/party-bites/?page=2&utm_source=x">2</a>', ARTICLE),
    ARTICLE + '?page=2',
  );
  assert.equal(
    nextPage('<a href="/food/g12345678/party-bites/?page=1">1</a><a href="/food/g12345678/party-bites/?page=3">3</a>', ARTICLE + '?page=2'),
    ARTICLE + '?page=3',
  );
  assert.equal(
    nextPage('<a href="https://other.example/best-dips/page/2/">Older</a>', 'https://blog.example/best-dips/'),
    null,
    'another site',
  );
  assert.equal(
    nextPage('<a href="https://blog.example/best-dips/page/3/">3</a>', 'https://blog.example/best-dips/page/2/'),
    'https://blog.example/best-dips/page/3/',
  );
  assert.equal(
    nextPage('<a href="https://blog.example/best-dips/page/2">2</a>', 'https://blog.example/best-dips'),
    'https://blog.example/best-dips/page/2',
  );
  // None: no next page linked, another site's, this page itself, a link in a script, a post's ?p= id.
  for (const html of [
    '<a href="/food/">Food</a>',
    '<link rel="next" href="https://other.example/2/">',
    `<link rel="next" href="${ARTICLE}#more">`,
    '<script>x = "<a href=\'?page=2\'>"</script>',
    '<a href="/?p=2">A post</a>',
  ])
    assert.equal(nextPage(html, ARTICLE), null, html);
  assert.equal(nextPage('<a href="/?p=3">Next</a>', 'https://blog.example/?p=2'), 'https://blog.example/?p=3', '?p= when the page has it');
});

test("the links a page showed in the browser, sent by the bookmarklet: filtered and named as an article's", () => {
  const lines = [
    `# 72 Party Bites`,
    'https://magazine.example/author/123/jane-doe/ Jane Doe',
    '# Cranberry Brie Bites',
    'https://cooking.example/cooking/recipe-ideas/a56610/cranberry-brie-bites-recipe/ Cooking Example',
    '# Soft Pretzels',
    'https://www.bakes.example/2023/11/soft-pretzel-bites/?utm_source=mag Get the recipe',
    'https://www.pinterest.com/pin/1-brie-recipe/ Pin it',
    '# Stuffed Mushrooms',
    'https://cooking.example/recipes/stuffed-mushrooms',
    'javascript:alert(1) Get the recipe',
    'not a line',
  ].join('\n');
  assert.deepEqual(sentLinks(lines, ARTICLE), [
    { url: 'https://cooking.example/cooking/recipe-ideas/a56610/cranberry-brie-bites-recipe/', title: 'Cranberry Brie Bites' },
    { url: 'https://www.bakes.example/2023/11/soft-pretzel-bites/', title: 'Soft Pretzels' },
    { url: 'https://cooking.example/recipes/stuffed-mushrooms', title: 'Stuffed Mushrooms' },
  ]);
});

test('the other recipes a recipe page leads to: named by their own link or card, never by its « Preparation » heading', () => {
  const page = 'https://journal.example/recettes/2026/galettes-inventees.php';
  const card = (slug: string, sup: string, name: string): string => `<li><article>
    <a class="visual" href="/recettes/2026/${slug}.php" title="${sup} ${name}"><div><picture><img src="x.jpg" alt="${name}"></picture></div></a>
    <a href="/recettes/2026/${slug}.php"><span><span>${sup}</span> <span>${name}</span></span><p>Un résumé inventé.</p><div>Publié le 3 mars</div></a></article></li>`;
  const html = `<h2>Galettes inventées</h2><h3>Ingrédients</h3><ul><li>1 œuf</li></ul><h3>Préparation</h3><ul><li>Cuire.</li></ul>
    <a href="${page}#haut">Cette recette</a><aside><ul>${card('soupe-aux-pois', 'Chronique', 'Une soupe toute simple')}</ul></aside>
    <h4>Articles similaires</h4><a href="/recettes/2026/tarte-aux-noix.php"><h5>Tarte aux noix</h5><p>Publié hier</p></a>
    <a href="/recettes/2026/pain-de-seigle.php"><span>Chronique Le pain de seigle</span><div>Publié hier</div></a>
    <a href="/recettes/2026/sans-nom-aucun.php"><i></i></a>`;
  assert.deepEqual(
    otherRecipes(html, page).map(l => [l.url.split('/').pop(), l.title]),
    [
      ['soupe-aux-pois.php', 'Une soupe toute simple'],
      ['tarte-aux-noix.php', 'Tarte aux noix'],
      ['pain-de-seigle.php', 'Chronique Le pain de seigle'],
      ['sans-nom-aucun.php', null],
    ],
  );
  // In a list of recipes too, that heading names nothing.
  assert.deepEqual(
    recipeLinks('<h3>Préparation</h3><a href="/recettes/soupe-aux-pois">Voir la recette</a>', page).map(l => l.title),
    [null],
  );
});

test('a recipe page, not a list of them', () => {
  for (const u of [
    'https://www.delish.example/cooking/recipe-ideas/a56610/cranberry-brie-bites-recipe/',
    'https://cooking.example/recipes/mini-crab-cakes',
    'https://recettes.example/recette/1234-tarte-au-sucre',
    'https://www.allrecipes.example/recipe/12345/sausage-balls/',
  ])
    assert.ok(isRecipeUrl(u), u);
  for (const u of [
    'https://cooking.example/recipes/',
    'https://cooking.example/recipe-ideas/',
    'https://cooking.example/best-recipes/',
    'https://cooking.example/holiday/g1713/holiday-party-appetizers/',
    'https://cooking.example/tag/brie-recipe/',
    'https://cooking.example/a1/christmas-cookie-recipes/',
    'https://www.pinterest.com/pin/123-brie-recipe/',
    'https://cooking.example/images/brie-recipe.jpg',
    'https://cooking.example/about/',
  ])
    assert.ok(!isRecipeUrl(u), u);
  // An address that does not say « recipe », under a link that does.
  assert.ok(!isRecipeUrl('https://www.bakes.example/2024/03/fig-goat-cheese-toasts/'));
  assert.ok(isRecipeUrl('https://www.bakes.example/2024/03/fig-goat-cheese-toasts/', true));
});

test('a recipe is known by its address without #fragment nor tracking', () => {
  assert.equal(
    sourceKey('https://cooking.example/r/brie-bites-recipe/?utm_source=x&utm_campaign=y#comments'),
    'https://cooking.example/r/brie-bites-recipe/',
  );
  assert.equal(sourceKey('https://cooking.example/r?id=42&fbclid=abc'), 'https://cooking.example/r?id=42');
  assert.equal(sourceKey('https://Cooking.Example/r/x'), 'https://cooking.example/r/x');
});

test('the same page: http or https, www or not, a last slash, tracking, the case of its escapes', () => {
  const known = samePage('http://www.recettes.example/recette/mousse-bailey%E2%80%99s-753.html');
  for (const u of [
    'https://recettes.example/recette/mousse-bailey’s-753.html',
    'https://www.recettes.example/recette/mousse-bailey%e2%80%99s-753.html/?utm_source=x#top',
  ])
    assert.equal(samePage(u), known, u);
  for (const u of [
    'https://recettes.example/recette/mousse-754.html',
    'https://other.example/recette/mousse-bailey%E2%80%99s-753.html',
    'https://recettes.example/recette/mousse-bailey%E2%80%99s-753.html?id=2',
  ])
    assert.notEqual(samePage(u), known, u);
});
