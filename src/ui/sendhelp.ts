// The « Send to Popote » bookmarklet (shared/bookmarklet.ts) and how to install it: on the bulk import, and wherever a
// site refused the app or its page, as served, holds no recipe (some build it in the browser).
import { bookmarklet } from '../../shared/bookmarklet.ts';
import { ApiError } from './api.ts';
import { device, type Device } from './device.ts';
import { copy, esc, toast } from './dom.ts';
import { h, tx } from './lang.ts';

/** How to install and use the bookmarklet on the device in hand, folded: drag it (a computer), or copy it into a bookmark
 *  (an iPhone, an iPad). Browsers on Android do not run one from their menu. */
export function sendHelp(on: Device = device()): string {
  const name = tx('bulk.send.name', { app: tx('layout.appName') });
  const how =
    on === 'computer'
      ? `<p><a class="btn sm" id="sendLink" href="${esc(bookmarklet(location.origin))}" draggable="true">${esc(name)}</a></p>
    <p class="hint">${h('bulk.send.computer', { name })}</p>`
      : on === 'ios'
        ? `<ol class="hint steps"><li>${h('bulk.send.step1')} <button type="button" class="btn sm ghost" id="sendCopy">${h('bulk.send.copy')}</button></li>
      <li>${h('bulk.send.step2', { name })}</li><li>${h('bulk.send.step3')}</li><li>${h('bulk.send.step4', { name })}</li></ol>`
        : `<p class="hint">${h('bulk.send.elsewhere')}</p>`;
  return `<details class="send mt"><summary>${h('bulk.send.title', { name })}</summary>
    <p class="hint">${h('bulk.send.why')}</p>
    ${how}
  </details>`;
}
/** Whether the person's browser may read a page the app could not. */
export const browserMay = (e: unknown): boolean => e instanceof ApiError && ['import.refused', 'import.noRecipe'].includes(e.code);
export function bindSendHelp(): void {
  const link = document.querySelector<HTMLAnchorElement>('#sendLink'),
    button = document.querySelector<HTMLButtonElement>('#sendCopy');
  // Here it would only send this page: it is to be dragged to the bookmarks.
  if (link)
    link.onclick = e => {
      e.preventDefault();
      toast(tx('bulk.send.notHere', { name: link.textContent || '' }));
    };
  if (button) button.onclick = () => copy(bookmarklet(location.origin), tx('bulk.send.copied'));
}
