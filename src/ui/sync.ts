// The ticks and servings of a signed-in person, on all their devices (/api/recipes/:id/progress). The page works from
// the device's own copy (progress.ts), at once and without a network; this sends what changed and brings in what the
// other devices did, merged line by line (shared/progress.ts, mergeProgress).
//
// Only for the recipe shown, on screen: a look when it opens and when the page is back; then, while somebody cooks, a
// look every few seconds. Nothing in the background, nothing signed out.
import { ACCOUNT_HEADER, type ProgressView } from '../../shared/api.ts';
import { lastChange, mergeProgress, notAhead, type Lines, type Progress } from '../../shared/progress.ts';
import { api, ApiError } from './api.ts';
import { markSent, progressAlone, sameProgress, saveProgress, ticksAccount, unsentProgress, type Sent } from './progress.ts';

/** A change is sent after this long, to go with those that follow it; in milliseconds, as all of these. */
export const SOON = 500;
/** At most one write in that time. */
export const GAP = 2000;
/** Between two looks at what the other devices did, while there are changes, on any of them. */
export const LOOK = 4000;
/** With none for LULL (it simmers), or when the last look failed: less often. */
export const LOOK_SLOWLY = 15_000;
export const LULL = 10 * 60 * 1000;
/** With none for that long, nobody is cooking: no more looks, until a tick or the page being back on screen. */
export const DONE = 2 * 60 * 60 * 1000;

/** The recipe page, as this needs it. */
export interface Page {
  id: string;
  lines: Lines;
  /** What it shows now: another object after each change. */
  progress: () => Progress;
  /** Shows this instead. */
  show: (p: Progress) => void;
  /** It is still the page shown. */
  here: () => boolean;
  /** The server says that this account is no longer the one signed in. */
  signedOut: () => void;
}
export interface Sync {
  /** Ticked, cleared or other servings, here: kept on the device, and sent in a moment. */
  changed: () => void;
  /** What the device keeps was read again (another tab changed it). */
  reread: (s: Sent) => void;
  stop: () => void;
}

/** One exchange with the server. It outlives the page (keepalive), so that a tick made just before leaving goes. */
const ask = (account: string, id: string, since: number, send: Progress | null): Promise<ProgressView> => {
  // An older iPad has no AbortSignal.timeout: it waits as long as the browser does.
  const path = `/recipes/${encodeURIComponent(id)}/progress`,
    more = { keepalive: true, headers: { [ACCOUNT_HEADER]: account }, signal: AbortSignal.timeout?.(10_000) };
  return send
    ? api<ProgressView>('PUT', path, { since, progress: progressAlone(send) }, more)
    : api<ProgressView>('GET', `${path}?since=${since}`, undefined, more);
};
/** Refused, rather than out of reach: asking again would not help. */
const refused = (e: unknown): number => (e instanceof ApiError && e.status >= 400 && e.status < 500 ? e.status : 0);

/** Keeps a recipe page in step with the person's other devices, first after `wait`. Signed out: on the device only. */
export function syncProgress(page: Page, sent: Sent, wait = 0): Sync {
  const account = ticksAccount();
  if (!account) return { changed: () => saveProgress(page.id, page.progress()), reread: () => {}, stop: () => {} };

  let { version, unsent } = sent;
  /** When someone last changed something, on any device, by this one's clock. */
  let last = lastChange(page.progress());
  let unsentAt = 0,
    askedAt = 0,
    wroteAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false,
    /** Leaving while busy: what is left goes right after. */
    hurry = false,
    failed = false,
    off = false,
    stopped = false;
  const here = (): boolean => !stopped && page.here() && ticksAccount() === account;

  const schedule = (): void => {
    clearTimeout(timer);
    if (off || busy || document.visibilityState !== 'visible' || !here()) return;
    const now = Date.now(),
      quiet = now - last;
    let at: number;
    if (!unsent && quiet >= DONE) return;
    if (failed) at = askedAt + LOOK_SLOWLY;
    else if (unsent) at = Math.max(unsentAt + SOON, wroteAt + GAP);
    else at = askedAt + (quiet < LULL ? LOOK : LOOK_SLOWLY);
    timer = setTimeout(exchange, Math.max(0, at - now));
  };

  const heard = (a: ProgressView, mine: Progress | null): void => {
    if (a.progress) {
      // Newer than what this device had, or in the way of what it sent. Left meanwhile: sent when it is next opened.
      if (!here()) return;
      const theirs = a.progress,
        all = mergeProgress(page.lines, notAhead(page.progress(), a.now), theirs);
      version = a.version;
      last = Math.max(last, Date.now() - Math.max(0, a.now - lastChange(theirs)));
      // An older app on the other device dropped the factor: it is given back to the server.
      unsent = (unsent && !sameProgress(all, mergeProgress(page.lines, theirs))) || all.factor !== theirs.factor;
      page.show(all);
      saveProgress(page.id, page.progress(), { version, unsent }, last);
      return;
    }
    version = a.version;
    if (!mine || a.progress === null) return;
    wroteAt = Date.now();
    unsent = page.progress() !== mine;
    markSent(account, page.id, mine, version);
    // Dated by a clock that is ahead: brought back here too, as the server did.
    const p = notAhead(page.progress(), a.now);
    if (p === page.progress() || !here()) return;
    page.show(p);
    saveProgress(page.id, page.progress(), { version, unsent });
  };

  async function exchange(): Promise<void> {
    clearTimeout(timer);
    if (busy || off) return;
    busy = true;
    askedAt = Date.now();
    const mine = unsent ? page.progress() : null;
    try {
      heard(await ask(account!, page.id, version, mine), mine);
      failed = false;
    } catch (e) {
      failed = true;
      off = !!refused(e);
      if (refused(e) === 401) page.signedOut();
    }
    busy = false;
    if (hurry) {
      hurry = false;
      if (unsent && !failed) return exchange();
    }
    schedule();
  }
  /** Leaving, or in the background: what is not sent yet goes now. */
  const flush = (): void => {
    clearTimeout(timer);
    if (busy) hurry = true;
    else if (unsent) void exchange();
  };
  const look = (): void => {
    if (!here()) return;
    // Several events say, together, that the page is back: one look.
    if (failed || Date.now() - askedAt >= 1000) void exchange();
    else schedule();
  };
  const seen = (): void => (document.visibilityState === 'visible' ? look() : flush());
  const elsewhere = (): void => {
    if (!page.here()) stop();
  };
  const events: [EventTarget, string, () => void][] = [
    [document, 'visibilitychange', seen],
    [globalThis, 'pageshow', look],
    [globalThis, 'pagehide', flush],
    [globalThis, 'focus', look],
    [globalThis, 'online', look],
    [globalThis, 'hashchange', elsewhere],
  ];
  for (const [on, name, then] of events) on.addEventListener(name, then);
  function stop(): void {
    if (stopped) return;
    stopped = true;
    for (const [on, name, then] of events) on.removeEventListener(name, then);
    flush();
  }

  // A recipe passed by, going through a list, asks nothing.
  timer = setTimeout(() => {
    if (here() && document.visibilityState === 'visible') void exchange();
  }, wait);

  return {
    changed: () => {
      last = Date.now();
      if (!unsent) unsentAt = last;
      unsent = true;
      saveProgress(page.id, page.progress(), { version, unsent });
      schedule();
    },
    reread: s => {
      ({ version, unsent } = s);
      last = Math.max(last, lastChange(page.progress()));
      schedule();
    },
    stop,
  };
}

let sending = false;
/**
 * Sends what was ticked without a network on recipes left since: once the session is known, and when the connection is
 * back. Another device came first: that one waits until the recipe is opened, which has the lines to merge on.
 */
export async function sendUnsent(): Promise<void> {
  const account = ticksAccount();
  if (!account || sending) return;
  sending = true;
  const open = new URLSearchParams(location.hash.slice(1)).get('r');
  try {
    for (const [id, p] of unsentProgress())
      if (id !== open)
        try {
          const a = await ask(account, id, p.version, p);
          if (a.progress === undefined) markSent(account, id, p, a.version);
        } catch (e) {
          if (!refused(e) || refused(e) === 401) return;
        }
  } finally {
    sending = false;
  }
}
