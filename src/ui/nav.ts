// Navigation by the address's hash: #r=…, #edit=…, #new, #c=…, #q=…, #explore… (main.ts reads it).
let router: () => void = () => {};
export const setRouter = (fn: () => void): void => {
  router = fn;
};
/** Draws the current hash again (after a change of language, say). */
export const redraw = (): void => router();
/** Goes to a hash, and draws it again if it is already the current one (home included: its hash is '' or '#'). */
export const go = (h: string): void => {
  if (location.hash.replace(/^#/, '') === h) router();
  else location.hash = h;
};
