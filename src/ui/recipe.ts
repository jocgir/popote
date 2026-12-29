// A recipe (#r=…): its photos, ingredients scaled to the servings chosen, steps, notes and source; who reads it and who
// may edit it;
// the recipe it was adapted from and its variants. Cooking mode: big text, the screen kept awake, ingredients and
// steps ticked off as they are done. The ticks and the servings chosen are kept on the device (src/ui/progress.ts), and
// follow a signed-in person to their other devices (src/ui/sync.ts). The measures are the reader's (src/ui/measures.ts):
// only what is shown changes, never the lines the ticks are kept by. Halved or doubled, the steps say the new quantities
// beside theirs, when that is safe (shared/scale.ts).
import type { Created, Recipe, SessionView, ShareGroup, TranslationState } from '../../shared/api.ts';
import { LIMITS, headingText, ingredientItems, isHeading, type IngredientItem } from '../../shared/recipe.ts';
import { formatAmount, scaleLine } from '../../shared/quantity.ts';
import { TAPS, eggPart, isTimes, stepNotes, tapped } from '../../shared/scale.ts';
import { writeAmount, type Ingredient } from '../../shared/units.ts';
import { isMeasures, ovenNotes, showIngredient, type Measures, type Note } from '../../shared/measures.ts';
import { LANGS, langOf, type Lang } from 'descaps-common';
import { $, $$, app, esc, toast, duration, servingsText, base, share } from './dom.ts';
import { api, ApiError } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { forget, getSession, navLinks, loginUrl } from './session.ts';
import { badge } from './cards.ts';
import { go, redraw } from './nav.ts';
import { h, tx, lang } from './lang.ts';
import { tagLabel } from './tags.ts';
import { shareList, shareFields, wirePickers, pickerValue } from './share.ts';
import { langName } from './translate.ts';
import { keepOnDevice, measuresFor, measuresSwitch } from './measures.ts';
import { openPhotos, photoHead } from './photoview.ts';
import { onceRead, notRead } from './opened.ts';
import { lastChange, mergeProgress, type Progress } from '../../shared/progress.ts';
import { linesOf, onElsewhere, progressOf, readProgress, ticksOn, type Ticks } from './progress.ts';
import { syncProgress } from './sync.ts';
import {
  placeNow,
  placeOf,
  placeText,
  wireBrowse,
  openRecipe,
  arriving,
  arrive,
  settled,
  inPlace,
  backOf,
  goBack,
  type Place,
} from './browse.ts';

/**
 * « Share », for the owner: whom the recipe is shared with, who may edit it, and whether it is public, the same choices
 * as in the editor, saved alone (PUT /recipes/:id/sharing) so the recipe itself is not touched. A public recipe's link
 * can be sent from here too.
 */
async function shareDialog(r: Recipe, from: HTMLButtonElement): Promise<void> {
  from.disabled = true;
  let options: ShareGroup[];
  try {
    options = await api<ShareGroup[]>('GET', '/share-options');
  } catch (e) {
    toast((e as Error).message);
    from.disabled = false;
    return;
  }
  from.disabled = false;
  const d = document.createElement('dialog');
  d.className = 'sdlg';
  d.setAttribute('aria-label', tx('recipe.shareSettings'));
  d.innerHTML = `<form method="dialog">
    <h2>${h('recipe.shareSettings')} <small>${esc(r.title)}</small></h2>
    ${shareFields(r, options)}
    <p class="err" role="alert"></p>
    <div class="row mt"><button class="btn" value="save">${h('edit.save')}</button>
      <button class="btn ghost" value="cancel" formnovalidate>${h('edit.cancel')}</button>
      ${r.public ? `<button type="button" class="btn ghost" data-link>${h('recipe.share')}</button>` : ''}</div>
  </form>`;
  document.body.append(d);
  wirePickers(d);
  d.querySelector<HTMLButtonElement>('[data-link]')?.addEventListener('click', () =>
    share(base() + '#r=' + encodeURIComponent(r.id), r.title),
  );
  d.addEventListener('close', () => d.remove());
  d.querySelector('form')!.addEventListener('submit', async e => {
    if ((e.submitter as HTMLButtonElement | null)?.value !== 'save') return;
    e.preventDefault();
    const save = d.querySelector<HTMLButtonElement>('button[value=save]')!;
    save.disabled = true;
    try {
      await api('PUT', `/recipes/${encodeURIComponent(r.id)}/sharing`, {
        public: d.querySelector<HTMLInputElement>('#public')!.checked,
        ...(options.length ? { readers: pickerValue('read', d), editors: pickerValue('edit', d) } : {}),
      });
      d.close();
      toast(tx('recipe.shareSaved'));
      void redraw();
    } catch (err) {
      d.querySelector('.err')!.textContent = (err as Error).message;
      save.disabled = false;
    }
  });
  d.showModal();
}

/** Queued or being made, not failed nor waiting for tomorrow. */
const onItsWay = (p: TranslationState): boolean => p.status === 'queued' || p.status === 'working';

/** How a version is marked, what is waiting, and what one may ask: « Translated automatically · See the original ». */
function versionLine(r: Recipe, signedIn: boolean): string {
  const v = r.version,
    id = encodeURIComponent(r.id);
  const page = langOf(lang());
  const parts: string[] = [];
  // What opening it starts (in a moment, see viewRecipe) is told at once.
  const auto = v.auto;
  const pending = auto && !v.pending.some(p => p.lang === auto.lang) ? [...v.pending, auto] : v.pending;
  if (v.origin === 'machine') parts.push(`${h('version.machine')}${v.stale ? ` (${h('version.updating')})` : ''}`);
  if (v.origin === 'human') parts.push(v.review ? h('version.toReview') : h('version.reviewed'));
  if (v.origin !== 'original') parts.push(`<a href="#r=${id}&v=original">${h('version.seeOriginal', { lang: langName(v.original) })}</a>`);
  // Shown in the original on purpose (or by a reading language): the page's language, when there is one, is a click away.
  else if (v.available.includes(page) && page !== v.original)
    parts.push(`<a href="#r=${id}&v=${page}">${h('version.seeIn', { lang: langName(page) })}</a>`);
  if (v.origin !== 'original' && r.canEdit) parts.push(`<a href="#tr=${id}&l=${v.lang}">${h('version.correct')}</a>`);
  // Not in a language the reader reads, nor translated into theirs yet: on its way, or the offer, in their language.
  const foreign = !v.readable && signedIn && !v.available.includes(page);
  const coming = foreign && pending.some(p => p.lang === page && onItsWay(p));
  const waiting = pending
    .filter(p => !coming || p.lang !== page)
    .map((p: TranslationState) => `<li>${h(`version.${p.status}`, { lang: langName(p.lang) })}</li>`)
    .join('');
  const offer = coming
    ? `<p class="notice tr-offer">${h('version.writtenIn', { lang: langName(v.original) })} ${h('version.coming', { lang: langName(page) })}</p>`
    : foreign && !pending.some(p => p.lang === page)
      ? `<p class="notice tr-offer">${h('version.writtenIn', { lang: langName(v.original) })} <button class="btn sm" data-tr="${page}">${h('version.translateInto', { lang: langName(page) })}</button></p>`
      : '';
  // « Translate into … »: the languages it is not in yet, for anyone signed in who reads it.
  const others = LANGS.filter(l => !v.available.includes(l) && !pending.some(p => p.lang === l));
  const menu =
    signedIn && others.length
      ? `<details class="tr-menu"><summary>${h('version.translateMenu')}</summary><div class="row">${others
          .map(l => `<button class="btn sm ghost" data-tr="${l}" lang="${l}">${esc(langName(l))}</button>`)
          .join('')}</div></details>`
      : '';
  const versions =
    v.available.length > 1
      ? `<span class="tr-langs">${v.available
          .filter(l => l !== v.lang)
          .map(l => `<a href="#r=${id}&v=${l === v.original ? 'original' : l}" lang="${l}">${esc(langName(l))}</a>`)
          .join(' · ')}</span>`
      : '';
  return `<div class="version">${parts.length ? `<p class="tr-mark">${parts.join(' · ')}</p>` : ''}${offer}${waiting ? `<ul class="tr-wait">${waiting}</ul>` : ''}${
    menu || versions ? `<div class="tr-more">${versions}${menu}</div>` : ''
  }</div>`;
}

/** Under eggs that do not divide: how to take a part of one. */
const eggNote = (line: Ingredient, factor: number, of: Lang): string => {
  const egg = eggPart(line, factor, of);
  if (!egg) return '';
  const params = { part: egg.part, ml: egg.ml, spoons: writeAmount(egg.spoons, langOf(lang())) };
  return `<small class="egg">${h('recipe.eggPart', params)}</small>`;
};
/** The ingredients, as a checklist; headings as such, a gap between groups, the sides of a choice framed together. */
const ingredients = (lines: Ingredient[], factor: number, lang: Lang, ticked: Set<number>, to: Measures): string => {
  let n = 0;
  const line = (it: IngredientItem & { kind: 'line' }): string => measured(it) + eggNote(it.measure ?? it.text, factor, lang);
  const measured = (it: IngredientItem & { kind: 'line' }): string => {
    if (!it.measure || typeof it.measure === 'string') return esc(scaleLine(it.text, factor));
    // In another measure, the one of the recipe stays beside it.
    const { text, was } = showIngredient(it.measure, factor, lang, to);
    return esc(text) + (was ? ` <small class="written">(${esc(was)})</small>` : '');
  };
  const render = (items: IngredientItem[]): string =>
    items
      .map(it =>
        it.kind === 'gap'
          ? '<li class="gap" aria-hidden="true"></li>'
          : it.kind === 'heading'
            ? `<li class="hd">${esc(headingText(it.text))}</li>`
            : it.kind === 'choice'
              ? `<li class="choice"><ul>${it.options
                  .map((o, k) => (k ? `<li class="or">${esc(it.or[k - 1])}</li>` : '') + render(o))
                  .join('')}</ul></li>`
              : `<li><label><input type="checkbox" data-ing="${n}"${ticked.has(n++) ? ' checked' : ''}> <span>${line(it)}</span></label></li>`,
      )
      .join('');
  return render(ingredientItems(lines));
};
/** A step, with the oven's temperature in the reader's scale and the quantities scaled. */
const stepText = (l: string, to: Measures, scaled: Note[]): string => {
  let html = '',
    from = 0;
  for (const { at, text, inside } of [...ovenNotes(l, to), ...scaled].sort((a, b) => a.at - b.at)) {
    html += `${esc(l.slice(from, at))}${inside ? '' : ' '}<small class="written">${esc(text)}</small>`;
    from = at;
  }
  return html + esc(l.slice(from));
};
/** What each line that can be ticked says, headings left out: numbered as data-step. */
const stepTexts = (r: Recipe, factor: number, to: Measures): string[] => {
  const lines = r.steps.filter(l => !isHeading(l)),
    notes = stepNotes(lines, r.ingredients, factor, unitLang(r), to);
  return lines.map((l, n) => stepText(l, to, notes[n]));
};
/** The steps, numbered; a heading starts a new section and its own numbering. */
const steps = (lines: string[], texts: string[], done: Set<number>): string => {
  let html = '',
    open = false,
    n = 0;
  for (const l of lines) {
    if (isHeading(l)) {
      if (open) html += '</ol>';
      html += `<h3 class="sec">${esc(headingText(l))}</h3>`;
      open = false;
      continue;
    }
    if (!open) {
      html += '<ol class="steps">';
      open = true;
    }
    html += `<li data-step="${n}"${done.has(n) ? ' class="done"' : ''} tabindex="0">${texts[n++]}</li>`;
  }
  return html + (open ? '</ol>' : '');
};
/** Text with web addresses made links, and line breaks kept. */
const rich = (s: string): string =>
  esc(s)
    .replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`)
    .replace(/\n/g, '<br>');

let wake: WakeLockSentinel | null = null;
async function cookMode(on: boolean): Promise<void> {
  document.body.classList.toggle('cook', on);
  $('#cook')?.setAttribute('aria-pressed', String(on));
  if (on) {
    try {
      wake = (await navigator.wakeLock?.request('screen')) || null;
    } catch {
      wake = null;
    }
    toast(tx(wake ? 'recipe.cookOnAwake' : 'recipe.cookOn'));
  } else {
    await wake?.release().catch(() => {});
    wake = null;
  }
}
// Leaving the recipe leaves cooking mode; coming back to the tab asks for the screen again.
addEventListener('hashchange', () => {
  if (document.body.classList.contains('cook')) void cookMode(false);
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && document.body.classList.contains('cook') && !wake) void cookMode(true);
});

/** The language its units are written in: its own; an older recipe's, the reader's. */
const unitLang = (r: Recipe): Lang => r.lang ?? langOf(lang());
/** What is ticked and the servings chosen (or how many times it is made, for a recipe without servings), from what is kept (read from the device unless given). */
const ticksOf = (r: Recipe, p: Progress | null = readProgress(r.id) ?? null): Ticks => {
  const t = ticksOn(p, linesOf(r, unitLang(r)));
  return { ...t, servings: r.servings && t.servings !== r.servings ? t.servings : null, factor: r.servings ? null : t.factor };
};
/** How many times the recipe is made. */
const factorOf = (r: Recipe, servings: number | null | undefined, times: number | null | undefined): number =>
  r.servings ? (servings ?? r.servings) / r.servings : (times ?? 1);
/** « 4× », « 1,5× », « ¼× ». */
const timesText = (n: number): string => `${n < 1 ? formatAmount(n, { fraction: true, comma: false }) : servingsText(n)}×`;
/** « ÷2 · ×2 · ×3 »: each tap applies to what is shown. Then how many times that makes in all: a tap on it goes back to once. */
const factorButtons = (now: number): string =>
  `<div class="fct" role="group" aria-label="${h('recipe.factor')}">${TAPS.map(by => {
    const label = by < 1 ? h('recipe.divideBy', { n: 1 / by }) : h('recipe.multiplyBy', { n: by });
    return `<button type="button" data-tap="${by}" aria-label="${label}" title="${label}"${canTap(now, by) ? '' : ' disabled'}>${by < 1 ? `÷${1 / by}` : `×${by}`}</button>`;
  }).join(
    '',
  )}<button type="button" id="times" title="${h('recipe.factorReset')}"${isTimes(now, 1) ? ' disabled' : ''}>${timesInner(now)}</button></div>`;
const canTap = (now: number, by: number): boolean => tapped(now, by) !== null;
const timesInner = (now: number): string =>
  `<b role="status">${esc(timesText(now))}</b>${isTimes(now, 1) ? '' : ' <span aria-hidden="true">↺</span>'}`;

/** The recipe page's content, before it is wired: also drawn beside the page while swiping to it (src/ui/browse.ts). */
function recipeMain(r: Recipe, session: SessionView | null, t: Ticks = ticksOf(r), to: Measures = measuresFor(session)): string {
  const rlang = unitLang(r),
    servings = t.servings ?? r.servings,
    factor = factorOf(r, t.servings, t.factor);
  // Back to the list it was opened from, on the line of its tags (no line of its own).
  const back = backOf(r.id);
  const times = [
    r.prep ? `<span>${h('recipe.prep')} <b>${esc(duration(r.prep))}</b></span>` : '',
    r.cook ? `<span>${h('recipe.cook')} <b>${esc(duration(r.cook))}</b></span>` : '',
    r.prep && r.cook ? `<span>${h('recipe.total')} <b>${esc(duration(r.prep + r.cook))}</b></span>` : '',
  ].join('');
  const by = [
    h('recipe.by', { author: r.author }),
    r.parent
      ? h('recipe.adaptedFrom', { title: r.parent.title, author: r.parent.author }).replace(
          /<b>(.*?)<\/b>/,
          `<a href="#r=${encodeURIComponent(r.parent.id)}">$1</a>`,
        )
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const actions = [
    `<button class="btn" id="cook" aria-pressed="false">${h('recipe.cookMode')}</button>`,
    r.canEdit ? `<a class="btn ghost" href="#edit=${encodeURIComponent(r.id)}">${h('recipe.edit')}</a>` : '',
    session?.email ? `<button class="btn ghost" id="copy">${h(r.mine ? 'recipe.duplicate' : 'recipe.myVersion')}</button>` : '',
    // The owner chooses whom it is shared with right here (the dialog also sends a public recipe's link); a reader
    // of a public recipe sends its link.
    r.mine
      ? `<button class="btn ghost" id="shareWith">${h('recipe.shareSettings')}</button>`
      : r.public
        ? `<button class="btn ghost" id="share">${h('recipe.share')}</button>`
        : '',
    `<button class="btn ghost" id="print">${h('recipe.print')}</button>`,
  ].join('');
  // Who reads it and who may edit it: everything for the owner, else what the reader's own groups have.
  const sharedWith = [
    r.mine && r.public ? h('recipe.whoPublic') : '',
    r.readers.length ? h('recipe.whoRead', { list: shareList(r.readers) }) : '',
    r.editors.length ? h('recipe.whoEdit', { list: shareList(r.editors) }) : '',
    r.mine && !r.public && !r.readers.length && !r.editors.length ? h('recipe.whoPrivate') : '',
  ]
    .filter(Boolean)
    .map(p => `<p>${p}</p>`)
    .join('');

  return `<main class="wrap recipe">
    <div class="rhead${r.photos.length ? '' : ' nophoto'}">
      ${photoHead(r.photos)}
      <div><div class="bd">${back ? `<a class="tag back" href="#${esc(back.hash)}" data-back>‹ ${esc(back.label)}</a>` : ''}${badge(r)}${r.tags.map(t => `<a class="tag" href="#explore&q=${encodeURIComponent(tagLabel(t))}">${esc(tagLabel(t))}</a>`).join('')}<nav class="rnav" id="rnav" hidden aria-label="${h('recipe.browse')}"></nav></div>
      <h1>${esc(r.title)}</h1>
      ${r.summary ? `<p class="lead">${esc(r.summary)}</p>` : ''}
      <p class="by">${by}</p>
      ${versionLine(r, !!session?.email)}
      ${times ? `<p class="times">${times}</p>` : ''}
      <div class="row acts">${actions}</div></div>
    </div>
    <button class="btn exit" id="exit">${h('recipe.cookExit')}</button>
    <div class="rbody">
      <section class="card ing"><div class="row between"><div class="ingh"><h2>${h('recipe.ingredients')}</h2>
        <button type="button" class="untick" id="untick"${t.ings.size || t.steps.size ? '' : ' hidden'}>${h('recipe.untick')}</button></div>
        ${
          servings
            ? `<div class="srv" role="group" aria-label="${h('recipe.servings')}"><button class="ib" data-srv="-1" aria-label="${h('recipe.fewer')}">−</button>
          <label class="srvn"><input id="srv" type="text" inputmode="decimal" autocomplete="off" size="3" value="${esc(servingsText(servings))}" aria-label="${h('recipe.servings')}"> <small id="srvUnit">${h('recipe.servingsUnit', { n: servings })}</small></label>
          <button class="ib" data-srv="1" aria-label="${h('recipe.more')}">+</button></div>`
            : r.yield
              ? `<span class="hint">${esc(r.yield)}</span>`
              : ''
        }</div>
        <div class="tools">${r.ingredients.length ? factorButtons(factor) : ''}${measuresSwitch(to)}</div>
        <p class="hint" id="scaled"${isTimes(factor, 1) ? ' hidden' : ''}>${h('recipe.scaledHint')} <button type="button" class="relink" id="srvReset">${r.servings ? h('recipe.servingsReset', { n: r.servings, count: servingsText(r.servings) }) : h('recipe.factorReset')}</button></p>
        ${r.ingredients.length ? `<ul class="ings" id="ings">${ingredients(r.ingredients, factor, rlang, t.ings, to)}</ul>` : `<p class="empty">${h('recipe.noIngredients')}</p>`}</section>
      <section class="card how"><h2>${h('recipe.steps')}</h2>${r.steps.length ? `<div id="steps">${steps(r.steps, stepTexts(r, factor, to), t.steps)}</div>` : `<p class="empty">${h('recipe.noSteps')}</p>`}</section>
    </div>
    ${r.notes ? `<section class="card mt"><h2>${h('recipe.notes')}</h2><p>${rich(r.notes)}</p></section>` : ''}
    <section class="card mt meta">
      ${r.source || r.sourceUrl ? `<p>${h('recipe.source')} ${r.sourceUrl ? `<a href="${esc(r.sourceUrl)}" target="_blank" rel="noopener">${esc(r.source || new URL(r.sourceUrl).hostname)}</a>` : esc(r.source)}${r.canEdit && r.sourceUrl ? ` · <a href="#compare=${encodeURIComponent(r.id)}">${h('compare.link')}</a>` : ''}</p>` : ''}
      ${sharedWith}
      ${r.variants.length ? `<p>${h('recipe.variants')}</p><ul class="vars">${r.variants.map(v => `<li><a href="#r=${encodeURIComponent(v.id)}">${esc(v.title)}</a> · ${esc(v.author)}</li>`).join('')}</ul>` : ''}
      ${r.mine ? `<details class="danger mt"><summary>${h('recipe.delete')}</summary><p class="hint">${h('recipe.deleteHint')}</p><button class="btn danger" id="del">${h('recipe.deleteConfirm')}</button></details>` : ''}
    </section></main>`;
}

/** The previous and next recipes of the list, fetched while this one is read (src/ui/browse.ts). */
const ahead = new Map<string, Promise<Recipe | null>>();
/** Their main photos, loaded and decoded, kept until the next recipe is drawn. */
let photosAhead: HTMLImageElement[] = [];
/** Fetches a neighbour and its main photo, so that it shows in one go. */
async function fetchAhead(id: string): Promise<Recipe | null> {
  const x = await api<Recipe>('GET', '/recipes/' + encodeURIComponent(id)).catch(() => null);
  if (x?.photos.length && ahead.has(id)) {
    const img = new Image();
    img.src = x.photos[0];
    img.decode().catch(() => {});
    photosAhead.push(img);
  }
  return x;
}

/**
 * ‹ 3 / 24 ›, drawn with the page from what is known of the list, so that it never goes away between two recipes; the
 * list's next page, if it takes one, comes after (placeOf, then `whole`), and a click waits for it.
 */
function browseButtons(id: string): void {
  const nav = $('#rnav', app),
    p = placeNow(id);
  if (!p || (!p.prev && !p.next && p.total)) return;
  const btn = (id: string, label: string, mark: string): string =>
    `<button class="ib" id="${id}" aria-label="${esc(label)}">${mark}</button>`;
  nav.innerHTML = btn('rprev', tx('recipe.prev'), '‹') + '<span></span>' + btn('rnext', tx('recipe.next'), '›');
  showPlace(nav, p, false);
  nav.hidden = false;
  for (const side of ['prev', 'next'] as const)
    $('#r' + side, nav).onclick = async () => {
      const n = placeNow(id)?.[side] ?? (await placeOf(id))?.[side];
      if (n && nav.isConnected && isHere(id)) openRecipe(n.id, 'press');
    };
}
function showPlace(nav: HTMLElement, p: Place, whole: boolean): void {
  $('span', nav).textContent = placeText(p.index, p.total);
  for (const side of ['prev', 'next'] as const) {
    const b = $('#r' + side, nav),
      n = p[side],
      label = tx(`recipe.${side}`);
    b.title = n?.title ? `${label} : ${n.title}` : label;
    // Not `disabled`, which would lose the keyboard's focus.
    b.setAttribute('aria-disabled', String(!n && (whole || side === 'prev')));
  }
}

/** The recipe shown and how far one is in it; and what unwires its keys and swipes, and the watch on what is kept. */
let reading: { id: string; progress: Progress } | null = null;
let unwire: () => void = () => {},
  unwatch: () => void = () => {};
/** The measures the page shows, chosen on it or the reader's own. */
let measures: Measures = 'recipe';
/** The recipe is still the one the address asks for. */
const isHere = (id: string): boolean => new URLSearchParams(location.hash.slice(1)).get('r') === id;

/**
 * Draws a recipe. With `again`, the one already shown, in place, now that its translation is there: the servings, the
 * ticks and cooking mode stay as they are.
 */
export async function viewRecipe(id: string, version: string | null = null, again = false): Promise<void> {
  notRead();
  const s = await getSession();
  if (s === 'away') return;
  const session = s === 'down' ? null : s;
  let r: Recipe;
  const path = '/recipes/' + encodeURIComponent(id) + (version ? '?v=' + encodeURIComponent(version) : '');
  // A neighbour fetched beforehand (below) is drawn at once: no empty page between two recipes.
  const early = version ? undefined : ahead.get(id);
  // Its translation taking its place is not another recipe: none of this.
  const how = again ? null : arriving(id);
  ahead.clear();
  try {
    r = (early && (await early)) || (await api<Recipe>('GET', path));
  } catch (e) {
    // Already elsewhere; or shown already, only its translation could not be fetched.
    if (!isHere(id) || again) return;
    if (inPlace(how)) scrollTo(0, 0);
    // Not shared with this browser: logging in may be all it takes.
    if (e instanceof ApiError && e.status === 404 && session?.enabled && !session.email) {
      app.innerHTML =
        top(navLinks(session)) +
        `<main class="wrap narrow"><div class="card center"><h2>${h('recipe.loginToSee')}</h2>
        <p class="hint">${h('recipe.loginToSeeHint')}</p><a class="btn big mt" href="${esc(loginUrl(session))}">${h('home.login')}</a></div></main>${footer()}`;
      return;
    }
    fatal((e as Error).message, navLinks(session));
    return;
  }
  // Skimming: the reader is already elsewhere.
  if (!isHere(id)) return;
  document.title = `${r.title} · ${tx('layout.appName')}`;
  // Drawn again in place: what the page shows, which the device may have refused to keep.
  const kept = readProgress(id),
    had = again && reading?.id === id ? reading.progress : (kept ?? null);
  const ticks = ticksOf(r, had);
  let servings = ticks.servings ?? r.servings,
    /** Without servings: how many times it is made, null for once. */
    times = ticks.factor ?? null;
  const rlang = unitLang(r),
    lines = linesOf(r, rlang);
  // Drawn again in place, those chosen on the page stay; opened, the reader's own.
  if (!again) measures = measuresFor(session);
  const factor = (): number => factorOf(r, servings, times);
  unwire();
  unwatch();
  arrive(
    how,
    () => $('main.recipe', app),
    () => {
      app.innerHTML = top(navLinks(session)) + recipeMain(r, session, ticks, measures) + footer();
      const photo = $<HTMLImageElement>('.hero-ph', app);
      // Loaded beforehand: painted with the rest of the page, not a moment later.
      if (photo && inPlace(how)) photo.decoding = 'sync';
      browseButtons(r.id);
    },
  );
  photosAhead = [];

  for (const b of $$<HTMLButtonElement>('[data-photo]', $('main')))
    b.onclick = () => openPhotos(r.photos, Number(b.dataset.photo), r.title);

  // The previous and next recipes of the list it was opened from: buttons, arrow keys (Home and End for its first and last), swipes (src/ui/browse.ts).
  const backLink = $<HTMLAnchorElement>('[data-back]');
  if (backLink)
    backLink.onclick = e => {
      const b = backOf(r.id);
      if (b) {
        e.preventDefault();
        goBack(b);
      }
    };
  const nav = $('#rnav');
  void placeOf(r.id).then(p => {
    if (!p || !nav.isConnected || (!p.prev && !p.next) || !isHere(r.id)) return;
    showPlace(nav, p, true);
    // The neighbours fetched now, so the next one shows at once; on a touch screen, also drawn as they will look,
    // ready beside the page before the finger moves.
    const fetched = settled(how, () => nav.isConnected && isHere(r.id)).then(ok => {
      if (ok) for (const n of [p.prev, p.next]) if (n && !ahead.has(n.id)) ahead.set(n.id, fetchAhead(n.id));
    });
    const peek = async (id: string): Promise<string | null> => {
      await fetched;
      const x = await ahead.get(id);
      return x ? recipeMain(x, session) : null;
    };
    unwire = wireBrowse($('main'), p, { prev: tx('recipe.prev'), next: tx('recipe.next') }, peek);
  });

  // How far one is, as the page shows it: kept after each change.
  const page = $('main', app);
  const onPage = (): Ticks => ({
    ings: new Set($$<HTMLInputElement>('[data-ing]:checked', page).map(c => Number(c.dataset.ing))),
    steps: new Set($$<HTMLElement>('[data-step].done', page).map(li => Number(li.dataset.step))),
    servings: servings === r.servings ? null : servings,
    factor: times,
  });
  const onLines = (p: Progress | null, t: Ticks): Progress => ({
    ...mergeProgress(lines, p),
    servings: t.servings,
    factor: t.factor ?? undefined,
  });
  let progress = onLines(had, ticks);
  reading = { id: r.id, progress };
  const keep = (clear = false): void => {
    progress = progressOf(lines, onPage(), progress, clear);
    reading = { id: r.id, progress };
    sync.changed();
  };
  const showTicks = (t: Pick<Ticks, 'ings' | 'steps'>): void => {
    for (const c of $$<HTMLInputElement>('[data-ing]', page)) c.checked = t.ings.has(Number(c.dataset.ing));
    for (const li of $$<HTMLElement>('[data-step]', page)) li.classList.toggle('done', t.steps.has(Number(li.dataset.step)));
  };
  // « Clear the ticks », while there are some; just cleared, it takes them back, until the next one.
  const untick = $('#untick', page);
  let cleared: Ticks | null = null;
  const showUntick = (): void => {
    const t = onPage();
    if (t.ings.size || t.steps.size) cleared = null;
    untick.hidden = !cleared && !t.ings.size && !t.steps.size;
    untick.textContent = tx(cleared ? 'recipe.untickUndo' : 'recipe.untick');
  };
  untick.onclick = () => {
    const back = cleared;
    cleared = back ? null : onPage();
    showTicks(back ?? { ings: new Set(), steps: new Set() });
    keep(!back);
    showUntick();
  };
  const ticked = (): void => {
    keep();
    showUntick();
  };
  const list = $('#ings', page);
  if (list) list.onchange = ticked;
  /** What the steps say changes in place: their ticks, and the one with the keyboard's focus, stay. */
  const showSteps = (): void => {
    const texts = stepTexts(r, factor(), measures);
    for (const li of $$<HTMLElement>('[data-step]', page)) li.innerHTML = texts[Number(li.dataset.step)];
  };
  // Servings, or how many times: the ingredients and the steps follow, ticks kept.
  const showServings = (): void => {
    showSteps();
    for (const b of $$<HTMLButtonElement>('[data-tap]', page)) b.disabled = !canTap(factor(), Number(b.dataset.tap));
    const total = $<HTMLButtonElement>('#times', page);
    if (total) {
      total.innerHTML = timesInner(factor());
      total.disabled = isTimes(factor(), 1);
    }
    $('#scaled', page).hidden = isTimes(factor(), 1);
    if (list) list.innerHTML = ingredients(r.ingredients, factor(), rlang, onPage().ings, measures);
    // The box is rewritten only when the change came from elsewhere, not under the fingers of someone typing in it.
    const box = $<HTMLInputElement>('#srv');
    if (!box) return;
    if (document.activeElement !== box) box.value = servingsText(servings || 0);
    $('#srvUnit').textContent = tx('recipe.servingsUnit', { n: servings || 0 });
  };
  const redrawIngredients = (): void => {
    showServings();
    keep();
  };
  /** Shows what was ticked elsewhere. */
  const showProgress = (p: Progress | null): void => {
    const t = ticksOf(r, p);
    if (servings !== (t.servings ?? r.servings) || times !== (t.factor ?? null)) {
      servings = t.servings ?? r.servings;
      times = t.factor ?? null;
      showServings();
    }
    showTicks(t);
    progress = onLines(p, t);
    reading = { id: r.id, progress };
    showUntick();
  };
  // Ticked, or cleared, in another tab or while this page was away: it follows, rather than bring back what it had.
  const unlisten = onElsewhere(() => {
    const kept = readProgress(r.id);
    if (kept === undefined || !page.isConnected) return;
    showProgress(kept);
    sync.reread(kept ?? { version: 0, unsent: false });
  });
  // And on the person's other devices.
  const sync = syncProgress(
    {
      id: r.id,
      lines,
      progress: () => progress,
      show: showProgress,
      here: () => page.isConnected && isHere(r.id),
      signedOut: forget,
    },
    kept ?? { version: 0, unsent: kept === undefined && !!lastChange(progress) },
    how ? 400 : 0,
  );
  unwatch = () => {
    unlisten();
    sync.stop();
  };
  /** The recipe made so many times: other servings, or, when it has none, the factor itself. */
  const make = (f: number): void => {
    if (r.servings) servings = Math.min(LIMITS.servings, r.servings * f);
    else times = f === 1 ? null : f;
    // The box too when it has the focus: Safari leaves it there when a button is tapped.
    const box = $<HTMLInputElement>('#srv');
    if (box) box.value = servingsText(servings || 0);
    redrawIngredients();
  };
  for (const b of $$<HTMLButtonElement>('[data-tap]', page))
    b.onclick = () => {
      const to = tapped(factor(), Number(b.dataset.tap));
      if (to !== null) make(to);
    };
  for (const b of $$<HTMLButtonElement>('#times, #srvReset', page)) b.onclick = () => make(1);
  for (const b of $$<HTMLButtonElement>('[data-srv]'))
    b.onclick = () => {
      if (!servings || !r.servings) return;
      const step = servings < 2 || (servings <= 2 && b.dataset.srv === '-1') ? 0.5 : 1;
      servings = Math.max(0.5, Math.min(1000, servings + Number(b.dataset.srv) * step));
      redrawIngredients();
    };
  // Or typed: « 40 », « 2,5 ». Anything else is ignored while typing and put back when leaving the box.
  const box = $<HTMLInputElement>('#srv');
  if (box) {
    box.oninput = () => {
      const n = Number(box.value.trim().replace(',', '.'));
      if (box.value.trim() && Number.isFinite(n) && n > 0 && n <= 1000) {
        servings = n;
        redrawIngredients();
      }
    };
    box.onchange = box.onblur = () => {
      box.value = servingsText(servings || 0);
    };
    box.onfocus = () => box.select();
    box.onkeydown = e => {
      if (e.key === 'Enter') box.blur();
    };
  }
  // A step is ticked off by a click (or Enter / Space), to keep one's place.
  const tick = (li: HTMLElement): void => {
    li.classList.toggle('done');
    ticked();
  };
  for (const li of $$<HTMLElement>('[data-step]', page)) {
    li.onclick = e => {
      if (!(e.target as Element).closest('a')) tick(li);
    };
    li.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        tick(li);
      }
    };
  }
  // The measures: only what is written changes; the ticks and the servings stay, and nothing is saved.
  const pick = $<HTMLSelectElement>('#measures', page);
  pick.onchange = () => {
    if (!isMeasures(pick.value)) return;
    measures = pick.value;
    keepOnDevice(session, measures);
    if (list) list.innerHTML = ingredients(r.ingredients, factor(), rlang, onPage().ings, measures);
    showSteps();
  };
  if (again) $('#cook').setAttribute('aria-pressed', String(document.body.classList.contains('cook')));
  $('#cook').onclick = () => cookMode(!document.body.classList.contains('cook'));
  $('#exit').onclick = () => cookMode(false);
  $('#print').onclick = () => print();
  const shareBtn = $('#share');
  if (shareBtn) shareBtn.onclick = () => share(base() + '#r=' + encodeURIComponent(r.id), r.title);
  const shareWith = $<HTMLButtonElement>('#shareWith');
  if (shareWith) shareWith.onclick = () => shareDialog(r, shareWith);
  const copyBtn = $<HTMLButtonElement>('#copy');
  if (copyBtn)
    copyBtn.onclick = async () => {
      copyBtn.disabled = true;
      try {
        const c = await api<Created>('POST', `/recipes/${encodeURIComponent(r.id)}/copy`);
        toast(tx('recipe.copied'));
        go('edit=' + encodeURIComponent(c.id));
      } catch (e) {
        toast((e as Error).message);
        copyBtn.disabled = false;
      }
    };
  // Asking for a translation: queued first, made in a moment; the page follows until it is there.
  const wireVersion = (): void => {
    for (const b of $$<HTMLButtonElement>('[data-tr]', $('main')))
      b.onclick = async () => {
        b.disabled = true;
        const l = b.dataset.tr as Lang;
        try {
          await api('POST', `/recipes/${encodeURIComponent(r.id)}/translate`, { lang: l });
          toast(tx('version.asked', { lang: langName(l) }));
          follow(r, l, !version && l === langOf(lang()));
        } catch (e) {
          toast((e as Error).message);
          b.disabled = false;
        }
      };
  };
  wireVersion();
  // A translation this reader should have starts once the recipe is really open, not merely passed by or fetched ahead
  // (opened.ts); one already on its way into the page's language is followed. Not when a version was asked for.
  const auto = r.version.auto;
  if (auto)
    onceRead(async () => {
      try {
        const { pending } = await api<{ pending: TranslationState[] }>('POST', `/recipes/${encodeURIComponent(r.id)}/opened`);
        if (!isHere(r.id) || reading?.id !== r.id) return;
        const now = pending.find(p => p.lang === auto.lang);
        r.version.pending = pending;
        // Made meanwhile (now is missing): following shows it at the first look.
        r.version.auto = now ? null : auto;
        const line = $('.version');
        if (line) {
          line.outerHTML = versionLine(r, !!session?.email);
          wireVersion();
        }
        if (!now || onItsWay(now)) follow(r, auto.lang, true);
      } catch {
        /* offline: the original stays, and opening it again tries again */
      }
    });
  else if (!version && r.version.pending.some(p => p.lang === langOf(lang()) && onItsWay(p))) follow(r, langOf(lang()), true);
  const del = $<HTMLButtonElement>('#del');
  if (del)
    del.onclick = async () => {
      del.disabled = true;
      try {
        await api('DELETE', '/recipes/' + encodeURIComponent(r.id));
        toast(tx('recipe.deleted'));
        go('');
      } catch (e) {
        toast((e as Error).message);
        del.disabled = false;
      }
    };
}

/**
 * Checks back every few seconds, for two minutes at most, then shows the translation once it is made: in place (`here`)
 * when it is what this address shows, else at its own address.
 */
let following = 0;
function follow(r: Recipe, l: Lang, here: boolean): void {
  const mine = ++following,
    hash = location.hash;
  let n = 0;
  const tick = async (): Promise<void> => {
    if (mine !== following || location.hash !== hash || ++n > 30) return;
    try {
      const now = await api<Recipe>('GET', `/recipes/${encodeURIComponent(r.id)}?v=${l}`);
      if (mine !== following || location.hash !== hash) return;
      const p = now.version.pending.find(x => x.lang === l);
      // An out-of-date one is there already: it is done when nothing is on its way any more.
      if (!p && now.version.available.includes(l) && !here) {
        go(`r=${encodeURIComponent(r.id)}&v=${l === now.version.original ? 'original' : l}`);
        return;
      }
      if (!p || !onItsWay(p)) {
        void viewRecipe(r.id, new URLSearchParams(hash.slice(1)).get('v'), true);
        return;
      }
    } catch {
      return;
    }
    setTimeout(tick, 4000);
  };
  setTimeout(tick, 3000);
}
