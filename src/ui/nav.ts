// Navigation by the address's hash: #r=…, #edit=…, #new, #c=…, #q=…, #explore… (main.ts reads it).
let router: () => void | Promise<void> = () => {};
export const setRouter = (fn: () => void | Promise<void>): void => {
  router = fn;
};
/** Draws the current hash again (after a change of language, say); a view that waits gives its promise. */
export const redraw = (): void | Promise<void> => router();
/** Goes to a hash, and draws it again if it is already the current one (home included: its hash is '' or '#'). */
export const go = (h: string): void => {
  if (location.hash.replace(/^#/, '') === h) void router();
  else location.hash = h;
};
