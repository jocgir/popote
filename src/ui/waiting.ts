// « Waiting translations » (#translations, from the account menu and the account page): the translations of one's own
// recipes and those one asked for (the server decides which, GET /api/translations/waiting), what failed lately with
// « Try again », and what is on its way. The list is kept up to date while it is open.
import type { WaitingTranslation, WaitingView } from '../../shared/api.ts';
import { $, $$, app, esc, toast } from './dom.ts';
import { api, ApiError } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { getSession, navLinks, loginUrl, forget } from './session.ts';
import { go } from './nav.ts';
import { h, tx } from './lang.ts';
import { langName } from './translate.ts';

/** Between two looks at the queue: while something moves, else (nothing waiting, or not before tomorrow). */
const SOON = 5_000,
  LATER = 60_000;

/** One request: the recipe (a link), the language, and its state or why it failed. */
const line = (
  q: WaitingTranslation,
): string => `<li${q.status === 'failed' ? ' class="bad"' : q.status === 'working' ? ' class="now"' : ''}>
    <span class="t"><a href="#r=${encodeURIComponent(q.recipe)}">${esc(q.title)}</a>
      <small>${esc(langName(q.lang))} · ${q.status === 'failed' ? h(`queue.reason.${q.reason ?? 'service'}`) : h(`queue.${q.status}`)}</small></span>
    ${q.status === 'failed' ? `<button class="btn sm ghost" type="button" data-retry="${q.id}" aria-label="${h('home.retry')} : ${esc(q.title)}, ${esc(langName(q.lang))}">${h('home.retry')}</button>` : ''}</li>`;

function draw(v: WaitingView): string {
  if (!v.requests.length) return `<p class="lead">${h('queue.none')}</p>`;
  const failed = v.requests.filter(q => q.status === 'failed'),
    open = v.requests.filter(q => q.status !== 'failed');
  return (
    (v.tomorrow && open.length ? `<p class="notice">${h('queue.resumes')}</p>` : '') +
    (failed.length
      ? `<div class="row qhead"><h2>${h('queue.failed', { n: failed.length })}</h2>
      ${failed.length > 1 ? `<button class="btn sm" type="button" data-retry="all">${h('queue.retryAll')}</button>` : ''}</div>
      <ul class="bulk res queue">${failed.map(line).join('')}</ul>`
      : '') +
    (open.length
      ? `<div class="row qhead"><h2>${h('queue.open', { n: open.length })}</h2>${v.ahead ? `<span class="hint">${h('queue.ahead', { n: v.ahead })}</span>` : ''}</div>
      <ul class="bulk res queue">${open.map(line).join('')}</ul>`
      : '')
  );
}

/** The view drawn last: an older one stops looking at the queue. */
let viewing = 0;
export async function viewWaiting(): Promise<void> {
  const mine = ++viewing;
  const here = (): boolean => mine === viewing && /^#translations\b/.test(location.hash);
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
  document.title = `${tx('queue.title')} · ${tx('layout.appName')}`;
  app.innerHTML =
    top(navLinks(s, 'account')) +
    `<main class="wrap narrow"><h1>${h('queue.title')}</h1>
    <div class="card mt" id="queue"><p class="hint" role="status">${h('common.loading')}</p></div></main>${footer()}`;
  const box = $('#queue');
  let shown = '',
    timer: ReturnType<typeof setTimeout> | undefined,
    asked = 0;

  const show = (v: WaitingView): void => {
    const html = draw(v);
    // Drawn again only when something changed: the focus and a tap under way are not disturbed.
    if (html !== shown) {
      const focus =
        document.activeElement instanceof HTMLElement && box.contains(document.activeElement)
          ? document.activeElement.dataset.retry
          : undefined;
      box.innerHTML = shown = html;
      if (focus) box.querySelector<HTMLElement>(`[data-retry="${focus}"]`)?.focus();
      for (const b of $$<HTMLButtonElement>('[data-retry]', box)) b.onclick = () => void retry(b);
    }
    clearTimeout(timer);
    timer = setTimeout(look, v.requests.some(q => q.status === 'queued' || q.status === 'working') ? SOON : LATER);
  };
  /** Asks the server, and shows its answer unless a later question was asked meanwhile. */
  const ask = async (method: string, path: string, body?: unknown): Promise<void> => {
    const n = ++asked;
    const v = await api<WaitingView>(method, path, body);
    if (here() && n === asked) show(v);
  };
  const look = async (): Promise<void> => {
    clearTimeout(timer);
    if (!here()) {
      document.removeEventListener('visibilitychange', back);
      return;
    }
    // A page in the background asks nothing: it looks again as soon as it is back (visibilitychange).
    if (document.hidden) return;
    try {
      await ask('GET', '/translations/waiting');
    } catch (e) {
      if (!here()) return;
      if (e instanceof ApiError && e.status === 401) {
        forget();
        go(loginUrl(s).slice(1));
        return;
      }
      // The list already shown stays, and the page tries again later.
      if (!shown) box.innerHTML = `<p class="err" role="alert">${esc((e as Error).message)}</p>`;
      timer = setTimeout(look, LATER);
    }
  };
  const back = (): void => {
    if (!document.hidden) void look();
  };
  const retry = async (b: HTMLButtonElement): Promise<void> => {
    b.disabled = true;
    try {
      await ask('POST', '/translations/retry', b.dataset.retry === 'all' ? {} : { id: Number(b.dataset.retry) });
    } catch (e) {
      // 404: asked again from elsewhere, or no longer readable: the list as it is now says it.
      if (!(e instanceof ApiError && e.status === 404)) toast((e as Error).message, 6000, true);
      b.disabled = false;
      void look();
    }
  };
  document.addEventListener('visibilitychange', back);
  await look();
}
