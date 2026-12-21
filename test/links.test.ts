// Finding the recipes of an article that lists them (server/links.ts), from a made-up roundup page (no network), and
// the address an imported recipe is known by, which tells an import already done.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isRecipeUrl, recipeLinks, sourceKey } from '../server/links.ts';

const ARTICLE = 'https://magazine.example/food/g12345678/party-bites/';
const fixture = readFileSync(new URL('./fixtures/roundup.html', import.meta.url), 'utf8');

test("a roundup's recipe links, each once, in order, named by their heading", () => {
  assert.deepEqual(recipeLinks(fixture, ARTICLE), [
    { url: 'https://cooking.example/cooking/recipe-ideas/a1001/tiny-crab-cakes-recipe/', title: 'Tiny Crab Cakes' },
    { url: 'https://www.bakes.example/2024/03/fig-goat-cheese-toasts/', title: 'Fig & Goat Cheese Toasts' },
    { url: 'https://recettes.example/recette/4321-bouchees-au-brie', title: 'Brie Bites' },
    { url: 'https://cooking.example/recipes/hot-spinach-dip', title: 'Spinach Dip' }
  ]);
});

test('a page without recipe links finds none', () => {
  assert.deepEqual(recipeLinks('<html><body><a href="/about/">About</a><a href="https://cooking.example/recipes/">Recipes</a></body></html>', ARTICLE), []);
});

test('an ItemList of other pages gives their addresses and names', () => {
  const ld = { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: [
    { '@type': 'ListItem', position: 1, url: 'https://cooking.example/recipes/maple-glazed-nuts', name: 'Maple Glazed Nuts' },
    { '@type': 'ListItem', position: 2, item: { '@type': 'Recipe', url: 'https://cooking.example/recipe/42/cheese-straws', name: 'Cheese Straws' } }
  ] };
  const html = `<script type="application/ld+json">${JSON.stringify(ld)}</script>`;
  assert.deepEqual(recipeLinks(html, ARTICLE), [
    { url: 'https://cooking.example/recipes/maple-glazed-nuts', title: 'Maple Glazed Nuts' },
    { url: 'https://cooking.example/recipe/42/cheese-straws', title: 'Cheese Straws' }
  ]);
});

test('a recipe page, not a list of them', () => {
  for (const u of ['https://www.delish.example/cooking/recipe-ideas/a56610/cranberry-brie-bites-recipe/', 'https://cooking.example/recipes/mini-crab-cakes',
    'https://recettes.example/recette/1234-tarte-au-sucre', 'https://www.allrecipes.example/recipe/12345/sausage-balls/']) assert.ok(isRecipeUrl(u), u);
  for (const u of ['https://cooking.example/recipes/', 'https://cooking.example/recipe-ideas/', 'https://cooking.example/best-recipes/',
    'https://cooking.example/holiday/g1713/holiday-party-appetizers/', 'https://cooking.example/tag/brie-recipe/', 'https://cooking.example/a1/christmas-cookie-recipes/',
    'https://www.pinterest.com/pin/123-brie-recipe/', 'https://cooking.example/images/brie-recipe.jpg', 'https://cooking.example/about/']) assert.ok(!isRecipeUrl(u), u);
  // An address that does not say « recipe », under a link that does.
  assert.ok(!isRecipeUrl('https://www.bakes.example/2024/03/fig-goat-cheese-toasts/'));
  assert.ok(isRecipeUrl('https://www.bakes.example/2024/03/fig-goat-cheese-toasts/', true));
});

test('a recipe is known by its address without #fragment nor tracking', () => {
  assert.equal(sourceKey('https://cooking.example/r/brie-bites-recipe/?utm_source=x&utm_campaign=y#comments'), 'https://cooking.example/r/brie-bites-recipe/');
  assert.equal(sourceKey('https://cooking.example/r?id=42&fbclid=abc'), 'https://cooking.example/r?id=42');
  assert.equal(sourceKey('https://Cooking.Example/r/x'), 'https://cooking.example/r/x');
});
