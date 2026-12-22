// « Looks like a recipe you have » (server/similar.ts): what an import offers when it finds one. The person links the
// two and compares them (src/ui/compare.ts), or creates a new recipe; nothing is done without their choice.
import type { ShareTarget, SimilarRecipe } from '../../shared/api.ts';
import { $, esc } from './dom.ts';
import { h } from './lang.ts';
import { go } from './nav.ts';

/** The recipe it looks like, by name; opened apart, so that the import is still there. */
export const looksLike = (s: SimilarRecipe): string =>
  `${h(s.known ? 'similar.known' : 'similar.looks')} <a href="#r=${encodeURIComponent(s.id)}" target="_blank">${esc(s.title)}</a>`;
export const similarButtons = (s: SimilarRecipe): string =>
  `<div class="row"><button type="button" class="btn sm" data-link>${h(s.known ? 'compare.link' : 'similar.link')}</button>
    <button type="button" class="btn sm ghost" data-create>${h('similar.create')}</button></div>`;
/** The choice's two buttons, in `box`: `url` is what was read, `create` makes a recipe of it, `leaving` comes before comparing. */
export function bindSimilar(box: ParentNode, s: SimilarRecipe, url: string, create: () => void, leaving?: () => void): void {
  $('[data-link]', box).onclick = () => {
    leaving?.();
    go(`compare=${encodeURIComponent(s.id)}${s.known ? '' : '&link=' + encodeURIComponent(url)}`);
  };
  $('[data-create]', box).onclick = create;
}

/** The recipes a bulk import left for the person to decide on, by address: kept while they compare one and come back. */
export const undecided = new Map<string, { title: string; similar: SimilarRecipe; readers: ShareTarget[] }>();
