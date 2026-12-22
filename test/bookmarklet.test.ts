// The « Send to Popote » bookmarklet (shared/bookmarklet.ts), run on a made-up page (a few elements standing in for a
// browser's): what it sends, in the address's #fragment, and that server/links.ts reads it back. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookmarklet } from '../shared/bookmarklet.ts';
import { sentLinks } from '../server/links.ts';
import { sentRecipe } from '../server/extract.ts';

const PAGE = 'https://magazine.example/food/g1/party-bites/';

/** An element as the bookmarklet reads it: its tag, text, address, and whether it is in the site's menus. */
const el = (tagName: string, textContent: string, href = '', menu = false) => ({
  tagName,
  textContent,
  href,
  closest: () => (menu ? {} : null),
});

/** Runs the bookmarklet on these elements; the address it opens. */
function run(code: string, elements: ReturnType<typeof el>[]): string {
  assert.ok(code.startsWith('javascript:'));
  // No « % »: a javascript: address is decoded before it runs.
  assert.ok(!code.includes('%'));
  const location = { href: PAGE + '#slide-3' };
  new Function('document', 'location', code.slice('javascript:'.length))({ querySelectorAll: () => elements }, location);
  return location.href;
}

test('the bookmarklet sends the headings and links of the page as shown, in the #fragment, for the page to read', () => {
  const opened = run(bookmarklet('https://popote.example'), [
    el('A', 'Food', 'https://magazine.example/food/', true),
    el('H1', '  72 Party\n Bites '),
    el('H2', 'Cranberry Brie Bites'),
    el('A', 'Get the recipe', 'https://cooking.example/recipes/cranberry-brie-bites#top'),
    el('A', 'Get the recipe', 'https://cooking.example/recipes/cranberry-brie-bites'),
    el('A', 'Next slide', PAGE + '#slide-4'),
    el('A', 'Mail us', 'mailto:hello@magazine.example'),
    el('H2', 'Stuffed Mushrooms'),
    el('H3', 'Stuffed Mushrooms, the recipe'),
    el('A', 'Get the recipe', 'https://cooking.example/recipes/stuffed-mushrooms'),
  ]);
  assert.ok(opened.startsWith('https://popote.example/#bulk&page='), opened);
  const q = new URLSearchParams(new URL(opened).hash.slice(1));
  assert.equal(q.get('page'), PAGE);
  // A heading followed by another is dropped: only the last before a link names it. A link is sent once.
  assert.equal(
    q.get('lines'),
    [
      '# Cranberry Brie Bites',
      'https://cooking.example/recipes/cranberry-brie-bites Get the recipe',
      '# Stuffed Mushrooms, the recipe',
      'https://cooking.example/recipes/stuffed-mushrooms Get the recipe',
    ].join('\n'),
  );
  assert.deepEqual(sentLinks(q.get('lines')!, q.get('page')!), [
    { url: 'https://cooking.example/recipes/cranberry-brie-bites', title: 'Cranberry Brie Bites' },
    { url: 'https://cooking.example/recipes/stuffed-mushrooms', title: 'Stuffed Mushrooms, the recipe' },
  ]);
});

test('the bookmarklet keeps its address under 60,000 characters on a huge page', () => {
  const many = Array.from({ length: 3000 }, (_, i) =>
    el('A', `Recipe number ${i}`, `https://cooking.example/recipes/dish-${i}-with-a-long-name`),
  );
  const opened = run(bookmarklet('https://popote.example'), many);
  const lines = new URLSearchParams(new URL(opened).hash.slice(1)).get('lines')!;
  assert.ok(encodeURIComponent(lines).length <= 60000);
  assert.ok(lines.startsWith('https://cooking.example/recipes/dish-0-with-a-long-name Recipe number 0\n'), 'the first ones kept');
});

/** Runs the bookmarklet on a page with these JSON-LD blocks and this text (tag, text). */
function runRecipe(ld: unknown[], text: [string, string][]): string {
  const at = { href: 'https://recettes.example/crepes#haut' };
  const find = (q: string) =>
    q.startsWith('script')
      ? ld.map(x => ({ textContent: typeof x === 'string' ? x : JSON.stringify(x) }))
      : q.startsWith('meta')
        ? q.includes('og:image')
          ? [{ content: 'https://img.example/crepes.jpg' }]
          : []
        : text
            .filter(([t]) =>
              q
                .toUpperCase()
                .split(',')
                .some(x => x === t || x === t + '[HREF]'),
            )
            .map(([tagName, textContent]) => ({
              tagName,
              textContent,
              href: 'https://recettes.example/recette/1-tarte-au-sucre',
              closest: () => null,
              querySelector: () => null,
              parentElement: null,
            }));
  const code = bookmarklet('https://popote.example');
  new Function('document', 'location', code.slice('javascript:'.length))({ querySelectorAll: find, documentElement: { lang: 'fr' } }, at);
  return at.href;
}
const sentOf = (opened: string) => new URLSearchParams(new URL(opened).hash.slice(1));
const CREPES = {
  '@type': 'Recipe',
  name: 'Crêpes à 100 %',
  image: '/crepes.jpg',
  recipeYield: '4',
  recipeIngredient: ['2 œufs'],
  recipeInstructions: [{ '@type': 'HowToStep', text: 'Cuire.' }],
  review: 'x'.repeat(70000),
};

test('on a recipe page, the bookmarklet sends the recipe itself, and the page’s text only when the recipe lacks some', () => {
  const full = sentOf(runRecipe(['{ broken', { '@graph': [{ '@type': 'WebPage' }, CREPES] }], [['P', 'Bonjour']]));
  assert.ok(full.has('send'));
  assert.equal(full.get('page'), 'https://recettes.example/crepes');
  assert.ok(!('text' in JSON.parse(full.get('recipe')!)));
  assert.ok(!full.get('recipe')!.includes('xxx'), 'only what a recipe holds');
  const r = sentRecipe(full.get('recipe')!, full.get('page')!);
  assert.deepEqual(
    [r?.title, r?.ingredients, r?.steps, r?.photoUrl],
    ['Crêpes à 100 %', ['2 œufs'], ['Cuire.'], 'https://recettes.example/crepes.jpg'],
  );

  const hollow = sentOf(
    runRecipe(
      [{ ...CREPES, recipeIngredient: [], recipeInstructions: '' }],
      [
        ['H1', 'Crêpes'],
        ['H4', 'Ingrédients'],
        ['H6', 'Pâte :'],
        ['LI', ' 6 \n oeufs '],
        ['H4', 'Préparation'],
        ['P', 'Cuire.'],
        ['H6', 'Catégories'],
        ['LI', 'Desserts'],
      ],
    ),
  );
  const h = sentRecipe(hollow.get('recipe')!, hollow.get('page')!);
  assert.deepEqual([h?.ingredients, h?.steps], [['Pâte :', '6 oeufs'], ['Cuire.']]);
});

test('several recipes on a page: an article, whose links are sent as before; a huge recipe page stays under 60,000 characters', () => {
  const article = sentOf(
    runRecipe(
      [CREPES, { ...CREPES, name: 'Tarte' }],
      [
        ['H2', 'Tarte au sucre'],
        ['A', 'Voir la recette'],
      ],
    ),
  );
  assert.ok(article.has('bulk'));
  assert.deepEqual(
    sentLinks(article.get('lines')!, article.get('page')!).map(l => l.title),
    ['Tarte au sucre'],
  );
  const huge = runRecipe(
    [{ ...CREPES, recipeInstructions: '' }],
    Array.from({ length: 500 }, (_, i) => ['P', `${i} ` + 'é'.repeat(900)]),
  );
  assert.ok(encodeURIComponent(sentOf(huge).get('recipe')!).length <= 60000);
  assert.ok(sentRecipe(sentOf(huge).get('recipe')!, 'https://x.example'));
});
