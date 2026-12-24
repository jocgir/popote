// The address in what is shared or pasted (shared/address.ts), and the help for the device in hand (src/ui/device.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressIn, importAddress, importHash, sharedHash } from '../shared/address.ts';

test('the address in a shared text', () => {
  const at = 'https://example.com/recettes/soupe?a=1&b=2';
  for (const text of [
    at,
    `  ${at}\n`,
    `Soupe aux pois ${at}`,
    `Regarde « ${at} »!`,
    `Soupe : ${at}.`,
    `(${at})`,
    `${at}\nhttps://other.example/x`,
  ])
    assert.equal(addressIn(text), at, text);
  assert.equal(addressIn('see https://example.com/pie_(dish).'), 'https://example.com/pie_(dish)');
  assert.equal(addressIn('www.example.com/soupe'), 'https://www.example.com/soupe');
  for (const none of [
    '',
    null,
    undefined,
    'Soupe aux pois',
    'Un peu. Beaucoup.',
    'javascript:alert(1)',
    'https://',
    'http://localhost/x',
    '2.5',
  ])
    assert.equal(addressIn(none), null, String(none));
});

test('the address that imports a page', () => {
  const at = 'https://example.com/a+b?q=x&y=é#top';
  assert.equal(importAddress('#' + importHash(at)), at);
  assert.equal(importAddress('#import&url=https%3A%2F%2Fexample.com%2Fa+b'), 'https://example.com/a+b');
  assert.equal(importAddress('#import&url=' + encodeURIComponent(`Soupe ${'https://example.com/soupe'}`)), 'https://example.com/soupe');
  assert.equal(importAddress('#import&url=rien'), null);
  assert.equal(importAddress('#import&url='), null);
  assert.equal(importAddress('#import'), undefined, 'the Recipe Keeper import');
});

test('the import survives signing in: the hash is kept whole in back=…', () => {
  const at = 'https://example.com/soupe?a=1&b=2',
    signin = '#signin&back=' + encodeURIComponent(importHash(at));
  assert.equal(importAddress('#' + new URLSearchParams(signin.slice(1)).get('back')), at);
});

test('what the share menu sends: the address, from url or from text', () => {
  const to = 'import&url=https%3A%2F%2Fexample.com%2Fsoupe';
  assert.equal(sharedHash('?share_url=https%3A%2F%2Fexample.com%2Fsoupe&share_title=Soupe'), to);
  assert.equal(sharedHash('?share_title=Soupe&share_text=Une+soupe+https%3A%2F%2Fexample.com%2Fsoupe&share_url='), to);
  assert.equal(sharedHash('?share_text=rien'), 'import&url=');
  assert.equal(sharedHash(''), null);
  assert.equal(sharedHash('?v=1'), null);
});
