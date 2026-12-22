// « Manage the group » (#manage=<group id>): descaps-common's screen, the same in every app of descaps.ca (the group's
// name, its members, couples, responsible parents and sub-groups), drawn here in Popote's frame and look. Its texts are
// descaps-common's; its API is the server's /api/groups/<id>/manage (manageApi). The account menu offers it for the
// groups the account manages; any active member may open it and read, only managers change anything.
import { mountGroupManager } from 'descaps-common/ui/group';
import { app, toast } from './dom.ts';
import { api } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { getSession, navLinks, forget, loginUrl } from './session.ts';
import { CLASSES } from './account.ts';
import { go } from './nav.ts';
import { lang, tx } from './lang.ts';

/** The screen mounted last: taken away before the page is drawn again (another visit, a change of language). */
let mounted: { destroy: () => void } | null = null;

export async function viewManage(gid: string): Promise<void> {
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
  app.innerHTML = top(navLinks(s)) + `<main class="wrap narrow" id="managePage"></main>${footer()}`;
  const el = document.getElementById('managePage')!;
  let first = true;
  try {
    mounted = await mountGroupManager(el, {
      api: `/api/groups/${encodeURIComponent(gid)}/manage`,
      lang: lang(),
      classes: { ...CLASSES, row: 'row' },
      request: (method, url, body) => api(method, url.replace(/^\/api/, ''), body),
      notify: (text: string, error?: boolean) => toast(text, error ? 6000 : 4000, error),
      // The group's name or the account's role may have changed: the session (its groups, the menu) is read again.
      onChange: () => {
        if (first) first = false;
        else forget();
      },
    });
  } catch (e) {
    fatal((e as Error).message, navLinks(s));
    return;
  }
  const title = el.querySelector('h1')?.textContent;
  document.title = (title ? `${title} · ` : '') + tx('layout.appName');
}
