// The « Send to Popote » bookmarklet (shared/bookmarklet.ts), run on a made-up page (a few elements standing in for a
// browser's): what it sends, in the address's #fragment, and that server/links.ts reads it back. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookmarklet } from '../shared/bookmarklet.ts';
import { sentLinks } from '../server/links.ts';

const PAGE = 'https://magazine.example/food/g1/party-bites/';

/** An element as the bookmarklet reads it: its tag, text, address, and whether it is in the site's menus. */
const el = (tagName: string, textContent: string, href = '', menu = false) => ({ tagName, textContent, href, closest: () => (menu ? {} : null) });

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
    el('A', 'Get the recipe', 'https://cooking.example/recipes/stuffed-mushrooms')
  ]);
  assert.ok(opened.startsWith('https://popote.example/#bulk&page='), opened);
  const q = new URLSearchParams(new URL(opened).hash.slice(1));
  assert.equal(q.get('page'), PAGE);
  // A heading followed by another is dropped: only the last before a link names it. A link is sent once.
  assert.equal(q.get('lines'), ['# Cranberry Brie Bites', 'https://cooking.example/recipes/cranberry-brie-bites Get the recipe',
    '# Stuffed Mushrooms, the recipe', 'https://cooking.example/recipes/stuffed-mushrooms Get the recipe'].join('\n'));
  assert.deepEqual(sentLinks(q.get('lines')!, q.get('page')!), [
    { url: 'https://cooking.example/recipes/cranberry-brie-bites', title: 'Cranberry Brie Bites' },
    { url: 'https://cooking.example/recipes/stuffed-mushrooms', title: 'Stuffed Mushrooms, the recipe' }
  ]);
});

test('the bookmarklet keeps its address under 60,000 characters on a huge page', () => {
  const many = Array.from({ length: 3000 }, (_, i) => el('A', `Recipe number ${i}`, `https://cooking.example/recipes/dish-${i}-with-a-long-name`));
  const opened = run(bookmarklet('https://popote.example'), many);
  const lines = new URLSearchParams(new URL(opened).hash.slice(1)).get('lines')!;
  assert.ok(encodeURIComponent(lines).length <= 60000);
  assert.ok(lines.startsWith('https://cooking.example/recipes/dish-0-with-a-long-name Recipe number 0\n'), 'the first ones kept');
});
