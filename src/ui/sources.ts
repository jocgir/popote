// « Check the sources » (#sources, from the account menu): my recipes with a source and no photo (server/sources.ts).
// Nothing is read until one asks; then each source in turn, one at a time, with a pause between two pages of the same
// site. A photo found is taken or dismissed; a page that is gone, a site that refuses the app and a source without a
// photo say so, and can be dismissed too. A recipe dismissed is not listed again while its source stays the same.
import type { SourceRead, SourcesView } from '../../shared/api.ts';
import { locale } from 'descaps-common';
import { $, $$, app, esc, toast } from './dom.ts';
import { api, ApiError } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { getSession, navLinks, loginUrl } from './session.ts';
import { go } from './nav.ts';
import { h, lang, tx } from './lang.ts';
import { bindSendHelp, sendHelp } from './sendhelp.ts';

/** What each source gave: its photo, or why there is none. Kept when one opens a recipe and comes back, so no site is asked twice. */
type Found = { photo: string } | { say: string; refused?: boolean } | { taken: true };
const found = new Map<string, Found>();
const key = (r: Line): string => r.id + ' ' + r.url;
type Line = SourcesView['recipes'][number];
/** Between two pages of the same site, in milliseconds. */
const PAUSE = 1500;
/** The view drawn last: an older one draws nothing more, and reads nothing more. */
let viewing = 0;

const site = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

export async function viewSources(): Promise<void> {
  const mine = ++viewing;
  const here = (): boolean => mine === viewing && /^#sources\b/.test(location.hash);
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
  document.title = `${tx('sources.title')} · ${tx('layout.appName')}`;
  app.innerHTML =
    top(navLinks(s, 'account')) +
    `<main class="wrap narrow"><h1>${h('sources.title')}</h1>
    <div class="card mt" id="sources"><p class="hint" role="status">${h('common.loading')}</p></div></main>${footer()}`;
  const box = $('#sources');
  let list: Line[];
  try {
    list = (await api<SourcesView>('GET', '/sources')).recipes;
  } catch (e) {
    if (here()) box.innerHTML = `<p class="err" role="alert">${esc((e as Error).message)}</p>`;
    return;
  }
  if (!here()) return;
  const cmp = new Intl.Collator(locale(lang())).compare;
  // One whose photo was taken, then removed: to read again.
  for (const r of list) {
    const f = found.get(key(r));
    if (f && 'taken' in f) found.delete(key(r));
  }
  list.sort((a, b) => cmp(a.title, b.title));
  if (!list.length) {
    box.innerHTML = `<p class="lead">${h('sources.none')}</p>`;
    return;
  }

  const state = (r: Line): string => {
    const f = found.get(key(r));
    if (!f) return '';
    if ('taken' in f) return `<small>✓ ${h('sources.taken')}</small>`;
    const no = `<button class="btn sm ghost" type="button" data-no aria-label="${h('sources.dismiss')} : ${esc(r.title)}" title="${h('sources.dismiss')}">×</button>`;
    return 'photo' in f
      ? `<div class="found"><img src="${esc(f.photo)}" alt="" referrerpolicy="no-referrer"><div class="row"><button class="btn sm" type="button" data-take>${h('sources.take')}</button>${no}</div></div>`
      : `<small>${esc(f.say)}</small><div class="row">${f.refused ? `<a class="btn sm ghost" href="${esc(r.url)}" target="_blank" rel="noopener">${h('compare.openSource')}</a>` : ''}${no}</div>`;
  };
  /** Those still without a photo. */
  const without = (): number => list.filter(r => !('taken' in (found.get(key(r)) ?? {}))).length;
  const left = (): Line[] => list.filter(r => !found.has(key(r)));
  box.innerHTML = `<p id="count">${h('sources.count', { n: list.length })}</p><button class="btn" type="button" id="read">${h('sources.read')}</button>
    <ul class="bulk review">${list
      .map(
        r => `<li data-id="${esc(r.id)}"><a href="#r=${encodeURIComponent(r.id)}">${esc(r.title)}</a>
      <small><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(site(r.url))}</a> · <a href="#compare=${encodeURIComponent(r.id)}">${h('compare.link')}</a></small><div data-state aria-live="polite">${state(r)}</div></li>`,
      )
      .join('')}</ul>
    <div id="help"></div>`;
  const read = $<HTMLButtonElement>('#read');
  const say = (r: Line, html = state(r)): void => {
    const li = $$('li[data-id]', box).find(x => x.dataset.id === r.id);
    if (li) $('[data-state]', li).innerHTML = html;
  };
  /** How to send a page oneself, once a site has refused the app; and nothing left to read. */
  const rest = (): void => {
    read.hidden = !left().length;
    const help = $('#help');
    if (
      !help.innerHTML &&
      list.some(r => {
        const f = found.get(key(r));
        return f && 'refused' in f && f.refused;
      })
    ) {
      help.innerHTML = sendHelp(false);
      bindSendHelp();
    }
  };
  rest();

  read.onclick = async () => {
    read.disabled = true;
    let last = '';
    for (const r of left()) {
      if (site(r.url) === last) await new Promise(ok => setTimeout(ok, PAUSE));
      if (!here()) return;
      last = site(r.url);
      say(r, `<small role="status">${h('compare.reading')}</small>`);
      try {
        const { photoUrl } = await api<SourceRead>('POST', `/recipes/${encodeURIComponent(r.id)}/source`, {});
        found.set(key(r), photoUrl ? { photo: photoUrl } : { say: tx('sources.noPhoto') });
      } catch (e) {
        // Popote itself did not answer: the source stays to be read.
        if (!(e instanceof ApiError) || !e.code.startsWith('import.')) {
          if (here()) {
            say(r);
            toast((e as Error).message, 6000, true);
            read.disabled = false;
          }
          return;
        }
        found.set(key(r), { say: e.message, refused: e.code === 'import.refused' });
      }
      if (!here()) return;
      say(r);
      rest();
    }
    read.disabled = false;
  };
  box.addEventListener('click', async e => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-take],[data-no]');
    const r = b && list.find(x => x.id === b.closest<HTMLElement>('li')!.dataset.id),
      f = r && found.get(key(r));
    if (!b || !r || !f) return;
    const at = `/recipes/${encodeURIComponent(r.id)}`;
    b.disabled = true;
    try {
      if (b.dataset.take !== undefined && 'photo' in f) {
        await api('POST', at + '/photo', { url: f.photo });
        found.set(key(r), { taken: true });
        say(r);
      } else {
        await api('PUT', at + '/source/dismissed');
        const li = b.closest('li')!,
          next = (li.nextElementSibling ?? li.previousElementSibling)?.querySelector<HTMLElement>('button,a');
        list = list.filter(x => x !== r);
        found.delete(key(r));
        li.remove();
        next?.focus({ preventScroll: true });
      }
      if (!list.length) box.innerHTML = `<p class="lead">${h('sources.none')}</p>`;
      else $('#count').textContent = without() ? tx('sources.count', { n: without() }) : '';
    } catch (x) {
      toast((x as Error).message, 6000, true);
      b.disabled = false;
    }
  });
}
