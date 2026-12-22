// Languages: the catalogs (locales/), the app's name in each language, and the formats. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, TYPE, type MessageFormatElement } from '@formatjs/icu-messageformat-parser';
import { checkCatalogs } from 'descaps-common/i18n/check';
import { createI18n, LANGS, type Params } from 'descaps-common/i18n';
import { CATALOGS as SERVER_CATALOGS, t } from '../server/i18n.ts';
import { UI_CATALOGS, uiText } from './catalogs.ts';

test('the server and UI catalogs are complete and consistent in every language', () => {
  assert.deepEqual(checkCatalogs(SERVER_CATALOGS), []);
  assert.deepEqual(checkCatalogs(UI_CATALOGS), []);
});

/** The arguments of a message, by name, with a value that formats: a number (plurals, select's other), a tag function. */
function sample(text: string, into: Record<string, unknown> = {}): Record<string, unknown> {
  const walk = (els: MessageFormatElement[]): void => {
    for (const el of els) {
      if (el.type === TYPE.tag) {
        into[el.value] = (chunks: string[]) => chunks.join('');
        walk(el.children);
      } else if (el.type === TYPE.plural || el.type === TYPE.select) {
        into[el.value] = 2;
        for (const o of Object.values(el.options)) walk(o.value);
      } else if (el.type !== TYPE.literal && el.type !== TYPE.pound) into[el.value] = 2;
    }
  };
  walk(parse(text));
  return into;
}
test('every message formats in every language (no argument left, no stray ICU quote)', () => {
  for (const catalogs of [SERVER_CATALOGS, UI_CATALOGS] as Record<string, Record<string, string>>[]) {
    const i18n = createI18n(catalogs as never);
    for (const [key, text] of Object.entries(catalogs.fr)) {
      const params = sample(text) as Params;
      for (const lang of LANGS) {
        const out = i18n.t(lang, key as never, params);
        assert.ok(!/[{}]/.test(out), `${lang} ${key}: ${out}`);
        assert.ok(!/<\/?b>/.test(out), `${lang} ${key}: tags are rendered`);
      }
    }
  }
});

test('the app is Popote in French and Pie in every other language', () => {
  for (const lang of LANGS) {
    const name = lang === 'fr' ? 'Popote' : 'Pie';
    assert.equal(uiText(lang)('layout.appName'), name, lang);
    const other = lang === 'fr' ? 'Pie' : 'Popote';
    for (const [key, text] of Object.entries(UI_CATALOGS[lang]))
      assert.ok(!new RegExp(`\\b${other}\\b`).test(text), `${lang} ${key} names ${other}`);
  }
});

test('params are replaced, counts pick the right form', () => {
  assert.match(t('fr', 'recipe.tooMany', { max: 3000 }), /^Vous avez atteint la limite de 3\s000 recettes\.$/);
  assert.equal(t('en', 'import.unreachable', { status: 0 }), 'The page could not be read.');
  assert.equal(t('en', 'import.unreachable', { status: 403 }), 'The page could not be read (error 403).');
  const fr = uiText('fr'),
    en = uiText('en');
  assert.equal(fr('recipe.servingsUnit', { n: 1 }), 'portion');
  assert.equal(fr('recipe.servingsUnit', { n: 4 }), 'portions');
  assert.equal(en('recipe.servingsUnit', { n: 1 }), 'serving');
  assert.equal(fr('common.hours', { h: 1, m: 0 }), '1 h');
  assert.equal(fr('common.hours', { h: 1, m: 5 }), '1 h 5 min');
  assert.equal(en('common.hours', { h: 2, m: 15 }), '2 h 15 min');
});
