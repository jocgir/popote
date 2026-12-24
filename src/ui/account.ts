// The account page (#account): descaps-common's « My account », the same page in every app of descaps.ca (addresses,
// password, language, images, signing out of every device), drawn here in Popote's frame and look, followed by Popote's
// own « My measures » and « My reading languages ». Its texts are
// descaps-common's; its API is the server's /api/account (accountApi). An old account without any address is sent here
// first (session.ts): the page says so itself and asks for one. A change of language draws it again (main.ts).
import { mountAccountPage, type AccountPageClasses } from 'descaps-common/ui/account';
import { app, toast } from './dom.ts';
import { api } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { getSession, navLinks, forget, loginUrl } from './session.ts';
import { go } from './nav.ts';
import { lang, tx } from './lang.ts';
import { measuresSection } from './measures.ts';
import { readingSection } from './translate.ts';

/** Popote's classes for the parts of descaps-common's pages (« My account », the sign-in form; public/style.css). */
export const CLASSES: Partial<AccountPageClasses> = {
  section: 'card mt',
  button: 'btn',
  secondary: 'btn ghost',
  small: 'btn sm ghost',
  label: 'f',
  hint: 'hint',
  error: 'err',
  notice: 'notice',
  tag: 'tag',
};

/** The page mounted last: taken away before the page is drawn again (another visit, a change of language). */
let mounted: { destroy: () => void } | null = null;

/** After a change on the account (primary address, image…): the session is read again, and the top bar drawn again. */
async function changed(): Promise<void> {
  forget();
  const s = await getSession();
  const bar = document.querySelector('header.top');
  if (typeof s === 'object' && bar && location.hash.startsWith('#account')) bar.outerHTML = top(navLinks(s, 'account'));
}

export async function viewAccount(): Promise<void> {
  const s = await getSession();
  if (s === 'away') return;
  if (s === 'down') {
    fatal(tx('common.serverDown'));
    return;
  }
  if (!s.signedIn) {
    go(loginUrl(s).slice(1));
    return;
  }
  mounted?.destroy();
  mounted = null;
  app.innerHTML =
    top(navLinks(s, 'account')) +
    `<main class="wrap narrow" id="accountPage"></main><div class="wrap narrow" id="readingBox"></div>${footer()}`;
  // Popote's own part: « My measures » (measures.ts) and « My reading languages » (recipes in several languages, translate.ts).
  measuresSection(document.getElementById('readingBox')!, s.measures);
  readingSection(document.getElementById('readingBox')!, s.reading);
  const el = document.getElementById('accountPage')!;
  let first = true;
  try {
    mounted = await mountAccountPage(el, {
      api: '/api/account',
      lang: lang(),
      classes: CLASSES,
      // Popote's API helper: its errors come in the page's language.
      request: (method, url, body) => api(method, url.replace(/^\/api/, ''), body),
      // Popote's toast; a refusal shown nowhere else comes in red.
      notify: (text: string, error?: boolean) => toast(text, error ? 6000 : 4000, error),
      onChange: () => {
        if (first) first = false;
        else void changed();
      },
      onSignedOut: () => {
        forget();
        go('');
      },
    });
  } catch (e) {
    fatal((e as Error).message, navLinks(s));
    return;
  }
  document.title = `${el.querySelector('h1')?.textContent || tx('nav.account')} · ${tx('layout.appName')}`;
}
