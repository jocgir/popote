// The ingredients in the editor: one row per line. A measured line has its quantity, a unit chosen from a list (in the
// recipe's language) and the ingredient, plus its plural when it has no unit (« œuf », « œufs »); the other rows are a
// section heading, a break between two groups, and « ou » between two choices. Text (a paste, an import, an older
// recipe) becomes rows through parseIngredient; a line it cannot read becomes a row with no quantity, as written.
import type { Lang } from 'descaps-common';
import { headingText, isAlternative, isHeading } from '../../shared/recipe.ts';
import { OR_WORD, UNIT_IDS, amountText, isMeasure, parseIngredient, unitName, type Ingredient, type Measure } from '../../shared/units.ts';
import { leadingAmount } from '../../shared/quantity.ts';
import { $$, esc } from './dom.ts';
import { h, tx } from './lang.ts';

type Row = { kind: 'item'; q: string; u: string; t: string; p: string } | { kind: 'heading'; t: string } | { kind: 'gap' } | { kind: 'or' };

const qtyText = (m: Measure, lang: Lang): string =>
  m.q === undefined ? '' : amountText(m.q, lang, m.u) + (m.q2 !== undefined ? '–' + amountText(m.q2, lang, m.u) : '');
const itemRow = (m: Measure, lang: Lang): Row => ({ kind: 'item', q: qtyText(m, lang), u: m.u || '', t: m.t, p: m.p || '' });
/** A stored or pasted line as a row. */
function rowOf(x: Ingredient, lang: Lang): Row {
  if (isMeasure(x)) return itemRow(x, lang);
  if (!x) return { kind: 'gap' };
  if (isAlternative(x)) return { kind: 'or' };
  if (isHeading(x)) return { kind: 'heading', t: headingText(x) };
  const m = parseIngredient(x, lang);
  return m ? itemRow(m, lang) : { kind: 'item', q: '', u: '', t: x, p: '' };
}

/** A typed quantity: « 2 », « 1 1/2 », « 1,5 », « ½ », « 2-3 »; null when empty, undefined when unreadable. */
function readQty(s: string): { q: number; q2?: number } | null | undefined {
  if (!s.trim()) return null;
  const lead = leadingAmount(s.trim());
  if (!lead || lead.rest.trim()) return undefined;
  return lead.q2 !== null ? { q: lead.q, q2: lead.q2 } : { q: lead.q };
}

export interface IngredientEditor {
  /** The lines to save, or the row whose quantity cannot be read. */
  value(): { lines: Ingredient[] } | { error: string; field: HTMLInputElement };
  /** Lines added at the end (a paste), or put in place of all (an import). */
  add(lines: Ingredient[], replace?: boolean): void;
  setLang(lang: Lang): void;
}

export function ingredientEditor(box: HTMLElement, initial: Ingredient[], startLang: Lang): IngredientEditor {
  let lang = startLang;
  let rows: Row[] = initial.map(x => rowOf(x, lang));
  if (!rows.length) rows.push({ kind: 'item', q: '', u: '', t: '', p: '' });

  const units = (u: string): string =>
    `<option value="">${h('edit.unitNone')}</option>` +
    UNIT_IDS.map(id => `<option value="${id}" ${id === u ? 'selected' : ''}>${esc(unitName(id, lang))}</option>`).join('');
  const buttons = (k: number): string => `<span class="ibtns">
    <button type="button" class="ib sm" data-act="up" aria-label="${h('edit.up')}" ${k ? '' : 'disabled'}>↑</button>
    <button type="button" class="ib sm" data-act="down" aria-label="${h('edit.down')}" ${k < rows.length - 1 ? '' : 'disabled'}>↓</button>
    <button type="button" class="ib sm" data-act="del" aria-label="${h('edit.remove')}">✕</button></span>`;
  const rowHtml = (r: Row, k: number): string => {
    if (r.kind === 'item')
      return `<div class="irow" data-k="${k}">
      <input class="iq" type="text" inputmode="decimal" autocomplete="off" value="${esc(r.q)}" placeholder="${h('edit.qty')}" aria-label="${h('edit.qty')}">
      <select class="iu" aria-label="${h('edit.unit')}">${units(r.u)}</select>
      <input class="it" type="text" autocomplete="off" value="${esc(r.t)}" placeholder="${h('edit.ingredient')}" aria-label="${h('edit.ingredient')}">
      ${buttons(k)}
      <input class="ip" type="text" autocomplete="off" value="${esc(r.p)}" placeholder="${h('edit.plural')}" aria-label="${h('edit.plural')}" ${r.u || !r.q ? 'hidden' : ''}></div>`;
    if (r.kind === 'heading')
      return `<div class="irow hdrow" data-k="${k}">
      <input class="it" type="text" autocomplete="off" value="${esc(r.t)}" placeholder="${h('edit.heading')}" aria-label="${h('edit.heading')}">${buttons(k)}</div>`;
    if (r.kind === 'gap') return `<div class="irow gaprow" data-k="${k}"><span class="sep">${h('edit.group')}</span>${buttons(k)}</div>`;
    return `<div class="irow orrow" data-k="${k}"><span class="orw">${esc(OR_WORD[lang])}</span>${buttons(k)}</div>`;
  };
  const draw = (focus?: { k: number; sel: string }): void => {
    box.innerHTML = rows.map(rowHtml).join('');
    if (focus) box.querySelector<HTMLElement>(`[data-k="${focus.k}"] ${focus.sel}`)?.focus();
  };
  const rowAt = (el: Element): number => Number(el.closest<HTMLElement>('[data-k]')?.dataset.k ?? -1);

  // Typing keeps the rows in step without drawing them again (the cursor stays put).
  const typed = (e: Event): void => {
    const el = e.target as HTMLInputElement,
      r = rows[rowAt(el)];
    if (!r || (r.kind !== 'item' && r.kind !== 'heading')) return;
    if (el.classList.contains('it')) r.t = el.value;
    if (r.kind !== 'item') return;
    if (el.classList.contains('iq')) r.q = el.value;
    if (el.classList.contains('ip')) r.p = el.value;
    if (el.classList.contains('iu')) r.u = el.value;
    const p = el.closest('.irow')?.querySelector<HTMLInputElement>('.ip');
    if (p) p.hidden = !!r.u || !r.q.trim();
  };
  box.oninput = typed;
  box.onchange = typed;
  box.onclick = e => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-act]');
    if (!b) return;
    const k = rowAt(b);
    if (b.dataset.act === 'del') {
      rows.splice(k, 1);
      if (!rows.length) rows.push({ kind: 'item', q: '', u: '', t: '', p: '' });
      draw();
      return;
    }
    const to = b.dataset.act === 'up' ? k - 1 : k + 1;
    if (to < 0 || to >= rows.length) return;
    [rows[k], rows[to]] = [rows[to], rows[k]];
    draw({ k: to, sel: `[data-act="${b.dataset.act}"]` });
  };
  // Enter adds the next ingredient below, rather than sending the form.
  box.onkeydown = e => {
    if (e.key !== 'Enter' || !(e.target as Element).matches('input')) return;
    e.preventDefault();
    const k = rowAt(e.target as Element);
    rows.splice(k + 1, 0, { kind: 'item', q: '', u: '', t: '', p: '' });
    draw({ k: k + 1, sel: '.iq' });
  };
  draw();

  for (const b of $$<HTMLButtonElement>('[data-add]'))
    b.onclick = () => {
      const kind = b.dataset.add as Row['kind'];
      rows.push(kind === 'item' ? { kind, q: '', u: '', t: '', p: '' } : kind === 'heading' ? { kind, t: '' } : ({ kind } as Row));
      draw({ k: rows.length - 1, sel: kind === 'item' ? '.iq' : kind === 'heading' ? '.it' : '[data-act="del"]' });
    };

  return {
    value() {
      const lines: Ingredient[] = [];
      for (const [k, r] of rows.entries()) {
        if (r.kind === 'gap') lines.push('');
        else if (r.kind === 'or') lines.push(OR_WORD[lang]);
        else if (r.kind === 'heading') {
          if (r.t.trim()) lines.push(headingText(r.t.trim()) + ':');
        } else {
          const q = readQty(r.q),
            t = r.t.trim();
          if (q === undefined)
            return {
              error: tx('edit.badQty', { q: r.q.trim() }),
              field: box.querySelector<HTMLInputElement>(`[data-k="${k}"] .iq`) as HTMLInputElement,
            };
          if (!q && !r.u) {
            if (t) lines.push(t);
            continue;
          }
          if (!t && !q) continue;
          const m: Measure = { t };
          if (q) Object.assign(m, q);
          if (r.u) m.u = r.u;
          else if (r.p.trim() && r.p.trim() !== t) m.p = r.p.trim();
          lines.push(m);
        }
      }
      return { lines };
    },
    add(lines, replace = false) {
      const added = lines.map(x => rowOf(x, lang));
      const empty = rows.length === 1 && rows[0].kind === 'item' && !rows[0].q && !rows[0].t;
      rows = replace || empty ? added : [...rows, ...added];
      draw();
    },
    setLang(l) {
      lang = l;
      draw();
    },
  };
}
