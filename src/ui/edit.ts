// Writing a recipe (#new, #edit=…, #import&url=… to import that page at once): importing it from a web page first if one likes, its photos
// (src/ui/photoedit.ts), its fields, and, for its owner, whom it is shared with (groups, families, people; everyone when public;
// or nobody) and who may also edit it. One of its editors changes its content only.
import type { Created, ImportedRecipe, Recipe, RecipeInput, SessionView, ShareGroup } from '../../shared/api.ts';
import { LIMITS } from '../../shared/recipe.ts';
import { addressIn } from '../../shared/address.ts';
import { photoEditor } from './photoedit.ts';
import { $, app, esc, toast, val } from './dom.ts';
import { api, ApiError } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { getSession, navLinks, loginUrl } from './session.ts';
import { go } from './nav.ts';
import { watchUnsaved } from './unsaved.ts';
import { h, tx, lang as uiLang } from './lang.ts';
import { loadTags, namedTags } from './tags.ts';
import { ruledTags } from '../../shared/tagrules.ts';
import { tagPicker } from './tagpicker.ts';
import { importLinks } from './importlinks.ts';
import { fromText, leadsTo, othersLink } from './fromtext.ts';
import { bindPaste, pasteButton } from './paste.ts';
import { shareHelp } from './sharehelp.ts';
import { bindSimilar, looksLike, similarButtons } from './similar.ts';
import { bindSendHelp, browserMay, sendHelp } from './sendhelp.ts';
import { ingredientEditor } from './ingredients.ts';
import { shareFields, wirePickers, pickerValue } from './share.ts';
import { LANGS, LANG_NAMES, isLang, langOf, locale, type Lang } from 'descaps-common';

const field = (id: string, label: string, input: string, hint = ''): string =>
  `<label class="f" for="${id}">${label}</label>${input}${hint ? `<p class="hint">${hint}</p>` : ''}`;
const text = (id: string, value: string | number | null | undefined, max: number, extra = ''): string =>
  `<input type="text" id="${id}" maxlength="${max}" value="${esc(value ?? '')}" ${extra}>`;

/** A recipe the bookmarklet sent, for the next new recipe's form. */
let sent: ImportedRecipe | null = null;
/** Opens the editor filled with a recipe read elsewhere, to check before saving; no way back to the page it came by. */
export function editSent(d: ImportedRecipe): void {
  sent = d;
  location.replace('#new');
}

/** `address`: a page to import at once into a new recipe; null when what was shared holds no address. */
export async function viewEdit(id: string | null, address?: string | null): Promise<void> {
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
  let r: Partial<Recipe> = { readers: [], editors: [], public: false, author: s.name || '', mine: true };
  if (id) {
    // The original, never a translation: the editor changes what the recipe says.
    try {
      r = await api<Recipe>('GET', '/recipes/' + encodeURIComponent(id) + '?v=original');
    } catch (e) {
      fatal((e as Error).message, navLinks(s));
      return;
    }
    if (!r.canEdit) {
      fatal(tx('edit.notYours'), navLinks(s));
      return;
    }
  }
  // The owner's groups, with their families and people, for the sharing pickers; an editor does not choose them.
  let options: ShareGroup[] = [];
  if (r.mine && s.groups.length) {
    try {
      options = await api<ShareGroup[]>('GET', '/share-options');
    } catch (e) {
      fatal((e as Error).message, navLinks(s));
      return;
    }
  }
  // The categories to choose from, as they are now (another tab may have added some).
  await loadTags(true);
  document.title = `${tx(id ? 'edit.titleEdit' : 'edit.titleNew')} · ${tx('layout.appName')}`;
  draw(s, id, r, options, address);
}

function draw(s: SessionView, id: string | null, r: Partial<Recipe>, options: ShareGroup[], address?: string | null): void {
  const recipeLang: Lang = r.lang ?? (isLang(s.lang) ? s.lang : langOf(uiLang()));
  const owner = !!r.mine;
  app.innerHTML =
    top(navLinks(s)) +
    `<main class="wrap narrow"><h1>${h(id ? 'edit.titleEdit' : 'edit.titleNew')}</h1>
    ${owner ? '' : `<p class="hint">${h('edit.asEditor', { author: r.author || '' })}</p>`}
    ${
      id
        ? ''
        : `<div class="card mt imp"><h2>${h('edit.import')}</h2><p>${pasteButton()}</p><p class="hint">${h('edit.importHint')}</p>
      <form class="copy mt" id="impForm"><input type="text" inputmode="url" id="impUrl" placeholder="https://…" aria-label="${h('edit.importUrl')}" autocapitalize="off" autocomplete="off" spellcheck="false" required>
      <button class="btn" id="impBtn">${h('edit.importButton')}</button></form><p class="err" id="impErr" role="alert"></p><div id="impHelp"></div>
      ${shareHelp()}
      <p class="hint">${importLinks()}</p></div>`
    }
    <div id="fromText" role="status"></div>
    <form class="card mt" id="form" novalidate>
      ${field('title', h('edit.title'), text('title', r.title, LIMITS.title, 'required autocomplete="off"'))}
      ${field('summary', h('edit.summary'), `<textarea id="summary" maxlength="${LIMITS.summary}" rows="2">${esc(r.summary ?? '')}</textarea>`)}
      <label class="f">${h('edit.photo')}</label>
      <div id="photos"></div>
      <div class="cols">
        <div>${field('servings', h('edit.servings'), `<input type="text" inputmode="decimal" id="servings" value="${esc(r.servings ?? '')}">`, h('edit.servingsHint'))}</div>
        <div>${field('yield', h('edit.yield'), text('yield', r.yield, LIMITS.yield), h('edit.yieldHint'))}</div>
        <div>${field('prep', h('edit.prep'), `<input type="text" inputmode="numeric" id="prep" value="${esc(r.prep ?? '')}">`)}</div>
        <div>${field('cook', h('edit.cook'), `<input type="text" inputmode="numeric" id="cook" value="${esc(r.cook ?? '')}">`)}</div>
      </div>
      ${field('lang', h('edit.lang'), `<select id="lang">${LANGS.map(l => `<option value="${l}" lang="${locale(l)}" ${l === recipeLang ? 'selected' : ''}>${esc(LANG_NAMES[l])}</option>`).join('')}</select>`, h('edit.langHint'))}
      <label class="f">${h('edit.ingredients')}</label>
      <div class="ied" id="ingredients"></div>
      <div class="iadd"><button type="button" class="btn ghost sm" data-add="item">${h('edit.addIngredient')}</button>
        <button type="button" class="btn ghost sm" data-add="heading">${h('edit.addHeading')}</button>
        <button type="button" class="btn ghost sm" data-add="gap">${h('edit.addGroup')}</button>
        <button type="button" class="btn ghost sm" data-add="or">${h('edit.addOr')}</button></div>
      <details class="ipaste"><summary>${h('edit.paste')}</summary><p class="hint">${h('edit.pasteHint')}</p>
        <textarea id="pasteText" rows="6"></textarea><button type="button" class="btn sm" id="pasteAdd">${h('edit.pasteAdd')}</button></details>
      <p class="hint">${h('edit.ingredientsHint')}</p>
      ${field('steps', h('edit.steps'), `<textarea id="steps" rows="12">${esc((r.steps || []).join('\n'))}</textarea>`, h('edit.stepsHint'))}
      ${field('notes', h('edit.notes'), `<textarea id="notes" maxlength="${LIMITS.notes}" rows="4">${esc(r.notes ?? '')}</textarea>`, h('edit.notesHint'))}
      ${field('tags', h('edit.tags'), '<div id="tagPick"></div>', h('edit.tagsHint'))}
      <div class="cols">
        <div>${field('source', h('edit.source'), text('source', r.source, LIMITS.source), h('edit.sourceHint'))}</div>
        <div>${field('sourceUrl', h('edit.sourceUrl'), `<input type="url" id="sourceUrl" maxlength="${LIMITS.url}" value="${esc(r.sourceUrl ?? '')}" placeholder="https://…">`)}</div>
      </div>
      ${owner ? field('author', h('edit.author'), text('author', r.author, LIMITS.author), h('edit.authorHint')) + shareFields(r, options) : ''}
      <p class="err" id="err" role="alert"></p>
      <div class="row mt"><button class="btn big" id="save">${h('edit.save')}</button><a class="btn ghost" href="${id ? '#r=' + encodeURIComponent(id) : '#'}">${h('edit.cancel')}</a></div>
    </form></main>${footer()}`;

  const unsaved = watchUnsaved($('main', app));
  wirePickers();
  const tags = tagPicker($('#tagPick'), 'tags', r.tags || []);
  const ing = ingredientEditor($('#ingredients'), r.ingredients || [], recipeLang);
  const langBox = $<HTMLSelectElement>('#lang');
  langBox.onchange = () => ing.setLang(langBox.value as Lang);
  // Categories the title and ingredients call for, only offered (but those dismissed for it): worked out again a moment after a change.
  const offer = (): void => {
    const lines = ing.value();
    if ('error' in lines) return; // a quantity being typed
    const { apply, suggest } = ruledTags({ title: val('#title'), ingredients: lines.lines, lang: langBox.value as Lang }, namedTags());
    tags.offer([...apply, ...suggest].filter(t => !r.dismissed?.includes(t)).slice(0, 6));
  };
  let later: ReturnType<typeof setTimeout> | undefined;
  const offerSoon = (): void => {
    clearTimeout(later);
    later = setTimeout(() => {
      if (form.isConnected) offer();
    }, 400);
  };
  const form = $<HTMLFormElement>('#form');
  for (const on of ['input', 'change']) form.addEventListener(on, offerSoon);
  // Rows removed or pasted are clicks.
  form.addEventListener('click', e => {
    if ((e.target as Element).closest('#ingredients button, #pasteAdd')) offerSoon();
  });
  offer();
  $('#pasteAdd').onclick = () => {
    const box = $<HTMLTextAreaElement>('#pasteText');
    ing.add(box.value.split(/\r?\n/).map(l => l.trim()));
    box.value = '';
    $<HTMLDetailsElement>('.ipaste').open = false;
  };
  const photos = photoEditor($('#photos'), r.photos || [], unsaved);

  // Whether the form holds something: an import that leads elsewhere must not lose it.
  let written = false;
  form.addEventListener('input', () => {
    written = true;
  });
  // Importing: the form is filled with what the page holds, to review before saving.
  const fill = (d: ImportedRecipe): void => {
    unsaved();
    written = true;
    const set = (k: string, v: unknown) => {
      const el = $<HTMLInputElement>('#' + k);
      if (el && v != null) el.value = Array.isArray(v) ? v.join('\n') : String(v);
    };
    if (d.lang) {
      langBox.value = d.lang;
      ing.setLang(d.lang);
    }
    for (const k of ['title', 'summary', 'servings', 'yield', 'prep', 'cook', 'steps', 'source', 'sourceUrl'] as const) set(k, d[k]);
    // No existing category found for it: those already chosen stay.
    if (Array.isArray(d.tags) && d.tags.length) tags.set(d.tags);
    if (Array.isArray(d.ingredients)) ing.add(d.ingredients, true);
    offer();
    if (d.photoUrl) photos.imported(d.photoUrl);
    // Said above the form until it is saved: the rules may have missed or taken too much.
    const check = fromText(d);
    $('#fromText').innerHTML = check ? `<p class="notice mt">${check}</p>${leadsTo(d)}` : '';
    toast(tx('edit.imported'));
    $('#title').focus();
  };
  if (!id && sent) {
    const d = sent;
    sent = null;
    fill(d);
  }
  const impForm = $<HTMLFormElement>('#impForm');
  if (impForm) {
    const box = $<HTMLInputElement>('#impUrl');
    const importFrom = async (url: string): Promise<void> => {
      const btn = $<HTMLButtonElement>('#impBtn'),
        paste = $<HTMLButtonElement>('#pasteLink'),
        help = $('#impHelp');
      box.value = url;
      btn.disabled = paste.disabled = true;
      btn.textContent = tx('edit.importing');
      $('#impErr').textContent = '';
      help.innerHTML = '';
      try {
        const d = await api<ImportedRecipe>('POST', '/import', { url });
        // The person went elsewhere meanwhile.
        if (!impForm.isConnected) return;
        if (!d.similar) fill(d);
        else {
          help.innerHTML = `<p class="mt" role="status">${looksLike(d.similar)}</p>${similarButtons(d.similar)}`;
          bindSimilar(help, d.similar, d.sourceUrl, () => {
            help.innerHTML = '';
            fill(d);
          });
        }
      } catch (x) {
        if (!impForm.isConnected) return;
        const links = x instanceof ApiError && x.code === 'import.onlyLinks';
        // No recipe there, but links to some: their list, opened apart when the form already holds something.
        if (links && !written) {
          location.replace('#bulk&url=' + encodeURIComponent(url));
          return;
        }
        $('#impErr').textContent = (x as Error).message;
        if (links) help.innerHTML = `<p class="hint mt">${othersLink(url, h('bulk.find'))}</p>`;
        // The bookmarklet sends the page from the person's browser.
        else if (browserMay(x)) {
          help.innerHTML = sendHelp();
          bindSendHelp();
        }
      }
      btn.disabled = paste.disabled = false;
      btn.textContent = tx('edit.importButton');
    };
    impForm.onsubmit = e => {
      e.preventDefault();
      void importFrom(addressIn(box.value) ?? box.value.trim());
    };
    const none = (why: string): void => {
      $('#impErr').textContent = why;
      box.focus();
    };
    bindPaste(url => void importFrom(url), none);
    if (address) void importFrom(address);
    else if (address === null) none(tx('paste.none'));
  }

  form.onsubmit = async e => {
    e.preventDefault();
    if (!val('#title').trim()) {
      $('#err').textContent = tx('edit.titleRequired');
      $('#title').focus();
      return;
    }
    // Text left in the categories is neither chosen nor created: say so rather than lose it or make a category of it.
    if (tags.pending()) {
      $('#err').textContent = tx('edit.tagsPending', { name: tags.pending() });
      tags.focus();
      return;
    }
    const lines = ing.value();
    if ('error' in lines) {
      $('#err').textContent = lines.error;
      lines.field.focus();
      return;
    }
    const body: RecipeInput = {
      title: val('#title'),
      summary: val('#summary'),
      servings: val('#servings'),
      yield: val('#yield'),
      prep: val('#prep'),
      cook: val('#cook'),
      ingredients: lines.lines,
      lang: langBox.value as Lang,
      steps: val('#steps'),
      notes: val('#notes'),
      tags: tags.value(),
      source: val('#source'),
      sourceUrl: val('#sourceUrl'),
      // The owner's choices; an editor sends none (the server would ignore them).
      ...(owner ? { author: val('#author'), public: $<HTMLInputElement>('#public').checked } : {}),
      // Without groups there is no picker: the sharing stays as it is.
      ...(owner && options.length ? { readers: pickerValue('read'), editors: pickerValue('edit') } : {}),
    };
    const save = $<HTMLButtonElement>('#save');
    save.disabled = true;
    $('#err').textContent = '';
    try {
      let rid = id;
      if (rid) await api('PUT', '/recipes/' + encodeURIComponent(rid), body);
      else rid = (await api<Created>('POST', '/recipes', body)).id;
      await photos.save(rid);
      go('r=' + encodeURIComponent(rid));
    } catch (x) {
      $('#err').textContent = (x as Error).message;
      save.disabled = false;
    }
  };
}
