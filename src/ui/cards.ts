// A list of recipe cards, with a search box and tag filters. Searching filters the list already loaded; Explore and the
// welcome page ask the server instead (search()). The signed-in lists are paged by the server (home.ts).
import type { ExploreView, RecipeCard, TitlesView } from '../../shared/api.ts';
import { $, $$, esc, duration } from './dom.ts';
import { h, lang } from './lang.ts';
import { locale } from 'descaps-common/i18n';
import { tagLabel } from './tags.ts';
import { setBrowse } from './browse.ts';
import { followTitles } from './titles.ts';

export const PLATE = `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="34" r="22" fill="currentColor" opacity=".18"/><circle cx="32" cy="34" r="14" fill="currentColor" opacity=".22"/><path d="M10 12v14M14 12v14M18 12v14M10 26c0 3 8 3 8 0M14 26v28M50 12c-6 4-6 16 0 18v24" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round" opacity=".5"/></svg>`;

/** Where the recipe stands: private, shared with a group, public; in « Not shared with … », shared with a part of it. */
export const badge = (r: Pick<RecipeCard, 'public' | 'shared' | 'partly' | 'mine'>): string =>
  r.public || r.partly
    ? `${r.public ? `<span class="tag pub">${h('recipe.public')}</span>` : ''}${r.partly ? `<span class="tag fam">${h('recipe.partly')}</span>` : ''}`
    : r.shared
      ? `<span class="tag fam">${h('recipe.shared')}</span>`
      : r.mine
        ? `<span class="tag">${h('recipe.private')}</span>`
        : '';

/** A card: a link to the recipe; in a list one may select from (select.ts), its id, whether one may change it, and its checkbox. */
export const card = (
  r: RecipeCard,
  showAuthor: boolean,
): string => `<a class="rc" href="#r=${encodeURIComponent(r.id)}" data-id="${esc(r.id)}"${r.canEdit ? ' data-sel' : ''}>
  <span class="ck" aria-hidden="true"></span><div class="ph">${r.photo ? `<img src="${esc(r.photo)}" alt="" loading="lazy">` : PLATE}</div>
  <div class="tx"><b>${esc(r.title)}</b>
  <small>${[showAuthor ? esc(r.author) : '', r.time ? esc(duration(r.time)) : ''].filter(Boolean).join(' · ')}</small>
  <span class="bd">${badge(r)}${r.tags
    .slice(0, 3)
    .map(t => `<span class="tag">${esc(tagLabel(t))}</span>`)
    .join('')}</span></div></a>`;

/** The words of a search, without accents or case: « Pâté » finds « pate ». */
const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
const matches = (r: RecipeCard, words: string[], tag: string | null): boolean => {
  if (tag && !r.tags.includes(tag)) return false;
  const hay = fold([r.title, r.summary, r.author, ...r.tags, ...r.tags.map(tagLabel)].join(' '));
  return words.every(w => hay.includes(w));
};

/**
 * A searchable list in `box`: the search field, the tags of the list, the cards. `empty` is shown when the list itself
 * is empty; with `search`, typing asks the server (Explore) instead of filtering. `titles`: those
 * on their way into the page's language.
 */
export function cardList(
  box: HTMLElement,
  list: RecipeCard[],
  o: { showAuthor: boolean; empty: string; search?: (q: string) => Promise<ExploreView>; q?: string; titles?: TitlesView },
): void {
  const tags = [...new Set(list.flatMap(r => r.tags))].sort((a, b) => tagLabel(a).localeCompare(tagLabel(b), locale(lang())));
  let tag: string | null = null,
    items = list,
    waiting = o.titles;
  box.innerHTML = `<div class="find"><input type="search" id="q" placeholder="${h('list.search')}" aria-label="${h('list.search')}" value="${esc(o.q || '')}"></div>
    ${!o.search && tags.length > 1 ? `<div class="chips" role="group" aria-label="${h('list.tags')}">${tags.map(t => `<button type="button" class="chip" data-tag="${esc(t)}" aria-pressed="false">${esc(tagLabel(t))}</button>`).join('')}</div>` : ''}
    <div class="grid" id="cards"></div>`;
  const titles = followTitles($('#cards', box), () => items);
  const draw = (): void => {
    titles.clear();
    const words = fold($<HTMLInputElement>('#q', box).value).split(/\s+/).filter(Boolean);
    const shown = o.search ? items : items.filter(r => matches(r, words, tag));
    // A recipe opened from here goes on to the next of those shown (src/ui/browse.ts).
    setBrowse(shown);
    $('#cards', box).innerHTML = shown.length
      ? shown.map(r => card(r, o.showAuthor)).join('')
      : `<p class="empty">${list.length || (o.search && $<HTMLInputElement>('#q', box).value.trim()) ? h('list.none') : o.empty}</p>`;
    titles.add(waiting);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  $<HTMLInputElement>('#q', box).addEventListener('input', () => {
    if (!o.search) {
      draw();
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const found = await o.search!($<HTMLInputElement>('#q', box).value).catch(() => null);
      if (found) ({ recipes: items, titles: waiting } = found);
      draw();
    }, 250);
  });
  for (const b of $$<HTMLButtonElement>('[data-tag]', box))
    b.onclick = () => {
      tag = tag === b.dataset.tag ? null : b.dataset.tag || null;
      for (const x of $$<HTMLButtonElement>('[data-tag]', box)) x.setAttribute('aria-pressed', String(x.dataset.tag === tag));
      draw();
    };
  draw();
}
