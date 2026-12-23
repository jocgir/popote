// Importing many recipes from the web (#bulk): addresses pasted one per line, or one article that lists recipes (whose
// recipe links the server finds, server/links.ts, following its next pages), or the links of a page as the person's own
// browser shows it, sent by the « Send to Popote » bookmarklet (#bulk&page=…&lines=…, for articles that load their list
// as one scrolls: the list travels in the address's #fragment, which no server sees, then in the body of
// POST /api/import/links). The person ticks those to import, then each is imported in turn
// (POST /api/import/one), with its result on its line: imported, already there (same source address), or failed and
// why; a failure does not stop the others. One that looks like a recipe they have (src/ui/similar.ts) is not ticked in
// advance, or, when only its ingredients tell, not created but listed at the end, to decide on. They are private, or shared with the groups ticked; never public: they are
// other sites' recipes. Their French and English versions are queued like any recipe's, within the daily budget.
import type { BulkImported, BulkLink, BulkLinks, SessionView } from '../../shared/api.ts';
import { LIMITS } from '../../shared/recipe.ts';
import { $, $$, app, esc } from './dom.ts';
import { api } from './api.ts';
import { top, footer } from './layout.ts';
import { getSession, navLinks, loginUrl } from './session.ts';
import { h, tx } from './lang.ts';
import { bindSimilar, looksLike, similarButtons, undecided } from './similar.ts';
import { fromText } from './fromtext.ts';
import { bindSendHelp, sendHelp } from './sendhelp.ts';

/** What was pasted, kept when the person comes back to change it. */
let pasted = '';

/** Where the bookmarklet's links wait (for signing in, say) until the page reads them. */
const SENT = 'popote.bulkSent';
type Sent = { page: string; lines: string } | { url: string };
/** The bookmarklet's links in the address, or a page to look into (#bulk&url=…, from the form of a recipe that leads to
 * others): kept aside, and the address made short again (before signing in, say). */
function takeSent(): void {
  const q = new URLSearchParams(location.hash.slice(1));
  const lines = q.get('lines'),
    page = q.get('page'),
    url = q.get('url');
  if (lines === null && !url) return;
  if (url) sessionStorage.setItem(SENT, JSON.stringify({ url } satisfies Sent));
  else if (page && lines !== null) sessionStorage.setItem(SENT, JSON.stringify({ page, lines } satisfies Sent));
  history.replaceState(null, '', location.pathname + location.search + '#bulk');
}

export async function viewBulk(): Promise<void> {
  takeSent();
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
  document.title = `${tx('bulk.title')} · ${tx('layout.appName')}`;
  app.innerHTML =
    top(navLinks(s)) + `<main class="wrap narrow"><h1>${h('bulk.title')}</h1><div class="card mt" id="step"></div></main>${footer()}`;
  const raw = sessionStorage.getItem(SENT);
  if (!raw && undecided.size) {
    // Back from comparing one: those still to decide on.
    $('#step').innerHTML =
      `<div id="decide"></div><div class="row mt"><button type="button" class="btn ghost" id="again">${h('bulk.again')}</button></div>`;
    decide();
    bindAgain(s);
    return;
  }
  if (!raw) {
    ask(s);
    return;
  }
  sessionStorage.removeItem(SENT);
  // Sent from another page by the bookmarklet: its recipes, straight away.
  $('#step').innerHTML = `<p class="hint" role="status">${h('bulk.finding')}</p>`;
  try {
    const sent = JSON.parse(raw) as Sent;
    if ('url' in sent) pasted = sent.url;
    const found = await api<BulkLinks>('POST', '/import/links', sent);
    // The page's own recipe is in the form left open in the other tab: listed, but not ticked.
    pick(s, found, 'url' in sent);
  } catch (x) {
    ask(s);
    $('#err').textContent = (x as Error).message;
  }
}

/** An address as a line shows it: its site and its path, without https://www. */
const short = (url: string): string => {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, '') + decodeURI(u.pathname).replace(/\/$/, '');
  } catch {
    return url;
  }
};
const site = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/** The addresses, or the article's. */
function ask(s: SessionView): void {
  $('#step').innerHTML = `<p>${h('bulk.hint')}</p>
    <form class="mt" id="findForm"><textarea id="urls" rows="6" placeholder="https://…" aria-label="${h('bulk.urls')}" autocapitalize="off" spellcheck="false">${esc(pasted)}</textarea>
      <button class="btn big mt" id="find">${h('bulk.find')}</button></form>
    <p class="err" id="err" role="alert"></p>${sendHelp(false)}`;
  bindSendHelp();
  $<HTMLFormElement>('#findForm').onsubmit = async e => {
    e.preventDefault();
    pasted = $<HTMLTextAreaElement>('#urls').value;
    const lines = pasted
      .split(/\s+/)
      .map(l => l.trim())
      .filter(Boolean);
    if (!lines.length) {
      $('#err').textContent = tx('bulk.empty');
      return;
    }
    const btn = $<HTMLButtonElement>('#find');
    btn.disabled = true;
    $('#err').textContent = tx('bulk.finding');
    try {
      // One address: an article to read (or a recipe); several: the recipes themselves.
      pick(s, await api<BulkLinks>('POST', '/import/links', lines.length === 1 ? { url: lines[0] } : { urls: lines }));
    } catch (x) {
      $('#err').textContent = (x as Error).message;
      btn.disabled = false;
    }
  };
}

/** Where the recipes found come from, and when some may be missing, how to reach them. */
function note(found: BulkLinks): string {
  if (found.sent) return `<p class="hint">${h('bulk.fromBrowser')}</p>`;
  if (!found.article) return found.links.length > 1 && found.links[0].fromText ? `<p class="hint">${h('bulk.leads')}</p>` : '';
  if (found.listed) return `<p class="hint">${h('bulk.listed', { n: found.links.length, listed: found.listed })}</p>${sendHelp(true)}`;
  if (found.pages && found.pages > 1) return `<p class="hint">${h('bulk.pages', { pages: found.pages })}</p>`;
  return `<p class="hint">${h('bulk.fromArticle')}</p>${sendHelp(false)}`;
}

/** The recipes found, to tick (but the page's own, when it is in the form already); whom to share them with; the go-ahead. */
function pick(s: SessionView, found: BulkLinks, inForm = false): void {
  const { links } = found;
  const groups = s.groups
    .map(
      g => `<label class="chk"><input type="checkbox" data-group="${esc(g.id)}">
    <span>${esc(g.name)}<small>${h('edit.groupHint')}</small></span></label>`,
    )
    .join('');
  $('#step').innerHTML = `<h2>${h('bulk.found', { n: links.length })}</h2>
    ${note(found)}
    ${found.truncated ? `<p class="hint">${h('bulk.truncated', { max: LIMITS.bulk })}</p>` : ''}
    <div class="row mt"><button type="button" class="link" id="all">${h('bulk.all')}</button><button type="button" class="link" id="none">${h('bulk.none')}</button></div>
    <ul class="bulk">${links
      .map(
        (
          l,
          i,
        ) => `<li><label class="chk"><input type="checkbox" data-i="${i}" ${l.existing || l.similar || (inForm && l.fromText) ? '' : 'checked'}>
      <span>${esc(l.title || short(l.url))}<small>${esc(l.title ? site(l.url) : '')}${l.existing ? ` <b>${h('bulk.already')}</b>` : ''}</small>${l.similar ? `<small>${looksLike(l.similar)}</small>` : ''}${l.fromText ? `<small>${fromText(l)}</small>` : ''}</span></label></li>`,
      )
      .join('')}</ul>
    <fieldset class="share"><legend>${h('bulk.share')}</legend>
      ${groups || `<p class="hint">${h('edit.noGroups')}</p>`}
      <p class="hint">${h('bulk.private')}</p>
    </fieldset>
    <div class="row mt"><button class="btn big" id="go"></button><button type="button" class="btn ghost" id="back">${h('bulk.back')}</button></div>`;
  const boxes = $$<HTMLInputElement>('[data-i]');
  const count = (): void => {
    const n = boxes.filter(b => b.checked).length;
    $('#go').textContent = tx('bulk.start', { n });
    $<HTMLButtonElement>('#go').disabled = !n;
  };
  for (const b of boxes) b.onchange = count;
  $('#all').onclick = () => {
    for (const b of boxes) b.checked = true;
    count();
  };
  $('#none').onclick = () => {
    for (const b of boxes) b.checked = false;
    count();
  };
  $('#back').onclick = () => ask(s);
  bindSendHelp();
  count();
  $('#go').onclick = () =>
    run(
      s,
      boxes.filter(b => b.checked).map(b => links[Number(b.dataset.i)]),
      $$<HTMLInputElement>('[data-group]')
        .filter(c => c.checked)
        .map(c => ({ kind: 'group' as const, id: c.dataset.group as string })),
    );
}

type Readers = { kind: 'group'; id: string }[];

/** Imports them one at a time, each line showing its result. */
async function run(s: SessionView, chosen: BulkLink[], readers: Readers): Promise<void> {
  const n = chosen.length;
  $('#step').innerHTML = `<h2 id="prog">${h('keeper.progress', { done: 0, n })}</h2><progress id="bar" max="${n}" value="0"></progress>
    <p class="hint" id="keep">${h('keeper.keepOpen')}</p>
    <ol class="bulk res" id="res">${chosen
      .map(
        (l, i) => `<li data-i="${i}"><span class="st" aria-hidden="true">·</span>
      <span class="t"><span class="name">${esc(l.title || short(l.url))}</span><small class="say">${h('bulk.waiting')}</small></span></li>`,
      )
      .join('')}</ol>
    <div id="end"></div>`;
  const list = $('#res');
  // Leaving the page would stop the import: the browser asks first.
  const stay = (e: BeforeUnloadEvent): void => {
    e.preventDefault();
  };
  addEventListener('beforeunload', stay);
  let done = 0,
    added = 0,
    existing = 0;
  const failed: BulkLink[] = [];
  const line = (i: number, mark: string, cls: string, say: string, title?: string): void => {
    const li = $(`li[data-i="${i}"]`, list);
    li.className = cls;
    $('.st', li).textContent = mark;
    $('.say', li).innerHTML = say;
    if (title) $('.name', li).textContent = title;
  };
  try {
    for (const [i, l] of chosen.entries()) {
      // The person went elsewhere (another view): the rest is not imported.
      if (!document.contains(list)) return;
      line(i, '…', 'now', h('bulk.importing'));
      try {
        // Ticked although the list said what it looks like: the person has decided.
        const r = await api<BulkImported>('POST', '/import/one', { url: l.url, readers, create: !!l.similar });
        if (r.similar) {
          undecided.set(l.url, { title: r.title, similar: r.similar, readers });
          line(i, '?', 'same', looksLike(r.similar), r.title);
        } else {
          const open = `<a href="#r=${encodeURIComponent(r.id)}">${h(r.existing ? 'bulk.already' : 'bulk.imported')}</a>`;
          if (r.existing) {
            existing++;
            line(i, '=', 'same', open, r.title);
          } else {
            added++;
            line(i, '✓', 'ok', open + (r.fromText ? ` · <b>${fromText(r)}</b>` : ''), r.title);
          }
        }
      } catch (x) {
        failed.push(l);
        line(i, '✗', 'bad', h('bulk.failed', { reason: (x as Error).message }));
      }
      done++;
      if (!document.contains(list)) return;
      $('#prog').textContent = tx('keeper.progress', { done, n });
      $<HTMLProgressElement>('#bar').value = done;
    }
  } finally {
    removeEventListener('beforeunload', stay);
  }
  $('#prog').textContent = tx('bulk.done', { added, existing, failed: failed.length });
  $('#keep').remove();
  $('#end').innerHTML = `<div id="decide"></div>${added ? `<p class="hint">${h('bulk.translations')}</p>` : ''}
    <div class="row mt">${failed.length ? `<button class="btn" id="retry">${h('bulk.retry', { n: failed.length })}</button>` : ''}
      <a class="btn ${failed.length ? 'ghost' : ''}" href="#">${h('keeper.toBook')}</a><button type="button" class="btn ghost" id="again">${h('bulk.again')}</button></div>`;
  document.querySelector<HTMLButtonElement>('#retry')?.addEventListener('click', () => run(s, failed, readers));
  bindAgain(s);
  decide();
}
function bindAgain(s: SessionView): void {
  $('#again').onclick = () => {
    pasted = '';
    undecided.clear();
    ask(s);
    scrollTo(0, 0);
  };
}

/** Those that look like a recipe the person has, each to link and compare, or to create. */
function decide(): void {
  const box = $('#decide'),
    all = [...undecided];
  box.innerHTML = all.length
    ? `<h3 class="mt">${h('similar.decide', { n: all.length })}</h3><ul class="bulk res">${all
        .map(
          ([, u]) =>
            `<li><span class="t"><b class="name">${esc(u.title)}</b><small class="say">${looksLike(u.similar)}</small>${similarButtons(u.similar)}</span></li>`,
        )
        .join('')}</ul>`
    : '';
  for (const [i, li] of $$('li', box).entries()) {
    const [url, u] = all[i],
      say = $('.say', li);
    bindSimilar(li, u.similar, url, async () => {
      const buttons = $$<HTMLButtonElement>('button', li);
      for (const b of buttons) b.disabled = true;
      try {
        const r = await api<BulkImported>('POST', '/import/one', { url, readers: u.readers, create: true });
        if (r.similar) return;
        undecided.delete(url);
        say.innerHTML = `✓ <a href="#r=${encodeURIComponent(r.id)}">${h(r.existing ? 'bulk.already' : 'bulk.imported')}</a>${r.fromText ? ` · <b>${fromText(r)}</b>` : ''}`;
        $('.row', li).remove();
      } catch (x) {
        say.textContent = tx('bulk.failed', { reason: (x as Error).message });
        for (const b of buttons) b.disabled = false;
      }
    });
  }
}
