// When a recipe counts as open (src/ui/opened.ts), so that skimming through a list starts no translation. The little of a
// browser it needs is made up here.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const win = new EventTarget(),
  doc = Object.assign(new EventTarget(), { hidden: false });
Object.assign(globalThis, {
  document: doc,
  addEventListener: win.addEventListener.bind(win),
  removeEventListener: win.removeEventListener.bind(win),
});
const { DWELL, onceRead, notRead } = await import('../src/ui/opened.ts');
const show = hidden => {
  doc.hidden = hidden;
  doc.dispatchEvent(new Event('visibilitychange'));
};
let read = 0;
const count = () => read++;
beforeEach(t => {
  notRead();
  t.mock?.timers.reset();
  doc.hidden = false;
  read = 0;
});

test('a recipe left on screen is open, once', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  onceRead(count);
  t.mock.timers.tick(DWELL - 1);
  assert.equal(read, 0);
  t.mock.timers.tick(1);
  assert.equal(read, 1);
  show(true);
  show(false);
  t.mock.timers.tick(DWELL * 3);
  assert.equal(read, 1);
});

test('skimmed past, by the address or by the next recipe drawn: not open', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (let k = 0; k < 10; k++) {
    onceRead(count);
    t.mock.timers.tick(DWELL / 2);
    if (k % 2) win.dispatchEvent(new Event('hashchange'));
  }
  t.mock.timers.tick(DWELL * 3);
  assert.equal(read, 0);
});

test('a tab in the background does not count until it is in front', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  doc.hidden = true;
  onceRead(count);
  t.mock.timers.tick(DWELL * 3);
  assert.equal(read, 0);
  show(false);
  t.mock.timers.tick(DWELL / 2);
  show(true);
  t.mock.timers.tick(DWELL * 3);
  show(false);
  t.mock.timers.tick(DWELL - 1);
  assert.equal(read, 0, 'the time starts over');
  t.mock.timers.tick(1);
  assert.equal(read, 1);
});
