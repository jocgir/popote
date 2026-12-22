// The editor's categories: chosen from the existing ones (those of one's own recipes and of those shared with one,
// GET /api/tags), as removable chips, so a typo, a plural or another language does not start a new category. Typing
// suggests categories by their name in the page's language or as written, accents and case aside; a new one takes an
// explicit « Create « … » », the last suggestion, and shows as a chip marked new. An import brings
// existing ones only. Touch and keyboard alike: arrows, Enter (or a comma) to choose, Escape to close, Backspace removes
// the last chip.
// « Review categories » takes existing ones only: no « Create » there.
// The editor may offer categories worked out from the recipe (offer), below: a tap adds one, none is added alone.
// The input is an ARIA combobox and the suggestions its listbox.
import { LIMITS } from '../../shared/recipe.ts';
import { esc } from './dom.ts';
import { h, lang } from './lang.ts';
import { reachableTags, tagLabel } from './tags.ts';
import { existing, suggest, type TagOption as Option } from '../../shared/tags.ts';
import { locale } from 'descaps-common';

interface Chip {
  tag: string;
  fresh: boolean;
}

export interface TagPicker {
  /** The tags chosen, as the API takes them: existing ones as kept, new ones as typed. */
  value(): string[];
  /** Replaces the chips with existing categories (an import's, matched by the server). */
  set(tags: string[]): void;
  /** Categories to suggest below the field, those already chosen aside; none: no line at all. */
  offer(tags: string[]): void;
  /** Text typed and not yet chosen, if any. */
  pending(): string;
  focus(): void;
}

/** Draws the picker in `host`, its input getting `id` (for the field's label). `only`: existing categories, no « Create ». */
export function tagPicker(host: HTMLElement, id: string, initial: string[], only = false): TagPicker {
  let chips: Chip[] = [],
    options: Option[] = [],
    active = -1,
    open = false,
    offered: string[] = [];
  const listId = id + 'List';
  host.classList.add('tpick');
  host.innerHTML = `<ul class="tchips" aria-label="${h('edit.tags')}"></ul>
    <input type="text" id="${id}" role="combobox" aria-expanded="false" aria-controls="${listId}" aria-autocomplete="list"
      autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" maxlength="${LIMITS.tag + 10}" placeholder="${h('edit.tagsPlaceholder')}">
    <ul class="tlist" id="${listId}" role="listbox" aria-label="${h('edit.tags')}" hidden></ul>`;
  const list = host.querySelector<HTMLUListElement>('.tchips')!;
  const input = host.querySelector<HTMLInputElement>('input')!;
  const box = host.querySelector<HTMLUListElement>('.tlist')!;
  const tags = (): Record<string, number> => reachableTags();
  const name = (t: string): string => tagLabel(t);

  const offers = document.createElement('div');
  offers.className = 'toffer';
  offers.hidden = true;
  host.after(offers);
  const drawOffers = (): void => {
    const left = chips.length >= LIMITS.tags ? [] : offered.filter(t => !chips.some(c => c.tag === t));
    offers.innerHTML = left.length
      ? `<span>${h('edit.tagSuggested')}</span>` +
        left
          .map(
            t =>
              `<button type="button" data-tag="${esc(t)}" aria-label="${h('edit.tagAdd', { name: name(t) })}">+ ${esc(name(t))}</button>`,
          )
          .join('')
      : '';
    offers.hidden = !left.length;
  };
  offers.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-tag]');
    if (!b) return;
    chips.push({ tag: b.dataset.tag!, fresh: false });
    drawChips();
    // The keyboard's place, without opening the list (nor a phone's keyboard).
    (offers.querySelector<HTMLElement>('button') ?? list.querySelector<HTMLElement>('li:last-child button'))?.focus();
  });
  const drawChips = (): void => {
    list.innerHTML = chips
      .map(
        (
          c,
          i,
        ) => `<li class="tchip${c.fresh ? ' new' : ''}"><span>${esc(name(c.tag))}</span>${c.fresh ? `<small>${h('edit.tagNew')}</small>` : ''}
      <button type="button" data-rm="${i}" aria-label="${h('edit.tagRemove', { name: name(c.tag) })}">×</button></li>`,
      )
      .join('');
    input.hidden = chips.length >= LIMITS.tags;
    drawOffers();
  };
  const drawList = (): void => {
    box.innerHTML = options
      .map(
        (o, i) =>
          `<li role="option" id="${listId}-${i}" data-i="${i}" aria-selected="${i === active}"${'create' in o ? ' class="create"' : ''}>${
            'create' in o ? h('edit.tagCreate', { name: o.create }) : `${esc(name(o.tag))}<small>${tags()[o.tag] ?? ''}</small>`
          }</li>`,
      )
      .join('');
    box.hidden = !open || !options.length;
    input.setAttribute('aria-expanded', String(!box.hidden));
    if (active >= 0) {
      input.setAttribute('aria-activedescendant', `${listId}-${active}`);
      box.children[active]?.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };
  const refresh = (): void => {
    options = suggest(
      input.value,
      chips.map(c => c.tag),
      tags(),
      name,
      new Intl.Collator(locale(lang())).compare,
    ).filter(o => !only || 'tag' in o);
    // The first match is ready for Enter; « Create » never is: it takes choosing.
    active = input.value.trim() && options[0] && 'tag' in options[0] ? 0 : -1;
    open = true;
    drawList();
  };
  const close = (): void => {
    open = false;
    active = -1;
    drawList();
  };
  const add = (c: Chip): void => {
    if (chips.length < LIMITS.tags && !chips.some(x => x.tag === c.tag)) chips.push(c);
    input.value = '';
    drawChips();
    if (input.hidden) close();
    else refresh();
  };
  const choose = (o: Option): void => {
    if ('tag' in o) add({ tag: o.tag, fresh: false });
    else add({ tag: existing(o.create, tags(), name) ?? o.create.toLocaleLowerCase(), fresh: !existing(o.create, tags(), name) });
  };
  const remove = (i: number): void => {
    chips.splice(i, 1);
    drawChips();
  };

  input.addEventListener('input', refresh);
  input.addEventListener('focus', refresh);
  input.addEventListener('blur', () =>
    setTimeout(() => {
      if (document.activeElement !== input) close();
    }, 150),
  );
  input.addEventListener('keydown', e => {
    const n = options.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        refresh();
        return;
      }
      if (n) active = e.key === 'ArrowDown' ? (active + 1) % n : active <= 0 ? n - 1 : active - 1;
      drawList();
    } else if (e.key === 'Enter' || e.key === ',') {
      // Never sends the form from here; a comma, as the old field took, chooses too.
      if (e.key === ',' || open || input.value) e.preventDefault();
      if (open && active >= 0 && options[active]) choose(options[active]);
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        close();
      }
    } else if (e.key === 'Backspace' && !input.value && input.selectionStart === 0 && chips.length) {
      e.preventDefault();
      remove(chips.length - 1);
    }
  });
  // A finger or the mouse on a suggestion keeps the focus (and the iPad's keyboard) in the input.
  box.addEventListener('pointerdown', e => e.preventDefault());
  box.addEventListener('click', e => {
    const li = (e.target as Element).closest<HTMLElement>('[data-i]');
    if (li) {
      choose(options[Number(li.dataset.i)]);
      input.focus();
    }
  });
  list.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-rm]');
    if (b) {
      remove(Number(b.dataset.rm));
      input.focus();
    }
  });
  host.addEventListener('click', e => {
    if (e.target === host || e.target === list) input.focus();
  });

  const set = (list: string[]): void => {
    chips = list.slice(0, LIMITS.tags).map(tag => ({ tag, fresh: false }));
    drawChips();
  };
  // A recipe's own tags are kept as they are, even one no longer in reach (a recipe shared with one, its owner's tag).
  chips = initial.map(t => ({ tag: t, fresh: false }));
  drawChips();
  return {
    value: () => chips.map(c => c.tag),
    set,
    offer: tags => {
      offered = tags;
      drawOffers();
    },
    pending: () => input.value.trim(),
    focus: () => input.focus(),
  };
}
