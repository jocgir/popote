// Signing in and signing up (#signin[&back=…]): descaps-common's sign-in form, the same in every app of descaps.ca,
// drawn here in Popote's frame and look (its texts are descaps-common's; its API is the server's /api/auth, signInApi):
//   1. an email address;
//   2. its password, when the account has one; else a 6-digit code sent to it (a new address: the code creates the
//      account, which may choose a password at that step, under the strength hint);
//   « Forgot password »: a reset code and a new password, then signing in with it.
// Each visit starts at the address (the last one prefilled); a change of language keeps the step. Once signed in, the
// page goes back to where it was (back=…). Locally, without a mail key, the code is shown.
import { mountSignIn } from 'descaps-common/ui/signin';
import { app, toast } from './dom.ts';
import { api } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { getSession, navLinks, forget } from './session.ts';
import { go } from './nav.ts';
import { lang, tx } from './lang.ts';
import { CLASSES } from './account.ts';

const back = (): string => new URLSearchParams(location.hash.slice(1)).get('back') || '';

/** The form mounted last: taken away before the page is drawn again. */
let mounted: { destroy: () => void } | null = null;

export async function viewSignIn(): Promise<void> {
  const s = await getSession();
  if (s === 'away') return;
  if (s === 'down') {
    fatal(tx('common.serverDown'));
    return;
  }
  if (s.signedIn) {
    go(back());
    return;
  }
  if (!s.enabled) {
    fatal(tx('home.noLogin'), navLinks(s));
    return;
  }
  // The form still on screen: this is a redraw (a change of language), which keeps the step; else a new visit.
  const resume = !!document.querySelector('form.si');
  mounted?.destroy();
  mounted = null;
  app.innerHTML = top(navLinks(s)) + `<main class="wrap narrow"><div class="card auth" id="signinForm"></div></main>${footer()}`;
  const el = document.getElementById('signinForm')!;
  try {
    mounted = await mountSignIn(el, {
      api: '/api/auth',
      account: '/api/account', // where a passkey offered after a code is added
      lang: lang(),
      classes: CLASSES,
      resume,
      // Popote's API helper: its errors come in the page's language.
      request: (method, url, body) => api(method, url.replace(/^\/api/, ''), body),
      // Popote's toast; a refusal shown nowhere else comes in red.
      notify: (text: string, error?: boolean) => toast(text, error ? 6000 : 4000, error),
      // Signed in: the session is read again, and the page goes back to where it was.
      onSignedIn: () => {
        forget();
        go(back());
      },
    });
  } catch (e) {
    fatal((e as Error).message, navLinks(s));
    return;
  }
  document.title = `${el.querySelector('h1')?.textContent || tx('nav.login')} · ${tx('layout.appName')}`;
}
