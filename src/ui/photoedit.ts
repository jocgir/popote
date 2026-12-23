// The editor's photos: chosen (several at once), dropped or pasted, put in order (the first is the main one) and
// removed. A photo dragged from a web page may come as its address only: the server then fetches it. Nothing is sent
// before the recipe is saved.
import type { PhotoAdded, PhotosArranged } from '../../shared/api.ts';
import { LIMITS } from '../../shared/recipe.ts';
import { esc, toast } from './dom.ts';
import { api, upload } from './api.ts';
import { h, tx } from './lang.ts';
import { shrink } from './photo.ts';

/** One the recipe has (its address), one made lighter here to send, or one the server will fetch (`imported`: from the page imported). */
type Item = { had: string } | { blob: Blob; src: string } | { url: string; imported?: boolean };
const srcOf = (p: Item): string => ('had' in p ? p.had : 'blob' in p ? p.src : p.url);

/** The address of the picture dragged from a page: the image itself first (it may be inside a link), else a link. */
function draggedUrl(d: DataTransfer): string {
  const html = d.getData('text/html');
  const src = html && new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.getAttribute('src');
  const url =
    src ||
    d
      .getData('text/uri-list')
      .split(/\r?\n/)
      .find(l => l && !l.startsWith('#')) ||
    '';
  return /^(https?:|data:image\/)/i.test(url) ? url : '';
}
const images = (files: Iterable<File>): File[] => [...files].filter(f => f.type.startsWith('image/'));

export interface PhotoEditor {
  /** The photo of a page just imported: instead of the one of an earlier import, unless the person added their own. */
  imported(url: string): void;
  /** Sends what changed to a recipe just saved. What could not be sent is said; the rest is kept. */
  save(id: string): Promise<void>;
}
/** `added` is called for each photo added (chosen, dropped or pasted). */
export function photoEditor(box: HTMLElement, had: string[], added: () => void): PhotoEditor {
  let items: Item[] = had.map(a => ({ had: a }));
  /** Photos being made lighter: saving waits for them. */
  let adding: Promise<void> = Promise.resolve();
  box.className = 'phedit';
  box.innerHTML = `<ol class="phl"></ol><div class="row"><button type="button" class="btn ghost sm" data-add>${h('edit.photoAdd')}</button>
    <input type="file" id="phFile" accept="image/*" multiple hidden><span class="hint">${h('edit.photoDrop')}</span></div>`;
  const list = box.querySelector('ol')!,
    file = box.querySelector('input')!,
    choose = box.querySelector<HTMLButtonElement>('[data-add]')!;

  const draw = (focus?: { i: number; act: string }): void => {
    list.innerHTML = items
      .map((p, i) => {
        const btn = (act: string, label: string, mark: string, off = false): string =>
          `<button type="button" class="ib sm" data-act="${act}" aria-label="${esc(`${label} (${i + 1} / ${items.length})`)}" ${off ? 'disabled' : ''}>${mark}</button>`;
        return `<li data-i="${i}"><div class="ph"><img src="${esc(srcOf(p))}" alt="" referrerpolicy="no-referrer">${i || items.length < 2 ? '' : `<small>${h('edit.photoMain')}</small>`}</div>
        <div class="phb">${items.length > 1 ? btn('up', tx('edit.photoEarlier'), '←', !i) + btn('down', tx('edit.photoLater'), '→', i === items.length - 1) : ''}${btn('del', tx('edit.photoRemove'), '✕')}</div></li>`;
      })
      .join('');
    choose.disabled = items.length >= LIMITS.photos;
    if (!focus) return;
    const li = list.querySelector(`[data-i="${Math.min(focus.i, items.length - 1)}"]`);
    // At an end, the button used is off: the other one.
    (
      li?.querySelector<HTMLElement>(`[data-act="${focus.act}"]:not(:disabled)`) ??
      li?.querySelector<HTMLElement>('button:not(:disabled)') ??
      choose
    ).focus();
  };
  const full = (): boolean => {
    if (items.length < LIMITS.photos) return false;
    toast(tx('edit.photosMax', { max: LIMITS.photos }), 4000);
    return true;
  };
  const add = (files: Blob[]): void => {
    adding = adding.then(async () => {
      for (const f of files) {
        if (full()) return;
        try {
          const blob = await shrink(f);
          items.push({ blob, src: URL.createObjectURL(blob) });
          added();
          draw();
        } catch (x) {
          // The browser's own errors are not for people to read.
          toast((x as Error).name === 'Error' ? (x as Error).message : tx('edit.photoUnreadable'), 4000);
        }
      }
    });
  };
  /** One known by its address only: shown from there; if it does not show, it is no photo. */
  const addUrl = async (url: string): Promise<void> => {
    if (/^data:/i.test(url)) {
      try {
        add([await (await fetch(url)).blob()]);
      } catch {
        toast(tx('edit.photoLinkFailed'), 5000);
      }
      return;
    }
    if (full()) return;
    const p: Item = { url };
    items.push(p);
    added();
    draw();
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      if (!items.includes(p)) return;
      items = items.filter(x => x !== p);
      draw();
      toast(tx('edit.photoLinkFailed'), 5000);
    };
    img.src = url;
  };

  choose.onclick = () => file.click();
  file.onchange = () => {
    add([...(file.files || [])]);
    file.value = '';
  };
  list.onclick = e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (!b) return;
    const i = Number(b.closest('li')!.dataset.i),
      act = b.dataset.act!;
    if (act === 'del') {
      items.splice(i, 1);
      draw({ i, act });
      return;
    }
    const j = act === 'up' ? i - 1 : i + 1;
    [items[i], items[j]] = [items[j], items[i]];
    draw({ i: j, act });
  };

  // Dropped on the photos: added. Beside them: nothing, rather than the browser leaving the page for the file and the
  // edit being lost. Text, or a link dropped in a field, is left to the browser.
  const isField = (t: EventTarget | null): boolean =>
    t instanceof Element && !!t.closest('textarea, input:not([type=file]), [contenteditable]');
  const mine = (e: DragEvent): boolean => {
    const types = e.dataTransfer?.types || [];
    return types.includes('Files') || (types.includes('text/uri-list') && !isField(e.target));
  };
  const inside = (e: Event): boolean => e.target instanceof Node && box.contains(e.target);
  const onDrag = (e: DragEvent): void => {
    if (!mine(e)) return;
    e.preventDefault();
    const ok = inside(e) && items.length < LIMITS.photos;
    e.dataTransfer!.dropEffect = ok ? 'copy' : 'none';
    box.classList.toggle('over', ok);
  };
  const onLeave = (e: DragEvent): void => {
    if (!(e.relatedTarget instanceof Node && box.contains(e.relatedTarget))) box.classList.remove('over');
  };
  const onDrop = (e: DragEvent): void => {
    box.classList.remove('over');
    if (!mine(e)) return;
    e.preventDefault();
    if (!inside(e)) return;
    const files = images(e.dataTransfer!.files),
      url = draggedUrl(e.dataTransfer!);
    if (files.length) add(files);
    else if (url) void addUrl(url);
    else toast(tx('edit.photoUnreadable'), 4000);
  };
  // An image pasted anywhere on the page, except where the clipboard also has text and a field to receive it.
  const onPaste = (e: ClipboardEvent): void => {
    const files = images(e.clipboardData?.files || []);
    if (!files.length || (isField(e.target) && e.clipboardData!.types.includes('text/plain'))) return;
    e.preventDefault();
    add(files);
  };
  const live = <E extends Event>(type: string, f: (e: E) => void): void => {
    const on = (e: Event): void => {
      if (box.isConnected) f(e as E);
      else document.removeEventListener(type, on);
    };
    document.addEventListener(type, on);
  };
  live('dragover', onDrag);
  live('dragleave', onLeave);
  live('drop', onDrop);
  live('paste', onPaste);
  draw();

  return {
    imported(url) {
      const kept = items.filter(p => !('url' in p && p.imported));
      if (!kept.length) items = [{ url, imported: true }];
      draw();
    },
    async save(id) {
      await adding;
      const at = `/recipes/${encodeURIComponent(id)}/photo`;
      const kept = items.flatMap(p => ('had' in p ? [p.had] : [])),
        remove = had.filter(a => !kept.includes(a));
      const arrange = async (order: string[], gone: string[] = []): Promise<string[]> =>
        (await api<PhotosArranged>('PUT', at + 's', { order, remove: gone })).photos;
      try {
        // Those taken off first, to make room; the kept ones may then have a new address, in the same order.
        const now = remove.length || kept.some((a, i) => a !== had[i]) ? await arrange(kept, remove) : kept;
        const order: string[] = [];
        let next = 0,
          sent = 0,
          mixed = false;
        for (const p of items) {
          if ('had' in p) {
            order.push(now[next++]);
            mixed ||= sent > 0;
            continue;
          }
          try {
            order.push(
              'blob' in p
                ? await upload<PhotoAdded>(at, p.blob).then(r => r.photo)
                : (await api<PhotoAdded>('POST', at, { url: p.url })).photo,
            );
            sent++;
          } catch (x) {
            toast('url' in p ? tx('edit.photoNotFetched') : (x as Error).message, 5000);
          }
        }
        // New ones went after the others: put among them where they were placed.
        if (mixed) await arrange(order);
      } catch (x) {
        toast((x as Error).message, 5000);
      }
    },
  };
}
