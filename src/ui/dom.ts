// DOM helpers, toasts, durations and sharing.
import { lang, tx } from './lang.ts';
import { formatNumber } from 'descaps-common/i18n';

/** The first element matching a selector. The callers expect it to exist; use `?.` where it may not. */
export const $ = <E extends Element = HTMLElement>(s: string, el: ParentNode = document): E => el.querySelector(s) as E;
export const $$ = <E extends Element = HTMLElement>(s: string, el: ParentNode = document): E[] => [...el.querySelectorAll<E>(s)];
/** The value of an input, by selector. */
export const val = (s: string): string => $<HTMLInputElement>(s).value;
/** Escapes text for HTML (element content and quoted attributes). */
export const esc = (s: unknown): string =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => (({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }) as Record<string, string>)[c],
  );
/** Where every view is drawn. */
export const app = $('#app');

let tt: ReturnType<typeof setTimeout> | undefined;
/** A short message at the bottom of the page; `error`: a refusal, in red, a little longer. */
export const toast = (m: string, ms = 2600, error = false): void => {
  const t = $('#toast');
  t.textContent = m;
  t.classList.add('on');
  t.classList.toggle('bad', error);
  clearTimeout(tt);
  tt = setTimeout(() => t.classList.remove('on'), ms);
};
/** A duration: « 45 min », « 1 h 15 » (the catalog's form). */
export const duration = (min: number): string => {
  const h = Math.floor(min / 60),
    m = min % 60;
  return h ? tx('common.hours', { h, m }) : tx('common.minutes', { m });
};
/** A number of servings: « 4 », « 2,5 ». */
export const servingsText = (n: number): string => formatNumber(lang(), n, { maximumFractionDigits: 2 });

/** The page's address without the hash: links are base() + '#…'. */
export const base = (): string => location.origin + location.pathname;
export async function copy(text: string, msg = tx('common.linkCopied')): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg);
  } catch {
    prompt?.(tx('common.copyThis'), text);
  }
}
/** The phone's share sheet, or a copy of the link when there is none. */
export async function share(url: string, title: string): Promise<void> {
  if (navigator.share) {
    try {
      await navigator.share({ title, url });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  void copy(url);
}
