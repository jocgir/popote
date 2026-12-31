// Where a dragged item lands (src/ui/drag.ts), without a browser: rows of any height, one under the other, and a grid.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// What dom.ts and lang.ts look for when they are loaded.
globalThis.document = { querySelector: () => null, cookie: '', documentElement: {} };
const { landing, grip } = await import('../src/ui/drag.ts');

const GAP = 6;
/** Rows of these heights, one under the other. */
const column = heights => {
  let top = 100;
  return heights.map(h => {
    const s = { left: 10, right: 300, top, bottom: top + h };
    top += h + GAP;
    return s;
  });
};
const moved = (list, from, to) => {
  const l = [...list];
  l.splice(to, 0, ...l.splice(from, 1));
  return l;
};

test('a row goes from one end to the other, even past the end of the list', () => {
  const s = column([80, 34, 120, 34, 80]);
  assert.equal(landing(s, 0, 20, s[4].bottom - 5), 4);
  assert.equal(landing(s, 0, 20, 5000), 4);
  assert.equal(landing(s, 4, 20, s[0].top + 5), 0);
  assert.equal(landing(s, 4, 20, -50), 0);
});

test('a row stays while the pointer is on it', () => {
  const s = column([80, 34, 120]);
  for (let y = s[1].top; y <= s[1].bottom; y++) assert.equal(landing(s, 1, 20, y), 1);
});

test('once moved, a row stays under a pointer that does not move, whatever the heights', () => {
  const heights = [34, 120, 80, 34, 34, 160, 80];
  for (let from = 0; from < heights.length; from++)
    for (let y = 60; y < 900; y += 3) {
      const to = landing(column(heights), from, 20, y);
      assert.equal(landing(column(moved(heights, from, to)), to, 20, y), to, `row ${from}, y ${y}`);
    }
});

test('in a grid, the nearest place, on another line too', () => {
  const s = [0, 1, 2, 3, 4].map(i => ({
    left: (i % 3) * 132,
    right: (i % 3) * 132 + 120,
    top: Math.floor(i / 3) * 150,
    bottom: Math.floor(i / 3) * 150 + 138,
  }));
  assert.equal(landing(s, 0, 60, 69), 0);
  assert.equal(landing(s, 0, 320, 80), 2);
  assert.equal(landing(s, 0, 190, 210), 4);
  assert.equal(landing(s, 4, 10, 10), 0);
});

test('the handle is a button whose name is safe', () => {
  assert.match(grip('Move: "salt" <b>'), /^<button type="button" class="grip" aria-label="Move: &quot;salt&quot; &lt;b&gt;"/);
});
