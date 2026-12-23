// The titles a list shows, put in the page's language as they are translated (server/titles.ts): the list says which
// ones are on their way, and the page asks for them every few seconds. Each takes its place where it is: the list is not
// sorted again under the reader's eyes.
import type { RecipeCard, TitlesView } from '../../shared/api.ts';
import { api } from './api.ts';
import { retitle } from './browse.ts';
import { h } from './lang.ts';

const FIRST = 2000,
  EVERY = 4000,
  /** Looks in a row that bring nothing before giving up; ids asked about at once, as many as the server takes. */
  TRIES = 15,
  MOST = 100;

/** Follows the titles of a list drawn in `host`: `add` what each answer of the server says, `clear` when it is drawn anew. */
export function followTitles(host: HTMLElement, shown: () => RecipeCard[]): { add(t?: TitlesView): void; clear(): void } {
  const ids = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined,
    idle = 0,
    turn = 0,
    note: HTMLElement | null = null;
  const later = (): void => {
    if (!note) {
      note = document.createElement('p');
      note.className = 'hint mt';
      note.innerHTML = h('list.titlesTomorrow');
      host.insertAdjacentElement('afterend', note);
    }
  };
  const look = async (): Promise<void> => {
    const mine = turn;
    if (!host.isConnected) return;
    // A page in the background asks nothing meanwhile.
    if (!document.hidden) {
      const asked = [...ids].slice(0, MOST);
      const t = await api<TitlesView>('GET', '/titles?ids=' + asked.map(encodeURIComponent).join(',')).catch(() => null);
      if (mine !== turn || !host.isConnected) return;
      if (t) {
        const made = t.made ?? {};
        for (const r of shown()) if (made[r.id]) r.title = made[r.id];
        for (const [id, title] of Object.entries(made)) {
          const b = host.querySelector(`[data-id="${CSS.escape(id)}"] b`);
          if (b) b.textContent = title;
        }
        retitle(made);
        // Neither made nor waiting: given up for now, or no longer the reader's to see.
        for (const id of asked) if (!t.waiting.includes(id)) ids.delete(id);
        idle = Object.keys(made).length ? 0 : idle + 1;
        if (t.tomorrow) {
          later();
          return;
        }
      } else idle++;
    }
    if (ids.size && idle < TRIES) timer = setTimeout(look, EVERY);
  };
  return {
    add(t) {
      if (!t) return;
      if (t.tomorrow) later();
      else {
        for (const id of t.waiting) ids.add(id);
        turn++;
        idle = 0;
        clearTimeout(timer);
        timer = setTimeout(look, FIRST);
      }
    },
    clear() {
      turn++;
      clearTimeout(timer);
      ids.clear();
      note?.remove();
      note = null;
    },
  };
}
