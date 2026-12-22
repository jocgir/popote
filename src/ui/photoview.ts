// A recipe's photos, larger: a dialog over the page, from one photo to the next with ‹ ›, the arrow keys, Home and End,
// or a swipe. With it open, the page's own keys and swipes (src/ui/browse.ts) do nothing.
import { esc } from './dom.ts';
import { h, tx } from './lang.ts';

export function openPhotos(photos: string[], at: number, title: string): void {
  const n = photos.length;
  let i = at;
  const d = document.createElement('dialog');
  d.className = 'phdlg';
  d.innerHTML = `<img alt=""><button type="button" class="ib" data-close aria-label="${h('recipe.photoClose')}">✕</button>
    <button type="button" class="ib" data-by="-1" aria-label="${h('recipe.photoPrev')}">‹</button><button type="button" class="ib" data-by="1" aria-label="${h('recipe.photoNext')}">›</button>`;
  const img = d.querySelector('img')!;
  const show = (k: number): void => {
    i = (k + n) % n;
    img.src = photos[i];
    img.alt = tx('recipe.photoOf', { i: i + 1, n, title });
  };
  d.onclick = e => {
    const by = (e.target as Element).closest<HTMLElement>('[data-by]');
    if (by) show(i + Number(by.dataset.by));
    // ✕, or beside the photo.
    else if (e.target !== img) d.close();
  };
  d.onkeydown = e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const to = ({ ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: n - 1 } as Record<string, number>)[e.key];
    if (to !== undefined) {
      e.preventDefault();
      show(to);
    }
  };
  // One finger, mostly sideways; two fingers zoom.
  let from: Touch | null = null;
  d.ontouchstart = e => {
    from = e.touches.length === 1 ? e.touches[0] : null;
  };
  d.ontouchend = e => {
    if (!from) return;
    const dx = e.changedTouches[0].clientX - from.clientX,
      dy = e.changedTouches[0].clientY - from.clientY;
    from = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5 && (visualViewport?.scale ?? 1) < 1.05) show(i + (dx < 0 ? 1 : -1));
  };
  const away = (): void => d.close();
  addEventListener('hashchange', away);
  d.onclose = () => {
    removeEventListener('hashchange', away);
    d.remove();
  };
  d.setAttribute('aria-label', title);
  document.body.append(d);
  show(at);
  d.showModal();
}

/** The main photo of a recipe's page, with the others as thumbnails in its corner: they take no line of their own. */
export const photoHead = (photos: string[]): string =>
  photos.length < 2
    ? photos.map(p => `<img class="hero-ph" src="${esc(p)}" alt="">`).join('')
    : `<div class="phs-hero"><button type="button" data-photo="0" aria-label="${h('recipe.photoOpen', { i: 1, n: photos.length })}"><img class="hero-ph" src="${esc(photos[0])}" alt=""></button>
      <div class="phth">${photos
        .slice(1)
        .map(
          (p, i) =>
            `<button type="button" data-photo="${i + 1}" aria-label="${h('recipe.photoOpen', { i: i + 2, n: photos.length })}"><img src="${esc(p)}" alt="" loading="lazy"></button>`,
        )
        .join('')}</div></div>`;
