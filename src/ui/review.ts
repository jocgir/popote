// « Review categories » (#review, from the account menu): the recipes one may edit whose title and ingredients call for
// categories they do not have (server/review.ts: the editor's rules, no AI). A tap on a suggestion accepts it, its ×
// dismisses it for good; « Accept all the sure ones » asks first, with how many. The other filter: the recipes
// without any category, each with its suggestions and the category picker (existing ones only).
import type { BulkAction, ReviewRecipe, ReviewView } from '../../shared/api.ts';
import { sureTags } from '../../shared/tagrules.ts';
import { locale } from 'descaps-common';
import { $, $$, app, esc, toast } from './dom.ts';
import { api, ApiError } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { getSession, navLinks, loginUrl, forget } from './session.ts';
import { go } from './nav.ts';
import { h, lang, tx } from './lang.ts';
import { loadTags, tagLabel } from './tags.ts';
import { applyBulk, ask, reportBulk } from './select.ts';
import { tagPicker } from './tagpicker.ts';

/** The filter, kept when one opens a recipe and comes back. */
let bare = false;
/** The view drawn last: an older one draws nothing more. */
let viewing = 0;

const offered = (r: ReviewRecipe): string[] => [...r.apply, ...r.suggest];

/** A suggestion: its name accepts it, its × dismisses it; a sure one has a plain border, a possible one a dashed one. */
const offer = (r: ReviewRecipe, tag: string): string => `<span class="sugg${r.apply.includes(tag) ? ' sure' : ''}">
    <button type="button" data-add="${esc(tag)}" aria-label="${h('edit.tagAdd', { name: tagLabel(tag) })} : ${esc(r.title)}">+ ${esc(tagLabel(tag))}</button><button
      type="button" data-dismiss="${esc(tag)}" aria-label="${h('review.dismiss', { name: tagLabel(tag) })} : ${esc(r.title)}" title="${h('review.dismiss', { name: tagLabel(tag) })}">×</button></span>`;

const line = (r: ReviewRecipe): string => `<li data-id="${esc(r.id)}"><a href="#r=${encodeURIComponent(r.id)}">${esc(r.title)}</a>
    ${r.tags.length ? `<small>${esc(r.tags.map(tagLabel).join(' · '))}</small>` : ''}
    <div class="suggs">${offered(r)
      .map(t => offer(r, t))
      .join('')}${
      !bare
        ? ''
        : `<button class="btn sm ghost" type="button" data-choose aria-label="${h('review.choose')} : ${esc(r.title)}">${h('review.choose')}</button>`
    }</div></li>`;

export async function viewReview(): Promise<void> {
  const mine = ++viewing;
  const here = (): boolean => mine === viewing && /^#review\b/.test(location.hash);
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
  document.title = `${tx('review.title')} · ${tx('layout.appName')}`;
  app.innerHTML =
    top(navLinks(s, 'account')) +
    `<main class="wrap narrow"><h1>${h('review.title')}</h1>
    <div class="card mt" id="review"><p class="hint" role="status">${h('common.loading')}</p></div></main>${footer()}`;
  const box = $('#review');
  let recipes: ReviewRecipe[] = [];

  /** An error: a session ended elsewhere goes to signing in, else it is said. */
  const failed = (e: unknown): void => {
    if (!here()) return;
    if (e instanceof ApiError && e.status === 401) {
      forget();
      go(loginUrl(s).slice(1));
      return;
    }
    toast((e as Error).message, 6000, true);
  };
  /** Every page of the list, then shown by title. */
  const load = async (): Promise<void> => {
    try {
      const all: ReviewRecipe[] = [];
      let cursor: string | null = '';
      while (cursor !== null) {
        const v: ReviewView = await api<ReviewView>('GET', '/categories/review' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''));
        if (!here()) return;
        all.push(...v.recipes);
        cursor = v.next;
      }
      recipes = all.sort((a, b) => new Intl.Collator(locale(lang())).compare(a.title, b.title));
      draw();
    } catch (e) {
      failed(e);
      if (here()) box.innerHTML = `<p class="err" role="alert">${esc((e as Error).message)}</p>`;
    }
  };
  const listed = (): ReviewRecipe[] => recipes.filter(r => (bare ? !r.tags.length : offered(r).length));

  const draw = (): void => {
    const some = recipes.filter(r => offered(r).length).length,
      none = recipes.filter(r => !r.tags.length).length;
    const rows = listed(),
      sure = bare ? [] : rows.filter(r => sureTags(r).length);
    box.innerHTML = `<div class="row rvhead"><button class="chip" type="button" data-bare="" aria-pressed="${!bare}">${h('review.suggested', { n: some })}</button>
        <button class="chip" type="button" data-bare="1" aria-pressed="${bare}">${h('review.untagged', { n: none })}</button>
        ${sure.length ? `<button class="btn sm" type="button" data-all>${h('review.acceptAll')}</button>` : ''}</div>
      ${rows.length ? `<ul class="bulk review">${rows.map(line).join('')}</ul>` : `<p class="lead">${h('review.none')}</p>`}`;
    for (const b of $$<HTMLButtonElement>('[data-bare]', box))
      b.onclick = () => {
        bare = !!b.dataset.bare;
        draw();
        box.querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
      };
    const all = box.querySelector<HTMLButtonElement>('[data-all]');
    if (all) all.onclick = () => void acceptAll(sure);
  };

  /** Draws one recipe again after a change; the keyboard's place stays there, or goes to the next one. */
  const redraw = (r: ReviewRecipe): void => {
    const at = $$('li[data-id]', box).findIndex(li => li.dataset.id === r.id);
    draw();
    const lines = $$('li[data-id]', box);
    const li = lines.find(x => x.dataset.id === r.id) ?? lines[Math.min(Math.max(at, 0), lines.length - 1)];
    (li?.querySelector<HTMLElement>('button') ?? box.querySelector<HTMLElement>('[aria-pressed=true]'))?.focus({ preventScroll: true });
  };
  /** One recipe's change, its buttons waiting meanwhile: whether it was made. */
  const change = async (r: ReviewRecipe, action: BulkAction, tags: string[]): Promise<boolean> => {
    const li = $$('li[data-id]', box).find(x => x.dataset.id === r.id);
    const buttons = li ? $$<HTMLButtonElement>('button', li) : [];
    for (const b of buttons) b.disabled = true;
    try {
      const done = await applyBulk([r.id], { action, tags });
      if (!done.failed.length) return here();
      if (here()) toast(done.failed[0].error, 6000, true);
    } catch (e) {
      failed(e);
    }
    for (const b of buttons) b.disabled = false;
    return false;
  };
  const without = (r: ReviewRecipe, tags: string[]): void => {
    r.apply = r.apply.filter(t => !tags.includes(t));
    r.suggest = r.suggest.filter(t => !tags.includes(t));
  };
  const accept = async (r: ReviewRecipe, tags: string[]): Promise<void> => {
    if (!(await change(r, 'tag', tags))) return;
    r.tags = [...new Set([...r.tags, ...tags])];
    without(r, tags);
    redraw(r);
  };
  const dismiss = async (r: ReviewRecipe, tag: string): Promise<void> => {
    if (!(await change(r, 'dismiss', [tag]))) return;
    without(r, [tag]);
    redraw(r);
  };
  const choose = async (r: ReviewRecipe): Promise<void> => {
    let picker: ReturnType<typeof tagPicker> | null = null;
    const tags = await ask<string[]>(
      r.title,
      `<label for="reviewTags">${h('edit.tags')}</label><div class="bulktags"></div>`,
      tx('select.apply'),
      () => {
        const chosen = picker!.value();
        return chosen.length && !picker!.pending() ? chosen : tx('select.tagNone');
      },
      d => {
        picker = tagPicker(d.querySelector<HTMLElement>('.bulktags')!, 'reviewTags', [], true);
        picker.offer(offered(r));
        setTimeout(() => picker!.focus(), 50);
      },
    );
    if (tags && here()) await accept(r, tags);
  };
  const acceptAll = async (sure: ReviewRecipe[]): Promise<void> => {
    const c = sure.reduce((n, r) => n + sureTags(r).length, 0);
    const yes = await ask(
      tx('review.confirm', { c, n: sure.length }),
      `<p>${h('review.confirmHint')}</p>`,
      tx('review.accept'),
      () => true as const,
    );
    if (!yes || !here()) return;
    for (const b of $$<HTMLButtonElement>('button', box)) b.disabled = true;
    try {
      reportBulk(
        await applyBulk(
          sure.map(r => r.id),
          { action: 'sure' },
        ),
      );
    } catch (e) {
      failed(e);
    }
    if (here()) await load();
  };
  box.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLButtonElement>('li[data-id] button');
    const r = b && recipes.find(x => x.id === b.closest<HTMLElement>('li')!.dataset.id);
    if (!b || !r) return;
    if (b.dataset.add) void accept(r, [b.dataset.add]);
    else if (b.dataset.dismiss) void dismiss(r, b.dataset.dismiss);
    else void choose(r);
  });
  // The categories as they are now: the picker's, and their names.
  await loadTags(true);
  if (here()) await load();
}
