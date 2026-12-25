// The measures recipes are shown in: the account's choice (« My measures », on the account page), or the device's when
// signed out, which the recipe page's switch sets. The conversion itself is in shared/measures.ts.
import type { MeasuresChoice, SessionView } from '../../shared/api.ts';
import { MEASURES, isMeasures, type Measures } from '../../shared/measures.ts';
import { $$, toast } from './dom.ts';
import { api } from './api.ts';
import { forget } from './session.ts';
import { h, tx } from './lang.ts';

const KEY = 'popote.measures';
/** Signed out (or the server not answering): what this device keeps. */
function deviceMeasures(): Measures {
  try {
    const kept = localStorage.getItem(KEY);
    return isMeasures(kept) ? kept : 'recipe';
  } catch {
    return 'recipe';
  }
}
/** The measures to open a recipe in. */
export const measuresFor = (s: SessionView | null): Measures => (s?.signedIn ? s.measures : deviceMeasures());
/** Signed out, the recipe page's switch is the only place to choose: it is kept. Signed in, it is for this time only. */
export function keepOnDevice(s: SessionView | null, to: Measures): void {
  if (s?.signedIn) return;
  try {
    localStorage.setItem(KEY, to);
  } catch {
    /* refused: for this time only */
  }
}

/** The quick switch, over the ingredients, beside « ½ · 1× · 2× · 3× »: named in its list, and by its title, to stay short. */
export const measuresSwitch = (now: Measures): string =>
  `<select id="measures" class="msr" aria-label="${h('measures.label')}" title="${h('measures.label')}"><optgroup label="${h('measures.label')}">${MEASURES.map(
    m => `<option value="${m}"${m === now ? ' selected' : ''}>${h(`measures.${m}`)}</option>`,
  ).join('')}</optgroup></select>`;

/** « My measures », under the account page: saved as soon as one is chosen. */
export function measuresSection(el: HTMLElement, now: Measures): void {
  const box = document.createElement('section');
  box.className = 'card mt';
  box.id = 'myMeasures';
  box.innerHTML = `<h2 id="msrTitle">${h('measures.title')}</h2><p class="hint">${h('measures.hint')}</p>
    <div class="mt" role="radiogroup" aria-labelledby="msrTitle">${MEASURES.map(
      m => `<label class="chk"><input type="radio" name="measures" value="${m}"${m === now ? ' checked' : ''}>
      <span>${h(`measures.${m}`)}</span></label>`,
    ).join('')}</div>`;
  el.append(box);
  const radios = $$<HTMLInputElement>('input', box);
  let saved = now;
  box.onchange = async () => {
    const to = radios.find(r => r.checked)?.value;
    if (!isMeasures(to)) return;
    for (const r of radios) r.disabled = true;
    try {
      await api<MeasuresChoice>('PUT', '/measures', { measures: to });
      saved = to;
      forget();
      toast(tx('measures.saved'));
    } catch (e) {
      toast((e as Error).message, 6000, true);
    }
    for (const r of radios) {
      r.disabled = false;
      r.checked = r.value === saved;
    }
    // Disabled, it had lost the keyboard's focus.
    radios.find(r => r.checked)?.focus();
  };
}
