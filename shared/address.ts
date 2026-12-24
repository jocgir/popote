// The web address in what is shared with Popote or pasted into it: a link, or a text that holds one (Android often puts
// the address in a sentence). Read by the page (src/ui/main.ts, edit.ts, paste.ts); the server checks it (safeUrl).

/** Closing marks a sentence puts after an address; a parenthesis is part of it when the address opens one. */
const AFTER = /[.,;:!?'"’”»›)\]}]$/;

/** The first web address of a text (« example.com/x » too, when it is the whole text), or null. */
export function addressIn(text: string | null | undefined): string | null {
  const s = (text || '').trim();
  let found = s.match(/https?:\/\/[^\s<>"«»“”]+/i)?.[0];
  if (!found) return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(s) ? 'https://' + s : null;
  while (AFTER.test(found) && !(found.endsWith(')') && found.split('(').length >= found.split(')').length)) found = found.slice(0, -1);
  try {
    return new URL(found).hostname.includes('.') ? found : null;
  } catch {
    return null;
  }
}

/** The hash that imports a page: #import&url=<address>. Empty, the form says that no link was found. */
export const importHash = (address: string | null): string => 'import&url=' + encodeURIComponent(address || '');

/** The address in #import&url=… (or a text that holds one); undefined when the hash asks for no page (#import alone). */
export function importAddress(hash: string): string | null | undefined {
  // A « + » left as it is belongs to the address: it is not a space here.
  const q = new URLSearchParams(hash.replace(/^#/, '').replace(/\+/g, '%2B'));
  return q.has('import') && q.has('url') ? addressIn(q.get('url')) : undefined;
}

/** What the system's share menu sends (the manifest's share_target, scripts/pwa.mjs), as /?share_url=…&share_text=…. */
export const SHARE_PARAMS = { url: 'share_url', text: 'share_text', title: 'share_title' };
/** The hash to open for what was shared, or null when the page was not opened from the share menu. */
export function sharedHash(search: string): string | null {
  const q = new URLSearchParams(search),
    sent = Object.values(SHARE_PARAMS);
  if (!sent.some(k => q.has(k))) return null;
  return importHash(sent.map(k => addressIn(q.get(k))).find(Boolean) ?? null);
}
