// Choosing several recipes of a list to change them at once (POST /api/recipes/bulk, server/bulk.ts): « Select » turns
// the cards into checkboxes (a tap or a click ticks a card instead of opening it), with « Select all », « None » and
// the count in a bar at the bottom, and the actions: make public or private and share with more people (the recipes
// one owns), add categories or remove one (those one may edit). « Select all » first loads the pages of the list not loaded yet. Cards one may not change are shown dimmed and cannot be ticked.
// Making recipes public asks first, with a word about those imported from the web. Escape, « Cancel » or leaving the
// page ends the selection; so does an action, after which the list is drawn again.
//
// The cards stay links: outside the selection, opening one still goes on to the next of the list (browse.ts).
import type { BulkRequest, BulkResult, RecipeCard, ShareGroup } from '../../shared/api.ts';
import { $$, esc, toast } from './dom.ts';
import { api } from './api.ts';
import { h, lang, tx } from './lang.ts';
import { sharePicker, wirePickers, pickerValue } from './share.ts';
import { tagPicker } from './tagpicker.ts';
import { loadTags, tagLabel } from './tags.ts';
import { locale } from 'descaps-common';

/** Recipes per request (the server's MAX_BULK): a larger selection goes in several. */
const CHUNK = 100;

export interface SelectOptions {
  /** The « Select » button. */
  button: HTMLButtonElement;
  /** Where the cards are (more may be added while selecting: « More »). */
  host: HTMLElement;
  /** The recipes loaded in the list, for who owns which. */
  cards: () => RecipeCard[];
  /** After an action: draws the list again. */
  done: () => void;
  /** A paged list: loads its pages not loaded yet, for « Select all ». */
  loadAll?: () => Promise<void>;
}

export function wireSelect(o: SelectOptions): void {
  o.button.onclick = () => start(o);
}

function start(o: SelectOptions): void {
  const chosen = new Set<string>();
  const main = o.host.closest('main') ?? document.body;
  const bar = document.createElement('div');
  bar.className = 'selbar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', tx('select.bar'));
  bar.innerHTML = `<div class="selhead"><b aria-live="polite" data-count></b>
      <button type="button" class="link" data-all>${h('select.all')}</button><button type="button" class="link" data-none>${h('select.none')}</button>
      <button type="button" class="btn ghost sm" data-cancel>${h('edit.cancel')}</button></div>
    <div class="selacts"><button type="button" class="btn sm" data-act="public">${h('select.public')}</button>
      <button type="button" class="btn ghost sm" data-act="private">${h('select.private')}</button>
      <button type="button" class="btn ghost sm" data-act="share">${h('select.share')}</button>
      <button type="button" class="btn ghost sm" data-act="tag">${h('select.tag')}</button>
      <button type="button" class="btn ghost sm" data-act="untag">${h('select.untag')}</button></div>`;
  main.append(bar);
  o.host.classList.add('selecting');
  document.body.classList.add('selecting');
  o.button.style.visibility = 'hidden';

  const byId = (): Map<string, RecipeCard> => new Map(o.cards().map(r => [r.id, r]));
  const cardsIn = (): HTMLAnchorElement[] => $$<HTMLAnchorElement>('.rc[data-id]', o.host);
  /** The cards as checkboxes; one that may not be changed, dimmed and out of the way. */
  const sync = (): void => {
    for (const a of cardsIn()) {
      if (a.hasAttribute('data-sel')) {
        a.setAttribute('role', 'checkbox');
        a.setAttribute('aria-checked', String(chosen.has(a.dataset.id!)));
      } else {
        a.setAttribute('aria-disabled', 'true');
        a.tabIndex = -1;
        a.title = tx('select.locked');
      }
    }
    const mine = [...chosen].filter(id => byId().get(id)?.mine).length;
    bar.querySelector('[data-count]')!.textContent = tx('select.count', { n: chosen.size });
    for (const b of $$<HTMLButtonElement>('[data-act]', bar)) {
      b.disabled =
        b.dataset.act === 'tag' ? !chosen.size : b.dataset.act === 'untag' ? ![...chosen].some(id => byId().get(id)?.tags.length) : !mine;
    }
  };
  const toggle = (a: HTMLElement): void => {
    if (!a.hasAttribute('data-sel')) return;
    const id = a.dataset.id!;
    if (chosen.has(id)) chosen.delete(id);
    else chosen.add(id);
    sync();
  };
  // A tap or a click ticks the card instead of opening it; so does the space bar or Enter on it.
  const onClick = (e: MouseEvent): void => {
    const a = (e.target as Element).closest<HTMLElement>('.rc[data-id]');
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    toggle(a);
  };
  const onCardKey = (e: KeyboardEvent): void => {
    const a = (e.target as Element).closest<HTMLElement>('.rc[data-id]');
    if (a && e.key === ' ') {
      e.preventDefault();
      toggle(a);
    }
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      stop();
    }
  };
  const seen = new MutationObserver(sync);
  const stop = (): void => {
    o.host.removeEventListener('click', onClick, true);
    o.host.removeEventListener('keydown', onCardKey);
    document.removeEventListener('keydown', onKey);
    removeEventListener('hashchange', stop);
    seen.disconnect();
    bar.remove();
    o.host.classList.remove('selecting');
    document.body.classList.remove('selecting');
    for (const a of cardsIn()) {
      a.removeAttribute('role');
      a.removeAttribute('aria-checked');
      a.removeAttribute('aria-disabled');
      a.removeAttribute('title');
      a.removeAttribute('tabindex');
    }
    o.button.style.visibility = '';
  };
  o.host.addEventListener('click', onClick, true);
  o.host.addEventListener('keydown', onCardKey);
  document.addEventListener('keydown', onKey);
  addEventListener('hashchange', stop);
  seen.observe(o.host, { childList: true, subtree: true });

  // « Select all »: the whole list, its pages not loaded yet first (they come in below, as with « More »).
  const all = bar.querySelector<HTMLButtonElement>('[data-all]')!;
  all.onclick = async () => {
    if (o.loadAll) {
      all.disabled = true;
      all.textContent = tx('common.loading');
      try {
        await o.loadAll();
      } catch (e) {
        toast((e as Error).message, 6000, true);
      }
      all.textContent = tx('select.all');
      all.disabled = false;
      if (!bar.isConnected) return;
    }
    for (const a of cardsIn()) if (a.hasAttribute('data-sel')) chosen.add(a.dataset.id!);
    sync();
  };
  bar.querySelector<HTMLButtonElement>('[data-none]')!.onclick = () => {
    chosen.clear();
    sync();
  };
  bar.querySelector<HTMLButtonElement>('[data-cancel]')!.onclick = stop;
  for (const b of $$<HTMLButtonElement>('[data-act]', bar))
    b.onclick = async () => {
      const act = b.dataset.act as BulkRequest['action'];
      const cards = byId(),
        all = [...chosen],
        mine = all.filter(id => cards.get(id)?.mine);
      let ids = act === 'tag' ? all : act === 'untag' ? all.filter(id => cards.get(id)?.tags.length) : mine;
      if (!ids.length) return;
      // The owner's actions leave the others as they are: said in each dialog.
      const left = all.length - ids.length;
      const notMine = left ? `<p class="hint">${h('select.notMine', { n: left })}</p>` : '';
      let body: Omit<BulkRequest, 'ids'> | null = null;
      b.disabled = true;
      try {
        if (act === 'public') body = await askPublic(ids.length, ids.filter(id => cards.get(id)?.web).length, notMine);
        else if (act === 'private') body = { action: 'private' };
        else if (act === 'share') body = await askShare(ids.length, notMine);
        else if (act === 'tag') body = await askTags(ids.length);
        else {
          const tag = await askUntag(ids.map(id => cards.get(id)!));
          // Only those that have it: the message then counts what changed.
          if (tag) {
            ids = ids.filter(id => cards.get(id)!.tags.includes(tag));
            body = { action: 'untag', tags: [tag] };
          }
        }
      } finally {
        b.disabled = false;
      }
      if (!body) return;
      for (const x of $$<HTMLButtonElement>('button', bar)) x.disabled = true;
      try {
        reportBulk(await applyBulk(ids, body));
      } catch (e) {
        toast((e as Error).message, 6000, true);
      }
      stop();
      o.done();
    };
  sync();
  bar.querySelector<HTMLButtonElement>('[data-all]')!.focus();
}

/** Sends the selection, a hundred at a time, and puts the answers together. */
export async function applyBulk(ids: string[], body: Omit<BulkRequest, 'ids'>): Promise<BulkResult> {
  const out: BulkResult = { done: [], failed: [] };
  for (let i = 0; i < ids.length; i += CHUNK) {
    const r = await api<BulkResult>('POST', '/recipes/bulk', { ...body, ids: ids.slice(i, i + CHUNK) } satisfies BulkRequest);
    out.done.push(...r.done);
    out.failed.push(...r.failed);
  }
  return out;
}

/** Says how many changed, or how many could not and why. */
export function reportBulk(r: BulkResult): void {
  if (r.failed.length) toast(tx('select.failed', { n: r.failed.length, reason: r.failed[0].error }), 6000, true);
  else toast(tx('select.done', { n: r.done.length }));
}

/**
 * A dialog: a title, its content, « Apply » (or another word) and « Cancel ». `read` gives what to send, or a message
 * to show instead (nothing chosen yet). Resolves to what was read, or null when cancelled.
 */
export function ask<T>(
  title: string,
  content: string,
  ok: string,
  read: (d: HTMLDialogElement) => T | string,
  setup?: (d: HTMLDialogElement) => void,
): Promise<T | null> {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'sdlg';
    d.setAttribute('aria-label', title);
    d.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>${content}<p class="err" role="alert"></p>
      <div class="row mt"><button class="btn" value="ok">${esc(ok)}</button><button class="btn ghost" value="cancel" formnovalidate>${h('edit.cancel')}</button></div></form>`;
    document.body.append(d);
    setup?.(d);
    let answer: T | null = null;
    d.addEventListener('close', () => {
      d.remove();
      resolve(answer);
    });
    d.querySelector('form')!.addEventListener('submit', e => {
      if ((e.submitter as HTMLButtonElement | null)?.value !== 'ok') return;
      const v = read(d);
      if (typeof v === 'string') {
        e.preventDefault();
        d.querySelector('.err')!.textContent = v;
        return;
      }
      answer = v;
    });
    d.showModal();
  });
}

/** « Make 12 recipes public? », with a word on those imported from other sites. */
const askPublic = (n: number, web: number, notMine: string): Promise<Omit<BulkRequest, 'ids'> | null> =>
  ask(
    tx('select.confirmPublic', { n }),
    `<p>${h('select.publicHint', { n })}</p>${web ? `<p class="notice">${h('select.webHint', { n: web })}</p>` : ''}${notMine}`,
    tx('select.public'),
    () => ({ action: 'public' as const }),
  );

/** « Share with… »: the Share dialog's picker for readers, added to whom each one is already shared with. */
async function askShare(n: number, notMine: string): Promise<Omit<BulkRequest, 'ids'> | null> {
  const options = await api<ShareGroup[]>('GET', '/share-options');
  if (!options.length) {
    toast(tx('edit.noGroups'), 5000);
    return null;
  }
  return ask(
    tx('select.shareTitle', { n }),
    `<p class="hint">${h('select.shareHint')}</p>${sharePicker('read', options, [])}${notMine}`,
    tx('select.apply'),
    d => {
      const readers = pickerValue('read', d);
      return readers.length ? { action: 'share' as const, readers } : tx('select.shareNone');
    },
    d => wirePickers(d),
  );
}

/** « Add a category »: the editor's picker (one or more), the categories as they are now. */
async function askTags(n: number): Promise<Omit<BulkRequest, 'ids'> | null> {
  await loadTags(true);
  let picker: ReturnType<typeof tagPicker> | null = null;
  return ask(
    tx('select.tagTitle', { n }),
    `<label for="bulkTags">${h('edit.tags')}</label><div class="bulktags"></div>`,
    tx('select.apply'),
    () => {
      const tags = [...picker!.value(), ...(picker!.pending() ? [picker!.pending()] : [])];
      return tags.length ? { action: 'tag' as const, tags } : tx('select.tagNone');
    },
    d => {
      picker = tagPicker(d.querySelector<HTMLElement>('.bulktags')!, 'bulkTags', []);
      setTimeout(() => picker!.focus(), 50);
    },
  );
}

/** « Remove a category »: one of those the selected recipes have, with how many of them have it. */
async function askUntag(cards: RecipeCard[]): Promise<string | null> {
  const counts = new Map<string, number>();
  for (const t of cards.flatMap(r => r.tags)) counts.set(t, (counts.get(t) ?? 0) + 1);
  const tags = [...counts.keys()].sort((a, b) => new Intl.Collator(locale(lang())).compare(tagLabel(a), tagLabel(b)));
  // In an object: the dialog reads a plain text as a message to show.
  const got = await ask<{ tag: string }>(
    tx('select.untag'),
    `<div class="untag">${tags
      .map(
        (t, i) => `<label class="pick"><input type="radio" name="untag" value="${i}">
    <span>${esc(tagLabel(t))} <small>${counts.get(t)}</small></span></label>`,
      )
      .join('')}</div>`,
    tx('select.untagOk'),
    d => {
      const i = d.querySelector<HTMLInputElement>('input:checked')?.value;
      return i === undefined ? tx('select.tagNone') : { tag: tags[Number(i)] };
    },
  );
  return got?.tag ?? null;
}
