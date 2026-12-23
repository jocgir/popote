// A recipe read from a page's text, which describes none (server/pagetext.ts): what the import, the bulk import and
// the comparison with the source tell the person.
import type { ImportedRecipe } from '../../shared/api.ts';
import { h } from './lang.ts';

/** « Read from the page's text: please check it », and that the page holds other recipes; empty for a described one. */
export const fromText = (r: Pick<ImportedRecipe, 'fromText' | 'several'>): string =>
  r.fromText ? h('edit.fromText') + (r.several ? ' ' + h('edit.several') : '') : '';
