// Recipes in several languages, on the page: language names, correcting a translation (#tr=<recipe>&l=<lang>, for
// those who may edit the recipe: it becomes « Reviewed »), and « My reading languages » with « Translate all my recipes
// into … » on the account page.
import type { BatchResult, ReadingLangs, TranslationEdit, TranslationSegment } from '../../shared/api.ts';
import { LANGS, LANG_NAMES, langOf, locale, type Lang } from 'descaps-common';
import { $, $$, app, esc, toast } from './dom.ts';
import { api } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { getSession, navLinks, loginUrl, forget } from './session.ts';
import { go } from './nav.ts';
import { watchUnsaved } from './unsaved.ts';
import { h, tx, lang } from './lang.ts';

/** A language's name in the page's language (« allemand », « German »), else in itself. */
export function langName(l: Lang): string {
  try {
    return new Intl.DisplayNames([locale(lang())], { type: 'language' }).of(l) || LANG_NAMES[l];
  } catch {
    return LANG_NAMES[l];
  }
}

/** One text of the recipe: the original beside its translation, a box sized to the text. */
const row = (s: TranslationSegment, k: number, to: Lang, from: Lang): string => {
  const long = s.kind === 'step' || s.kind === 'notes' || s.kind === 'summary';
  const box = long
    ? `<textarea id="seg${k}" rows="${Math.min(10, Math.max(2, Math.ceil(s.text.length / 70)))}" lang="${to}">${esc(s.text)}</textarea>`
    : `<input id="seg${k}" type="text" value="${esc(s.text)}" lang="${to}" autocomplete="off">`;
  return `<div class="seg"><label class="f" for="seg${k}">${h(`translation.kind.${s.kind}`)}</label>
    <p class="hint src" lang="${from}">${esc(s.source)}</p>${box}</div>`;
};

/** #tr=<recipe>&l=<lang>: the translation, text by text, beside the original. */
export async function viewTranslation(id: string, raw: string): Promise<void> {
  const s = await getSession();
  if (s === 'away') return;
  if (s === 'down') {
    fatal(tx('common.serverDown'));
    return;
  }
  if (!s.signedIn) {
    go(loginUrl(s).slice(1));
    return;
  }
  let t: TranslationEdit;
  try {
    t = await api<TranslationEdit>('GET', `/recipes/${encodeURIComponent(id)}/translations/${encodeURIComponent(raw)}`);
  } catch (e) {
    fatal((e as Error).message, navLinks(s));
    return;
  }
  document.title = `${tx('translation.title', { lang: langName(t.lang) })} · ${tx('layout.appName')}`;
  const back = `#r=${encodeURIComponent(id)}&v=${t.lang}`;
  const note =
    t.origin === null
      ? h('translation.newHint')
      : t.review || t.stale
        ? h('translation.staleHint')
        : t.origin === 'human'
          ? h('translation.humanHint')
          : h('translation.machineHint');
  app.innerHTML =
    top(navLinks(s)) +
    `<main class="wrap narrow"><form class="card" id="trForm">
    <h1>${h('translation.title', { lang: langName(t.lang) })}</h1>
    <p class="lead">${esc(t.title)}</p>
    <p class="hint">${h('translation.hint', { lang: langName(t.original) })}</p>
    <p class="notice mt">${note}</p>
    <div class="segs mt">${t.segments.map((x, k) => row(x, k, t.lang, t.original)).join('')}</div>
    <div class="row mt"><button class="btn" type="submit">${h('translation.save')}</button><a class="btn ghost" href="${back}">${h('translation.cancel')}</a></div>
  </form></main>${footer()}`;
  watchUnsaved($('main', app));
  const form = $<HTMLFormElement>('#trForm');
  form.onsubmit = async e => {
    e.preventDefault();
    const btn = $<HTMLButtonElement>('button[type=submit]', form);
    btn.disabled = true;
    const texts = t.segments.map((_, k) => $<HTMLInputElement>(`#seg${k}`).value);
    try {
      await api('PUT', `/recipes/${encodeURIComponent(id)}/translations/${t.lang}`, { texts });
      toast(tx('translation.saved'));
      go(back.slice(1));
    } catch (err) {
      toast((err as Error).message, 6000, true);
      btn.disabled = false;
    }
  };
}

/**
 * « My reading languages », under the account page: the languages read besides the page's (a recipe in none of them
 * offers translation), and « Translate all my recipes into … ».
 */
export function readingSection(el: HTMLElement, reading: Lang[]): void {
  const page = langOf(lang());
  const box = document.createElement('section');
  box.className = 'card mt';
  box.id = 'reading';
  box.innerHTML = `<h2>${h('reading.title')}</h2><p class="hint">${h('reading.hint', { lang: langName(page) })}</p>
    <div class="langs mt">${LANGS.map(
      l => `<label class="chk"><input type="checkbox" value="${l}"${l === page ? ' checked disabled' : reading.includes(l) ? ' checked' : ''}>
      <span lang="${l}">${esc(langName(l))}</span></label>`,
    ).join('')}</div>
    <div class="row mt"><button class="btn" type="button" id="readSave">${h('reading.save')}</button></div>
    <h3 class="mt">${h('reading.batch')}</h3><p class="hint">${h('reading.batchHint')}</p>
    <div class="row mt"><select id="batchLang" aria-label="${h('reading.batch')}">${LANGS.map(l => `<option value="${l}"${l === page ? ' selected' : ''}>${esc(langName(l))}</option>`).join('')}</select>
      <button class="btn ghost" type="button" id="batchGo">${h('reading.batchGo')}</button>
      <a href="#translations">${h('queue.title')}</a></div>`;
  el.append(box);
  const save = $<HTMLButtonElement>('#readSave', box);
  save.onclick = async () => {
    save.disabled = true;
    const langs = $$<HTMLInputElement>('input[type=checkbox]', box)
      .filter(c => c.checked && !c.disabled)
      .map(c => c.value as Lang);
    try {
      await api<ReadingLangs>('PUT', '/reading-langs', { langs });
      forget();
      toast(tx('reading.saved'));
    } catch (e) {
      toast((e as Error).message, 6000, true);
    }
    save.disabled = false;
  };
  const batch = $<HTMLButtonElement>('#batchGo', box);
  batch.onclick = async () => {
    batch.disabled = true;
    try {
      const r = await api<BatchResult>('POST', '/translations/batch', { lang: $<HTMLSelectElement>('#batchLang', box).value });
      toast(tx('reading.batchQueued', { n: r.queued }), 5000);
    } catch (e) {
      toast((e as Error).message, 6000, true);
    }
    batch.disabled = false;
  };
}
