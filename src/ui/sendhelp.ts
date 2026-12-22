// The « Send to Popote » bookmarklet (shared/bookmarklet.ts) and how to install it: on the bulk import, and wherever a
// site refused the app or its page, as served, holds no recipe (some build it in the browser).
import { bookmarklet } from '../../shared/bookmarklet.ts';
import { ApiError } from './api.ts';
import { $, copy, esc, toast } from './dom.ts';
import { h, tx } from './lang.ts';

/** How to install and use the bookmarklet: drag it (a computer), or copy it into a bookmark (an iPad, a phone). */
export function sendHelp(open: boolean): string {
  const name = tx('bulk.send.name', { app: tx('layout.appName') });
  return `<details class="send mt"${open ? ' open' : ''}><summary>${h('bulk.send.title', { name })}</summary>
    <p class="hint">${h('bulk.send.why')}</p>
    <p><a class="btn sm" id="sendLink" href="${esc(bookmarklet(location.origin))}" draggable="true">${esc(name)}</a></p>
    <p class="hint">${h('bulk.send.computer', { name })}</p>
    <p class="hint">${h('bulk.send.ipad')}</p>
    <ol class="hint steps"><li>${h('bulk.send.step1')} <button type="button" class="btn sm ghost" id="sendCopy">${h('bulk.send.copy')}</button></li>
      <li>${h('bulk.send.step2', { name })}</li><li>${h('bulk.send.step3')}</li><li>${h('bulk.send.step4', { name })}</li></ol>
    <p class="hint">${h('bulk.send.old')}</p>
  </details>`;
}
/** Whether the person's browser may read a page the app could not. */
export const browserMay = (e: unknown): boolean => e instanceof ApiError && ['import.refused', 'import.noRecipe'].includes(e.code);
export function bindSendHelp(): void {
  const link = document.querySelector<HTMLAnchorElement>('#sendLink');
  if (!link) return;
  // Here it would only send this page: it is to be dragged to the bookmarks, or copied.
  link.onclick = e => {
    e.preventDefault();
    toast(tx('bulk.send.notHere', { name: link.textContent || '' }));
  };
  $('#sendCopy').onclick = () => copy(bookmarklet(location.origin), tx('bulk.send.copied'));
}
