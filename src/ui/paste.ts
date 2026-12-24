// « Paste a link »: on the new recipe's page, and on the home page while it is empty. The clipboard is read only on the
// tap; where the browser refuses, or when it holds no address, `none` is told what to say: there is a field to paste into.
import { addressIn } from '../../shared/address.ts';
import { h, tx } from './lang.ts';
import { $ } from './dom.ts';

export const pasteButton = (): string => `<button type="button" class="btn big" id="pasteLink">${h('paste.button')}</button>`;

export function bindPaste(use: (address: string) => void, none: (why: string) => void): void {
  $('#pasteLink').onclick = async () => {
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      none(tx('paste.refused'));
      return;
    }
    const address = addressIn(text);
    if (address) use(address);
    else none(tx('paste.none'));
  };
}
