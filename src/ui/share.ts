// Whom a recipe is shared with, and who may edit it: the picker of the edit page (the owner's only), and the names
// as the recipe page says them. Both pick from the owner's Potluck groups: a whole group, some of its sub-groups (what
// Potluck calls families), some of its people, in any mix.
import type { Recipe, ShareGroup, ShareKind, ShareTarget, ShareView } from '../../shared/api.ts';
import { $$, esc } from './dom.ts';
import { h, type MessageKey } from './lang.ts';

const key = (t: ShareTarget): string => t.kind + ':' + t.id;
const box = (kind: ShareKind, id: string, on: boolean): string =>
  `<input type="checkbox" data-share="${kind}" data-id="${esc(id)}" ${on ? 'checked' : ''}>`;

/**
 * A picker for one role ('read' or 'edit'): per group, « the whole group », then its families and its people as
 * small boxes. Ticking the whole group sets the others aside (it already reaches them). A group with something ticked
 * starts open; the others start closed, to keep the page short.
 */
export function sharePicker(role: 'read' | 'edit', groups: ShareGroup[], chosen: ShareTarget[]): string {
  const on = new Set(chosen.map(key));
  return `<div class="spick" data-role="${role}">${groups
    .map(g => {
      const whole = on.has(key({ kind: 'group', id: g.id }));
      const any =
        whole ||
        g.families.some(f => on.has(key({ kind: 'family', id: f.id }))) ||
        g.members.some(m => on.has(key({ kind: 'member', id: m.id })));
      const pick = (kind: ShareKind, list: { id: string; name: string }[], label: MessageKey): string =>
        list.length
          ? `<p class="slab">${h(label)}</p><div class="picks">${list.map(x => `<label class="pick">${box(kind, x.id, on.has(key({ kind, id: x.id })))}<span>${esc(x.name)}</span></label>`).join('')}</div>`
          : '';
      return `<details class="sgroup" ${any || groups.length === 1 ? 'open' : ''}><summary>${esc(g.name)}</summary>
      <label class="chk">${box('group', g.id, whole)}<span>${h('share.wholeGroupBox')}<small>${h(role === 'read' ? 'share.wholeGroupReadHint' : 'share.wholeGroupEditHint')}</small></span></label>
      <fieldset class="sparts" ${whole ? 'disabled' : ''}>${pick('family', g.families, 'share.families')}${pick('member', g.members, 'share.people')}</fieldset>
    </details>`;
    })
    .join('')}</div>`;
}
/** Ticking « the whole group » sets its families and people aside. */
export function wirePickers(root: ParentNode = document): void {
  for (const c of $$<HTMLInputElement>('.spick [data-share=group]', root))
    c.onchange = () => {
      const parts = c.closest('.sgroup')?.querySelector<HTMLFieldSetElement>('.sparts');
      if (parts) parts.disabled = c.checked;
    };
}
/** What a picker holds: the whole groups ticked, and the families and people of the other groups. */
export function pickerValue(role: 'read' | 'edit', root: ParentNode = document): ShareTarget[] {
  return $$<HTMLInputElement>(`.spick[data-role=${role}] [data-share]`, root)
    .filter(c => c.checked && !c.matches(':disabled'))
    .map(c => ({ kind: c.dataset.share as ShareKind, id: c.dataset.id as string }));
}

/** The shares the recipe has, as the pickers take them (the owner gets their ids). */
const targets = (list: Recipe['readers'] | undefined): ShareTarget[] =>
  (list || []).filter(v => v.id).map(v => ({ kind: v.kind, id: v.id as string }));

/** Whom it is shared with and who may edit it: the owner's part of the editor, and the recipe page's « Share ». */
export function shareFields(r: Partial<Recipe>, options: ShareGroup[]): string {
  const none = `<p class="hint">${h('edit.noGroups')}</p>`;
  return `<fieldset class="share"><legend>${h('edit.share')}</legend>
      <label class="chk"><input type="checkbox" id="public" ${r.public ? 'checked' : ''}><span>${h('edit.public')}<small>${h('edit.publicHint')}</small></span></label>
      <p class="hint">${h('edit.shareHint')}</p>
      ${options.length ? sharePicker('read', options, targets(r.readers)) : none}
      <p class="hint">${h('edit.privateHint')}</p>
    </fieldset>
    <fieldset class="share"><legend>${h('edit.editors')}</legend>
      <p class="hint">${h('edit.editorsHint')}</p>
      ${options.length ? sharePicker('edit', options, targets(r.editors)) : none}
    </fieldset>`;
}

/** Shares as a list, for a sentence: each by its own name, a group's, a sub-group's or a person's (« Les Giroux »). Plain text, to escape. */
export const shareList = (list: ShareView[]): string => [...new Set(list.map(s => s.name))].join(', ');
