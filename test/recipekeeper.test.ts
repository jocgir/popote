// Reading a Recipe Keeper export (server/recipekeeper.ts), on made-up recipes written the way the app exports them.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keeperRecipes, headingOf, mergeTag } from '../server/recipekeeper.ts';

const recipe = (o: {
  id: string;
  name: string;
  course?: string;
  cats?: string[];
  source?: string;
  yield?: string;
  prep?: string;
  cook?: string;
  ing?: string[];
  dir?: string[];
  notes?: string[];
  photos?: number;
  rating?: number;
}) => `
    <div class="recipe-details">
        <meta content="${o.id}" itemprop="recipeId">
        <meta content="${o.rating ?? 0}" itemprop="recipeRating">
        <table><tr><td>${o.photos ? `<img src="images/${o.id}_0.jpg" class="recipe-photo"/>` : ''}</td>
                <td style="vertical-align:top">
                    <h2 itemprop="name">${o.name}</h2>
                    <div>Plats: <span itemprop="recipeCourse">${o.course ?? ''}</span></div>
                    <div>Cat&#233;gories: <span>${(o.cats || []).join(', ')}</span>
                        ${(o.cats || []).map(c => `<meta content="${c}" itemprop="recipeCategory">`).join('\n')}</div>
                    <div>Source: <span itemprop="recipeSource">${o.source ?? ''}</span></div>
                    <div>Taille de portion: <span itemprop="recipeYield">${o.yield ?? ''}</span></div>
                    <div>Temps de pr&#233;paration: <span></span><meta content="${o.prep ?? 'PT0S'}" itemprop="prepTime"></div>
                    <div>Temps de cuisson: <span></span><meta content="${o.cook ?? 'PT0S'}" itemprop="cookTime"></div>
                </td></tr>
            <tr><td><div class="recipe-ingredients" itemprop="recipeIngredients">${(o.ing || []).map(l => `<p>${l}</p>`).join('\n')}</div></td>
                <td><div itemprop="recipeDirections">${(o.dir || []).map(l => `<p>${l}</p>`).join('\n')}</div></td></tr>
        </table>
        <div class="recipe-notes" itemprop="recipeNotes">${(o.notes || []).map(l => `<p>${l}</p>`).join('\n')}</div>
        ${o.photos ? `<h3>Photos</h3>${Array.from({ length: o.photos }, (_, i) => `<div class="recipe-photos-div"><img src="images/${o.id}_${i}.jpg" class="recipe-photos" itemprop=photo${i} /></div>`).join('')}` : ''}
        <hr />
    </div>`;
const page = (...blocks: string[]) =>
  `<!DOCTYPE html><html><head><style>.recipe-details h2 {color: #d24400}</style></head><body>${blocks.join('\n')}</body></html>`;

test('a full recipe: times, yield, sections, numbered steps, notes, a linked source, tags and photos', () => {
  const [r] = keeperRecipes(
    page(
      recipe({
        id: 'aaa-1',
        name: 'Tarte &#224; l&#39;&#233;rable',
        course: 'Dessert',
        cats: ['Tarte', '&#201;rable'],
        yield: '8',
        source: '<a href="https://recettes.example/tarte">https://recettes.example/tarte</a>',
        prep: 'PT20M',
        cook: 'PT1H5M',
        ing: ['1 abaisse', '', 'GARNITURE', '1 tasse de sirop d&#39;&#233;rable', 'Glaçage :', '2 c. &#224; soupe de beurre'],
        dir: ['', '1. Pr&#233;chauffer le four.', '', '2) Cuire 45 minutes.'],
        notes: ['Meilleure le lendemain.', 'Se cong&#232;le.'],
        photos: 2,
        rating: 5,
      }),
    ),
  );
  assert.equal(r.keeperId, 'aaa-1');
  assert.equal(r.title, "Tarte à l'érable");
  assert.equal(r.servings, 8);
  assert.equal(r.yield, null);
  assert.equal(r.prep, 20);
  assert.equal(r.cook, 65);
  assert.deepEqual(r.ingredients, ['1 abaisse', 'Garniture:', "1 tasse de sirop d'érable", 'Glaçage :', '2 c. à soupe de beurre']);
  assert.deepEqual(r.steps, ['Préchauffer le four.', 'Cuire 45 minutes.']);
  assert.equal(r.notes, 'Meilleure le lendemain.\nSe congèle.');
  assert.equal(r.source, null);
  assert.equal(r.sourceUrl, 'https://recettes.example/tarte');
  assert.deepEqual(r.tags, ['desserts', 'tartes', 'érable']);
  assert.deepEqual(r.photos, ['images/aaa-1_0.jpg', 'images/aaa-1_1.jpg']);
  assert.equal(r.rating, 5);
});

test('a bare recipe: a text source, a yield with words, no times, no photo; one without a name is skipped', () => {
  const list = keeperRecipes(
    page(
      recipe({ id: 'bbb-2', name: 'Biscuits', source: 'Vieille carte de Mamie', yield: '4 douzaines', ing: ['2 tasses de farine'] }),
      recipe({ id: 'ccc-3', name: '' }),
    ),
  );
  assert.equal(list.length, 1);
  const [r] = list;
  assert.equal(r.source, 'Vieille carte de Mamie');
  assert.equal(r.sourceUrl, null);
  assert.equal(r.servings, 4);
  assert.equal(r.yield, '4 douzaines');
  assert.equal(r.prep, null);
  assert.equal(r.cook, null);
  assert.deepEqual(r.tags, []);
  assert.deepEqual(r.photos, []);
  assert.equal(r.notes, null);
});

test('headings and merged tags', () => {
  assert.equal(headingOf('TO FINISH'), 'To finish:');
  assert.equal(headingOf('SAUCE À L’ÉRABLE'), 'Sauce à l’érable:');
  assert.equal(headingOf('2 TASSES'), '2 TASSES');
  assert.equal(headingOf('Sel'), 'Sel');
  assert.equal(headingOf('OK'), 'OK');
  assert.equal(mergeTag('Plat principal'), 'plats principaux');
  assert.equal(mergeTag('Petit-déjeuner'), 'déjeuners');
  assert.equal(mergeTag('Chocolat'), 'chocolat');
});

test('blank lines group the ingredients, and « ou » stays a choice, not a heading', () => {
  const [r] = keeperRecipes(
    page(
      recipe({
        id: 'p',
        name: 'Punch',
        ing: ['2 tasses de jus', '', '4 tasses de limonade', 'OU', '3 tasses d&#39;eau', '', 'optionnel:', 'Cerises', ''],
      }),
    ),
  );
  assert.deepEqual(r.ingredients, ['2 tasses de jus', '', '4 tasses de limonade', 'OU', "3 tasses d'eau", 'optionnel:', 'Cerises']);
});
