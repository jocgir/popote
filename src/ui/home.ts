// Signed in, the recipes: the home page (#, a search box, the latest recipes and a grid of categories made from the
// tags, each with a count and a photo that changes now and then: rotate.ts), a category's list (#c=<tag>), search
// results (#q=…) and every recipe (#all).
// « Select » on the latest recipes and on each list changes several of one's recipes at once (select.ts).
// A row of filters on each (all, mine, each group with its sub-groups, public) narrows everything, categories
// included; on the lists, « Sharing » beside it shows one's own recipes that are not shared (with a group, with anyone)
// or not public. The server filters and sends a page at a time (server/lists.ts). Signed out, the welcome page: what the
// app is, signing in, and the public recipes. Explore (#explore) lists the public recipes for everyone.
import type { ExploreView, FilterGroup, HomeView, ListView, RecipeCard, SessionView } from '../../shared/api.ts';
import { $, app, esc, toast } from './dom.ts';
import { api } from './api.ts';
import { top, footer, potArt, fatal } from './layout.ts';
import { getSession, navLinks, loginUrl } from './session.ts';
import { card, cardList, PLATE } from './cards.ts';
import { go } from './nav.ts';
import { h, tx, lang } from './lang.ts';
import { tagLabel } from './tags.ts';
import { importLinks } from './importlinks.ts';
import { bindPaste, pasteButton } from './paste.ts';
import { importHash } from '../../shared/address.ts';
import { setBrowse } from './browse.ts';
import { wireSelect } from './select.ts';
import { followTitles } from './titles.ts';
import { firstPhotos, photosOf, rotateTiles } from './rotate.ts';
import { locale } from 'descaps-common/i18n';

const explore = (q: string): Promise<ExploreView> =>
  api<ExploreView>('GET', '/explore' + (q.trim() ? '?q=' + encodeURIComponent(q.trim()) : ''));

function down(): void {
  app.innerHTML =
    top() +
    `<main class="wrap narrow"><div class="card center"><h2>${h('home.down')}</h2>
    <p class="hint">${h('home.downHint')}</p><button class="btn mt" id="retry">${h('home.retry')}</button></div></main>${footer()}`;
  $('#retry').onclick = () => location.reload();
}

/** The welcome page, signed out: the pitch, signing in, and the public recipes. */
async function welcome(s: SessionView): Promise<void> {
  const hero = `<div class="hero"><div><h1>${h('home.headline')}</h1><p>${h('home.pitch')}</p>
    <ul class="pts"><li>${h('home.point.family')}</li><li>${h('home.point.public')}</li><li>${h('home.point.scale')}</li><li>${h('home.point.import')}</li></ul>
    ${
      s.enabled && s.login
        ? `<a class="btn big gold mt" href="${esc(loginUrl(s))}">${h('home.login')}</a><p class="sub">${h('home.loginHint')}</p>`
        : `<p class="sub">${h('home.noLogin')}</p>`
    }</div><div class="art">${potArt()}</div></div>`;
  app.innerHTML =
    top(navLinks(s), hero) + `<main class="wrap"><h2>${h('home.latest')}</h2><div id="list" class="mt"></div></main>${footer()}`;
  const { recipes } = await explore('').catch((): ExploreView => ({ recipes: [] }));
  cardList($('#list'), recipes, { showAuthor: true, empty: tx('explore.empty'), search: explore });
}

/** Explore: the public recipes, searched on the server. */
export async function viewExplore(q = ''): Promise<void> {
  const s = await getSession();
  if (s === 'away') return;
  if (s === 'down') {
    down();
    return;
  }
  document.title = `${tx('nav.explore')} · ${tx('layout.appName')}`;
  app.innerHTML =
    top(navLinks(s, 'explore')) +
    `<main class="wrap"><div class="head"><h1>${h('explore.title')}</h1><p class="hint">${h('explore.hint')}</p></div>
    <div id="list" class="mt"><p class="empty">${h('common.loading')}</p></div></main>${footer()}`;
  try {
    const { recipes, titles } = await explore(q);
    cardList($('#list'), recipes, { showAuthor: true, empty: tx('explore.empty'), search: explore, q, titles });
  } catch (e) {
    fatal((e as Error).message, navLinks(s));
  }
}

/** Where the recipes view is: its filter, and a category, a search or every recipe (else the home page). */
export interface Place {
  f: string;
  /** On a list, the « Sharing » choice (RecipeSharing), among my own recipes: f is then mine. */
  sh?: string;
  c?: string;
  q?: string;
  all?: boolean;
}
/** The hash of a place. */
const hashOf = (p: Place): string => {
  const x = new URLSearchParams();
  if (p.c !== undefined) x.set('c', p.c);
  else if (p.q) x.set('q', p.q);
  else if (p.all) x.set('all', '');
  x.set('f', p.f);
  if (p.sh) x.set('sh', p.sh);
  return x.toString().replace(/=(&|$)/g, '$1');
};
/** The filter chosen last stays chosen while the tab is open, so going back home keeps it. */
const FILTER = 'popote-filter';
export const placeFrom = (x: URLSearchParams): Place => {
  const isList = x.has('c') || !!x.get('q') || x.has('all'),
    sh = (isList && x.get('sh')) || undefined;
  const f = sh ? 'mine' : x.get('f') || (isList || x.has('q') ? 'all' : sessionStorage.getItem(FILTER) || 'all');
  return { f, sh, c: x.has('c') ? x.get('c') || '' : undefined, q: x.get('q') || undefined, all: x.has('all') };
};

/** A tag as a title, in the page's language: « pains » → « Breads »; no tag at all has its own name. */
const tagName = (t: string): string => {
  const l = t ? tagLabel(t) : '';
  return l ? l.charAt(0).toLocaleUpperCase(locale(lang())) + l.slice(1) : tx('home.untagged');
};
/** Categories by their name in the page's language, those without a tag last. */
const byName = <T extends { tag: string }>(list: T[]): T[] =>
  [...list].sort((a, b) => (a.tag ? 0 : 1) - (b.tag ? 0 : 1) || tagName(a.tag).localeCompare(tagName(b.tag), locale(lang())));

/** The « Sharing » choices: any, only visible to me, not public, not shared with each of my groups. */
const sharingChoices = (groups: FilterGroup[]): { sh: string; label: string }[] => [
  { sh: '', label: tx('sharing.any') },
  { sh: 'none', label: tx('sharing.none') },
  { sh: 'private', label: tx('sharing.private') },
  ...groups.map(g => ({ sh: 'no:' + g.id, label: tx('sharing.not', { group: g.name }) })),
];
/**
 * « Sharing », at the end of a list's row of filters: a menu, as it is seldom used. It concerns my own recipes, so it
 * chooses « mine ». A chip as wide as its choice, with the menu itself over it, unseen: a menu alone would take the
 * width of its longest choice, a whole line on a phone.
 */
const sharingMenu = (groups: FilterGroup[], p: Place): string => {
  const choices = sharingChoices(groups),
    chosen = p.sh && choices.find(c => c.sh === p.sh);
  return `<span class="chip menu"${chosen ? ' data-on' : ''}><span aria-hidden="true">${esc(chosen ? chosen.label : tx('sharing.label'))}</span>
    <select id="sharing" aria-label="${h('sharing.label')}">${choices
      .map(c => `<option value="${esc(c.sh)}"${c.sh === (p.sh || '') ? ' selected' : ''}>${esc(c.label)}</option>`)
      .join('')}</select></span>`;
};
/** The menu was just used: it takes the focus again once the list is drawn (the arrow keys go through its choices). */
let choosing = false;
function wireSharing(p: Place): void {
  const menu = $<HTMLSelectElement>('#sharing');
  menu.onchange = () => {
    choosing = true;
    go(hashOf({ ...p, f: 'mine', sh: menu.value || undefined }));
  };
  if (choosing) menu.focus();
  choosing = false;
}
/** Why a list is empty: with a « Sharing » choice, the good news (but for a search, which may just have found nothing). */
const emptyList = (groups: FilterGroup[], p: Place): string =>
  !p.sh || p.q
    ? h('list.none')
    : p.sh === 'none'
      ? h('sharing.empty.none')
      : p.sh === 'private'
        ? h('sharing.empty.private')
        : h('sharing.empty.not', { group: groups.find(g => 'no:' + g.id === p.sh)?.name ?? '' });

/**
 * The row of filters: all, mine, each group followed by its sub-groups, public; `more` at its end. Links: they keep the
 * place, but for the « Sharing » choice, which only goes with mine.
 */
function chips(filters: FilterGroup[], p: Place, more = ''): string {
  const chip = (f: string, label: string, sub = false): string =>
    `<a class="chip${sub ? ' sub' : ''}" href="#${esc(hashOf({ ...p, f, sh: undefined }))}" aria-pressed="${p.f === f}">${esc(label)}</a>`;
  return `<nav class="chips filters" aria-label="${h('filter.label')}">${chip('all', tx('filter.all'))}${chip('mine', tx('filter.mine'))}
    ${filters.map(g => `<span class="fgroup">${chip('g:' + g.id, g.name)}${g.subgroups.map(s => chip('s:' + s.id, s.name, true)).join('')}</span>`).join('')}
    ${chip('public', tx('filter.public'))}${more}</nav>`;
}
/** The search box: searching goes to the results, in the same filter (« Sharing » included: without words, all it shows). */
const searchBox = (q = ''): string => `<form class="find" id="find" role="search"><input type="search" id="q" value="${esc(q)}"
  placeholder="${h('list.search')}" aria-label="${h('list.search')}"></form>`;
function wireSearch(p: Place): void {
  $<HTMLFormElement>('#find').onsubmit = e => {
    e.preventDefault();
    const q = $<HTMLInputElement>('#q').value.trim();
    go(hashOf(q ? { f: p.f, sh: p.sh, q } : { f: p.f, sh: p.sh, all: !!p.sh }));
  };
}
const filterParam = (p: Place): string => 'filter=' + encodeURIComponent(p.f);
const cards = (list: RecipeCard[]): string => list.map(r => card(r, !r.mine)).join('');
/** « Select », when some of the recipes shown are one's to change. */
const selectButton = (list: RecipeCard[]): string =>
  list.some(r => r.canEdit) ? `<button type="button" class="btn ghost sm" id="select">${h('select.start')}</button>` : '';
function wireSelecting(host: string, shown: () => RecipeCard[], done: () => void, loadAll?: () => Promise<void>): void {
  const button = document.querySelector<HTMLButtonElement>('#select');
  if (button) wireSelect({ button, host: $(host), cards: shown, done, loadAll });
}

/** The recipes view, signed in: the home page or a list, in a filter. Signed out, the welcome page. */
export async function viewRecipes(p: Place): Promise<void> {
  const s = await getSession();
  if (s === 'away') return;
  if (s === 'down') {
    down();
    return;
  }
  if (!s.email) {
    document.title = tx('layout.appName');
    await welcome(s);
    return;
  }
  sessionStorage.setItem(FILTER, p.f);
  if (p.c !== undefined || p.q || p.all) await list(s, p);
  else await home(s, p);
}

async function home(s: SessionView, p: Place): Promise<void> {
  document.title = `${tx('nav.recipes')} · ${tx('layout.appName')}`;
  app.innerHTML =
    top(navLinks(s, 'recipes')) +
    `<main class="wrap"><div class="head"><h1>${h('home.title')}</h1>
    <p class="hint">${h('home.hint')}</p></div><div id="body"><p class="empty">${h('common.loading')}</p></div></main>${footer()}`;
  let v: HomeView;
  try {
    v = await api<HomeView>('GET', '/home?' + filterParam(p));
  } catch (e) {
    // A filter that is no longer one's own (a group left): back to all.
    if (p.f !== 'all') {
      sessionStorage.removeItem(FILTER);
      go('f=all');
      return;
    }
    fatal((e as Error).message, navLinks(s));
    return;
  }
  const tiles = byName(v.categories),
    photos = tiles.map(photosOf),
    first = firstPhotos(photos);
  // No recipe yet: the imports are offered here too; otherwise they are only on the new recipe's page (edit.ts).
  const importing = !v.total && (p.f === 'all' || p.f === 'mine'),
    empty = importing ? `${h('home.empty')}<br>${importLinks()}` : h('home.emptyFilter');
  $('#body').innerHTML = `${chips(v.filters, p)}${searchBox()}
    ${
      v.total
        ? `<div class="row between hsec"><h2>${h('home.recent')}</h2>${selectButton(v.recent)}</div><div class="recent" id="recent">${cards(v.recent)}</div>
      <div class="row between hsec"><h2>${h('home.categories')}</h2><a href="#${esc(hashOf({ f: p.f, all: true }))}">${h('home.seeAll', { n: v.total })}</a></div>
      <div class="tiles" id="tiles">${tiles
        .map(
          (c, i) => `<a class="tile" href="#${esc(hashOf({ f: p.f, c: c.tag }))}">
        <span class="ph">${first[i] ? `<img src="${esc(first[i])}" alt="" loading="lazy">` : PLATE}</span>
        <span class="tx"><b>${esc(tagName(c.tag))}</b><small>${h('home.count', { n: c.count })}</small></span></a>`,
        )
        .join('')}</div>`
        : `<p class="empty mt">${empty}</p>${importing ? `<p>${pasteButton()}</p>` : ''}`
    }`;
  // A recipe opened from the latest ones goes on to the next of them.
  setBrowse(v.recent);
  if (v.titles) followTitles($('#recent'), () => v.recent).add(v.titles);
  if (v.total) rotateTiles($('#tiles'), photos, first);
  if (importing)
    bindPaste(
      address => go(importHash(address)),
      why => {
        // The new recipe's page has the field to paste into.
        toast(why, 6000);
        go('new');
      },
    );
  wireSearch(p);
  wireSelecting(
    '#recent',
    () => v.recent,
    () => home(s, p),
  );
}

async function list(s: SessionView, p: Place): Promise<void> {
  const title = p.c !== undefined ? tagName(p.c) : p.q ? tx('list.results', { q: p.q }) : tx('list.all');
  document.title = `${title} · ${tx('layout.appName')}`;
  app.innerHTML =
    top(navLinks(s, 'recipes')) +
    `<main class="wrap"><div class="head"><a href="#${esc(hashOf({ f: p.f }))}">${h('list.back')}</a>
    <h1>${esc(title)}</h1></div><div id="body"><p class="empty">${h('common.loading')}</p></div></main>${footer()}`;
  const query =
    filterParam(p) +
    (p.sh ? '&sharing=' + encodeURIComponent(p.sh) : '') +
    (p.c !== undefined ? '&tag=' + encodeURIComponent(p.c) : '') +
    (p.q ? '&q=' + encodeURIComponent(p.q) : '');
  let page: ListView;
  try {
    page = await api<ListView>('GET', '/recipes?' + query);
  } catch (e) {
    if (p.f !== 'all') {
      sessionStorage.removeItem(FILTER);
      go(hashOf({ ...p, f: 'all', sh: undefined }));
      return;
    }
    fatal((e as Error).message, navLinks(s));
    return;
  }
  const groups = page.filters || [];
  $('#body').innerHTML = `${chips(groups, p, sharingMenu(groups, p))}${searchBox(p.q)}
    ${selectButton(page.recipes) ? `<div class="row selrow">${selectButton(page.recipes)}</div>` : ''}
    <div class="grid" id="cards">${page.recipes.length ? cards(page.recipes) : `<p class="empty">${emptyList(groups, p)}</p>`}</div>
    <div class="center mt"><button class="btn ghost" id="more" ${page.next ? '' : 'hidden'}>${h('list.more')}</button></div>`;
  wireSearch(p);
  wireSharing(p);
  // A recipe opened from this list goes on to the next of it, loading more pages as needed (src/ui/browse.ts).
  const shown = [...page.recipes];
  setBrowse(shown, { query, next: page.next });
  const titles = followTitles($('#cards'), () => shown);
  titles.add(page.titles);
  // The next page, added below: the server starts after the last one shown.
  let next = page.next;
  const more = $<HTMLButtonElement>('#more');
  const loadPage = async (limit?: number): Promise<void> => {
    if (!next) return;
    const n = await api<ListView>('GET', `/recipes?${query}&cursor=${encodeURIComponent(next)}${limit ? '&limit=' + limit : ''}`);
    // A title translated since may have moved a recipe already shown further down the list: once is enough.
    const added = n.recipes.filter(r => !shown.some(x => x.id === r.id));
    $('#cards').insertAdjacentHTML('beforeend', cards(added));
    next = n.next;
    shown.push(...added);
    setBrowse(shown, { query, next });
    titles.add(n.titles);
    more.hidden = !next;
  };
  more.onclick = async () => {
    more.disabled = true;
    try {
      await loadPage();
    } catch (e) {
      fatal((e as Error).message, navLinks(s));
      return;
    }
    more.disabled = false;
  };
  // « Select all » takes the whole list: the pages not loaded yet come first, the largest the server sends.
  wireSelecting(
    '#cards',
    () => shown,
    () => list(s, p),
    async () => {
      while (next) await loadPage(100);
    },
  );
}
