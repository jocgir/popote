// Sending a recipe from the device's share menu, in a few words and only where it works: on Android the installed app is
// in that menu by itself (share_target, scripts/pwa.mjs); on iPhone and iPad, where Apple does not let a web app add
// itself, a shortcut (Apple's Shortcuts app) opens #import&url=…. On a computer, « Paste a link » is enough.
import { device, type Device } from './device.ts';
import { esc } from './dom.ts';
import { h, tx } from './lang.ts';

/** The iOS shortcut its author shares: its iCloud link (https://www.icloud.com/shortcuts/…) and its name in the share
 *  menu. Without a link, nothing is said of it. */
export const SHORTCUT = { link: '', name: 'Envoyer à Popote' };

export function shareHelp(on: Device = device(), shortcut = SHORTCUT): string {
  if (on === 'android') return `<p class="hint">${h('paste.android', { app: tx('layout.appName') })}</p>`;
  if (on !== 'ios' || !shortcut.link) return '';
  return `<p class="hint"><a href="${esc(shortcut.link)}" target="_blank" rel="noopener">${h('paste.shortcut', { name: shortcut.name })}</a><br>
    ${h('paste.shortcutUse', { name: shortcut.name })}</p>`;
}
