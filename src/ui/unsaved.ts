// A form with something not saved yet: its page is marked (data-unsaved), and the « new version » bar waits while the mark
// is there (style.css). The mark is on the page itself, so it goes with it: nothing to undo when leaving.

/** Marks the page once something is typed, chosen or changed by a button. Returns the marking, for what a script fills in. */
export function watchUnsaved(page: HTMLElement): () => void {
  const mark = (): void => {
    page.dataset.unsaved = '';
  };
  page.addEventListener('input', mark);
  // Rows added, moved or removed, categories, photos: buttons that do not send the form.
  page.addEventListener('click', e => {
    if ((e.target as Element).closest('form button[type=button]')) mark();
  });
  return mark;
}
