// A recipe beside what its source says now (#compare=…, for whoever may edit it): what differs, each part to tick, then
// taken through the usual routes. Nothing is replaced without a tick. The text goes through the editor's save (so its
// translations follow); a photo alone does not touch it.
//
// The server reads the source (POST /api/recipes/:id/source), or uses what the « Send to Popote » bookmarklet sent from
// the person's browser: #send&page=…&recipe=…, which opens the comparison of the recipe that has this source, or the
// editor filled with the recipe. When it looks like a recipe one has (src/ui/similar.ts), the person chooses.
//
// #compare=…&link=<address> compares with a page that is not the recipe's source yet: it becomes its source when the
// person confirms, with whatever they ticked.
import type { Recipe, RecipeInput, SentRecipe, SourceRead } from '../../shared/api.ts';
import { compareSource, diffLines, ingredientLines, type SourcePart } from '../../shared/compare.ts';
import { langOf, type Lang } from 'descaps-common';
import { $, $$, app, duration, esc, servingsText, toast } from './dom.ts';
import { api } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { getSession, navLinks, loginUrl } from './session.ts';
import { go } from './nav.ts';
import { h, lang, tx } from './lang.ts';
import { langName } from './translate.ts';
import { bindSimilar, looksLike, similarButtons, undecided } from './similar.ts';
import { fromText } from './fromtext.ts';
import { bindSendHelp, browserMay, sendHelp } from './sendhelp.ts';
import { editSent } from './edit.ts';

/** What the bookmarklet sent waits here (for signing in, say) until the page reads it. */
const SENT = 'popote.recipeSent';
interface Sent {
  page: string;
  recipe: string;
}
/** The page sent for the recipe compared, used instead of asking its site. */
let sentFor: (Sent & { id: string; link: string | null }) | null = null;
/** The view drawn last: an older one draws nothing more. */
let viewing = 0;

/** #send: the recipe of a page, sent by the bookmarklet. */
export async function viewSent(): Promise<void> {
  const q = new URLSearchParams(location.hash.slice(1)),
    page = q.get('page'),
    recipe = q.get('recipe');
  if (page && recipe) {
    sessionStorage.setItem(SENT, JSON.stringify({ page, recipe } satisfies Sent));
    history.replaceState(null, '', location.pathname + location.search + '#send');
  }
  const s = await getSession();
  if (s === 'away') return;
  if (s === 'down') {
    fatal(tx('common.serverDown'));
    return;
  }
  if (!s.email) {
    location.replace(loginUrl(s));
    return;
  }
  const raw = sessionStorage.getItem(SENT);
  if (!raw) {
    location.replace('#bulk');
    return;
  }
  app.innerHTML = top(navLinks(s)) + `<main class="wrap narrow"><p class="hint" role="status">${h('bulk.finding')}</p></main>${footer()}`;
  try {
    const sent = JSON.parse(raw) as Sent;
    const r = await api<SentRecipe>('POST', '/import/sent', sent);
    const done = (): void => sessionStorage.removeItem(SENT);
    if (r.existing !== null) {
      done();
      sentFor = { ...sent, id: r.existing, link: null };
      location.replace('#compare=' + encodeURIComponent(r.existing));
      return;
    }
    const { similar, ...recipe } = r.recipe;
    if (!similar) {
      done();
      editSent(recipe);
      return;
    }
    // What was sent stays until the choice is made: the page may be drawn again (another language).
    const box = $('main');
    box.innerHTML = `<div class="card mt"><h2>${esc(recipe.title)}</h2><p role="status">${looksLike(similar)}</p>${similarButtons(similar)}</div>`;
    bindSimilar(
      box,
      similar,
      recipe.sourceUrl,
      () => {
        done();
        editSent(recipe);
      },
      () => {
        done();
        sentFor = { ...sent, id: similar.id, link: recipe.sourceUrl };
      },
    );
  } catch (e) {
    sessionStorage.removeItem(SENT);
    fatal((e as Error).message, navLinks(s));
  }
}

/** The lines of both, marked: − only in mine, + only in the source. */
const lines = (mine: string[], source: string[]): string =>
  `<ul class="diff">${diffLines(mine, source)
    .map(l =>
      l.in === 'both'
        ? `<li>${esc(l.text)}</li>`
        : l.in === 'mine'
          ? `<li class="old"><span>−</span> ${esc(l.text)}</li>`
          : `<li class="new"><span>+</span> ${esc(l.text)}</li>`,
    )
    .join('')}</ul>`;

export async function viewCompare(id: string, link: string | null = null): Promise<void> {
  const mine = ++viewing,
    hash = location.hash;
  const here = (): boolean => mine === viewing && location.hash === hash;
  const s = await getSession();
  if (s === 'away' || !here()) return;
  if (s === 'down') {
    fatal(tx('common.serverDown'));
    return;
  }
  if (!s.signedIn) {
    go(loginUrl(s).slice(1));
    return;
  }
  if (sentFor?.id !== id || sentFor.link !== link) sentFor = null;
  // The original, never a translation: it is what the source is compared with.
  const read = (): Promise<Recipe> => api<Recipe>('GET', `/recipes/${encodeURIComponent(id)}?v=original`);
  let r: Recipe;
  try {
    r = await read();
  } catch (e) {
    if (here()) fatal((e as Error).message, navLinks(s));
    return;
  }
  if (!here()) return;
  if (!r.canEdit) {
    fatal(tx('edit.notYours'), navLinks(s));
    return;
  }
  document.title = `${tx('compare.title')} · ${tx('layout.appName')}`;
  if (link && (link === r.sourceUrl || !/^https?:\/\//i.test(link))) link = null;
  const page = link ?? r.sourceUrl;
  const open = page ? `<a href="${esc(page)}" target="_blank" rel="noopener">${h('compare.openSource')}</a>` : '';
  app.innerHTML =
    top(navLinks(s)) +
    `<main class="wrap narrow"><h1>${h('compare.title')}</h1>
    <p><a href="#r=${encodeURIComponent(id)}"><b>${esc(r.title)}</b></a>${open ? ' · ' + open : ''}</p>
    <div class="card mt" id="cmp"><p class="hint" role="status">${h('compare.reading')}</p></div></main>${footer()}`;
  const box = $('#cmp');
  try {
    const source = await api<SourceRead>(
      'POST',
      `/recipes/${encodeURIComponent(id)}/source`,
      sentFor ? { page: sentFor.page, recipe: sentFor.recipe } : link ? { url: link } : {},
    );
    if (here()) draw(source);
  } catch (e) {
    if (!here()) return;
    box.innerHTML = `<p class="err" role="alert">${esc((e as Error).message)}</p>`;
    if (browserMay(e)) {
      box.insertAdjacentHTML('beforeend', sendHelp(false));
      bindSendHelp();
    }
  }

  function draw(source: SourceRead): void {
    const { differs, otherLang, missing } = compareSource(r, source);
    const l: Lang = r.lang ?? langOf(lang());
    const change = (a: string, b: string): string => `<small>${esc(a || '—')} → <b>${esc(b)}</b></small>`;
    const time = (n: number | null): string => (n ? duration(n) : '');
    const what: Record<SourcePart, () => [string, string, string?]> = {
      photo: () => [
        h('edit.photo'),
        r.photos.length ? `<small>${h('compare.photoAdded')}</small>` : '',
        `<div class="phs"><img src="${esc(source.photoUrl)}" alt="" referrerpolicy="no-referrer"></div>`,
      ],
      servings: () => [h('recipe.servings'), change(r.servings ? servingsText(r.servings) : '', servingsText(source.servings!))],
      prep: () => [h('recipe.prep'), change(time(r.prep), time(source.prep))],
      cook: () => [h('recipe.cook'), change(time(r.cook), time(source.cook))],
      ingredients: () => [h('recipe.ingredients'), '', lines(ingredientLines(r.ingredients, l), ingredientLines(source.ingredients, l))],
      steps: () => [h('edit.steps'), '', lines(r.steps, source.steps)],
    };
    const row = (p: SourcePart): string => {
      const [name, small, more] = what[p]();
      return `<li><label class="chk"><input type="checkbox" data-part="${p}"><span><b>${name}</b>${small}</span></label>${more ?? ''}</li>`;
    };
    const texts = differs.includes('ingredients') || differs.includes('steps');
    box.innerHTML = `${differs.length ? `<p class="hint">${h('compare.hint')}</p>` : `<p class="lead">${h('compare.same')}</p>`}
      ${source.fromText ? `<p class="hint">${fromText(source)}</p>` : ''}
      ${otherLang ? `<p class="hint">${h('compare.otherLang', { lang: langName(source.lang!) })}</p>` : ''}
      ${missing.length ? `<p class="hint">${h('compare.missing', { list: missing.map(k => tx(k === 'steps' ? 'edit.steps' : 'recipe.ingredients')).join(', ') })}</p>` : ''}
      ${texts ? `<p class="hint">${h('compare.legend')}</p>` : ''}
      ${differs.length ? `<ul class="bulk cmp">${differs.map(row).join('')}</ul>` : ''}
      ${link ? `<p class="mt">${h('compare.linkHint', { site: site(link) })}${r.sourceUrl ? ' ' + h('compare.linkReplace', { source: r.source || site(r.sourceUrl) }) : ''}</p>` : ''}
      ${differs.length || link ? `<p class="err" id="err" role="alert"></p><button class="btn big" id="take" ${link ? '' : 'disabled'}>${h(link ? 'compare.linkTake' : 'compare.take')}</button>` : ''}`;
    if (!differs.length && !link) return;
    const boxes = $$<HTMLInputElement>('[data-part]', box),
      take = $<HTMLButtonElement>('#take');
    for (const b of boxes)
      b.onchange = () => {
        take.disabled = !link && !boxes.some(x => x.checked);
      };
    take.onclick = async () => {
      const parts = boxes.filter(b => b.checked).map(b => b.dataset.part as SourcePart);
      for (const b of [take, ...boxes]) b.disabled = true;
      $('#err').textContent = '';
      try {
        // Changed since it was compared (another tab, another person): what was ticked may not hold any more.
        const now = await read();
        if (now.updated !== r.updated) {
          r = now;
          if (here()) {
            toast(tx('compare.changed'), 5000);
            draw(source);
          }
          return;
        }
        // The photo first: were it to fail, nothing is changed and the ticks stay.
        if (parts.includes('photo')) await api('POST', `/recipes/${encodeURIComponent(id)}/photo`, { url: source.photoUrl });
        if (link || parts.some(p => p !== 'photo'))
          await api('PUT', '/recipes/' + encodeURIComponent(id), taken(r, source, parts, otherLang, link));
        sentFor = null;
        if (link) undecided.delete(link);
        toast(tx('compare.taken'));
        if (here()) go('r=' + encodeURIComponent(id));
      } catch (e) {
        if (!here()) return;
        $('#err').textContent = (e as Error).message;
        for (const b of [take, ...boxes]) b.disabled = false;
      }
    };
  }
}

const site = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/**
 * The recipe as the editor would send it, with these parts of its source, and its new source's address (link). The
 * source's name follows it, but for a name written without an address (« Grandma »). Its sharing is not sent: it stays.
 */
function taken(r: Recipe, source: SourceRead, parts: SourcePart[], otherLang: boolean, link: string | null): RecipeInput {
  const has = (p: SourcePart): boolean => parts.includes(p);
  return {
    title: r.title,
    summary: r.summary,
    author: r.author,
    lang: r.lang,
    notes: r.notes,
    source: link && (r.sourceUrl || !r.source) ? source.source : r.source,
    sourceUrl: link ?? r.sourceUrl,
    tags: r.tags,
    public: r.public,
    servings: has('servings') ? source.servings : r.servings,
    // The yield says the servings in words: it follows them, in the recipe's language only.
    yield: has('servings') && !otherLang && r.yield ? source.yield : r.yield,
    prep: has('prep') ? source.prep : r.prep,
    cook: has('cook') ? source.cook : r.cook,
    ingredients: has('ingredients') ? source.ingredients : r.ingredients,
    steps: has('steps') ? source.steps : r.steps,
  };
}
