// When a recipe is really open: on screen for a moment. Its translation then starts (recipe.ts); a neighbour fetched
// beforehand, or a recipe skimmed past with the arrows or a swipe, starts none.

/** How long a recipe stays on screen before it counts as open, in milliseconds. */
export const DWELL = 2000;

let stop: () => void = () => {};
/** Forgets the recipe being timed, if any. */
export const notRead = (): void => stop();
/**
 * Calls `then` once the page has been on screen for DWELL, unless the reader leaves it before (another address) or this
 * is called again. A tab in the background does not count: the time starts over when it is back in front.
 */
export function onceRead(then: () => void): void {
  stop();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const watch = (): void => {
    clearTimeout(timer);
    if (!document.hidden)
      timer = setTimeout(() => {
        stop();
        then();
      }, DWELL);
  };
  stop = () => {
    clearTimeout(timer);
    removeEventListener('hashchange', stop);
    document.removeEventListener('visibilitychange', watch);
    stop = () => {};
  };
  addEventListener('hashchange', stop);
  document.addEventListener('visibilitychange', watch);
  watch();
}
