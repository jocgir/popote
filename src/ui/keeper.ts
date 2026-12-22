// Importing a Recipe Keeper export (#import): the zip is read here, in the page (src/ui/unzip.ts, and
// server/recipekeeper.ts for its recipes.html); nothing is sent before the person confirms. Then each recipe is created
// through the API like one written by hand, with its origin (recipekeeper:<id>), so importing the same export again
// skips the recipes already there (or updates those not edited since); its main photo is made lighter here and sent after it.
import type { Created, RecipeInput, SessionView } from '../../shared/api.ts';
import { keeperRecipes, type KeeperRecipe } from '../../server/recipekeeper.ts';
import { $, $$, app, esc } from './dom.ts';
import { api, upload } from './api.ts';
import { top, footer } from './layout.ts';
import { getSession, navLinks, loginUrl } from './session.ts';
import { zipEntries, zipRead, type ZipEntry } from './unzip.ts';
import { shrink } from './photo.ts';
import { h, tx } from './lang.ts';

/** Recipes sent at once: fast enough for a few hundred, gentle on the server. */
const PARALLEL = 3;

export async function viewImport(): Promise<void> {
  const s = await getSession();
  if (s === 'away') return;
  if (s === 'down' || !s.email) {
    const session = s === 'down' ? null : s;
    app.innerHTML =
      top(navLinks(session)) +
      `<main class="wrap narrow"><div class="card center"><h2>${h('edit.loginFirst')}</h2>
      ${session?.enabled && session.login ? `<a class="btn big mt" href="${esc(loginUrl(session))}">${h('home.login')}</a>` : ''}</div></main>${footer()}`;
    return;
  }
  document.title = `${tx('keeper.title')} · ${tx('layout.appName')}`;
  app.innerHTML =
    top(navLinks(s)) +
    `<main class="wrap narrow"><h1>${h('keeper.title')}</h1>
    <div class="card mt" id="step"><p>${h('keeper.hint')}</p>
      <label class="btn big mt" for="zip">${h('keeper.choose')}</label><input type="file" id="zip" accept=".zip,application/zip" hidden>
      <p class="err" id="err" role="alert"></p></div></main>${footer()}`;
  $<HTMLInputElement>('#zip').onchange = async e => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    $('#err').textContent = tx('keeper.reading');
    try {
      const entries = await zipEntries(file);
      const page = [...entries.values()].find(x => /(^|\/)recipes\.html$/i.test(x.name));
      if (!page) throw new Error('no recipes.html');
      const recipes = keeperRecipes(await (await zipRead(file, page)).text());
      if (!recipes.length) {
        $('#err').textContent = tx('keeper.empty');
        return;
      }
      // A photo's path is relative to recipes.html (images/…), whatever folder the zip puts them in.
      const folder = page.name.slice(0, page.name.length - 'recipes.html'.length);
      const photoOf = (r: KeeperRecipe): ZipEntry | undefined => r.photos.map(p => entries.get(folder + p)).find(Boolean);
      review(s, file, recipes, photoOf);
    } catch {
      $('#err').textContent = tx('keeper.notZip');
    }
  };
}

/** What the export holds, whom to share it with, and the go-ahead. */
function review(s: SessionView, file: File, recipes: KeeperRecipe[], photoOf: (r: KeeperRecipe) => ZipEntry | undefined): void {
  const n = recipes.length,
    photos = recipes.filter(photoOf).length;
  const groups = s.groups
    .map(
      g => `<label class="chk"><input type="checkbox" data-group="${esc(g.id)}" checked>
    <span>${esc(g.name)}<small>${h('edit.groupHint')}</small></span></label>`,
    )
    .join('');
  $('#step').innerHTML = `<h2>${h('keeper.found', { n, photos })}</h2>
    <details class="mt"><summary>${h('keeper.list')}</summary><ul class="titles">${recipes.map(r => `<li>${esc(r.title)}</li>`).join('')}</ul></details>
    <fieldset class="share"><legend>${h('edit.share')}</legend>
      ${groups || `<p class="hint">${h('edit.noGroups')}</p>`}
      <label class="chk"><input type="checkbox" id="public"><span>${h('edit.public')}<small>${h('edit.publicHint')}</small></span></label>
      <p class="hint">${h('edit.privateHint')}</p>
    </fieldset>
    <p class="hint">${h('keeper.again')}</p>
    <button class="btn big mt" id="go">${h('keeper.start', { n })}</button>`;
  $('#go').onclick = () =>
    run(file, recipes, photoOf, {
      public: $<HTMLInputElement>('#public').checked,
      readers: $$<HTMLInputElement>('[data-group]')
        .filter(c => c.checked)
        .map(c => ({ kind: 'group' as const, id: c.dataset.group as string })),
    });
}

async function run(
  file: File,
  recipes: KeeperRecipe[],
  photoOf: (r: KeeperRecipe) => ZipEntry | undefined,
  share: Pick<RecipeInput, 'public' | 'readers'>,
): Promise<void> {
  const n = recipes.length;
  $('#step').innerHTML =
    `<h2 id="prog">${h('keeper.progress', { done: 0, n })}</h2><progress id="bar" max="${n}" value="0"></progress><p class="hint">${h('keeper.keepOpen')}</p>`;
  let done = 0,
    added = 0,
    skipped = 0,
    refreshed = 0;
  const failed: string[] = [],
    noPhoto: string[] = [];
  const one = async (r: KeeperRecipe): Promise<void> => {
    const { keeperId, photos: _photos, rating: _rating, ...fields } = r;
    const body: RecipeInput = { ...fields, ...share, origin: 'recipekeeper:' + keeperId };
    try {
      const c = await api<Created>('POST', '/recipes', body);
      if (c.existing) {
        skipped++;
        if (c.refreshed) refreshed++;
        return;
      }
      added++;
      const p = photoOf(r);
      if (p) {
        try {
          await upload(`/recipes/${encodeURIComponent(c.id)}/photo`, await shrink(await zipRead(file, p)));
        } catch {
          noPhoto.push(r.title);
        }
      }
    } catch {
      failed.push(r.title);
    } finally {
      done++;
      $('#prog').textContent = tx('keeper.progress', { done, n });
      $<HTMLProgressElement>('#bar').value = done;
    }
  };
  const queue = [...recipes];
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (let r = queue.shift(); r; r = queue.shift()) await one(r);
    }),
  );
  $('#step').innerHTML = `<h2>${h('keeper.done', { added, skipped })}</h2>
    ${refreshed ? `<p class="hint">${h('keeper.refreshed', { n: refreshed })}</p>` : ''}
    ${failed.length ? `<p class="err">${h('keeper.failed', { titles: failed.join(', ') })}</p>` : ''}
    ${noPhoto.length ? `<p class="hint">${h('keeper.photosFailed', { titles: noPhoto.join(', ') })}</p>` : ''}
    <a class="btn big mt" href="#">${h('keeper.toBook')}</a>`;
}
