import { setRouter, redraw } from './nav.ts';
import { langOf } from 'descaps-common/i18n';
import { bindLangPickers } from 'descaps-common/ui';
import { bindAppSwitchers } from 'descaps-common/ui/apps';
import { bindAccountMenus } from 'descaps-common/ui/account-menu';
import { startPwa } from 'descaps-common/ui/pwa';
import { lang, setLang, useLang, onLang, tx } from './lang.ts';
import { api } from './api.ts';
import { known } from './session.ts';
import { loadTags } from './tags.ts';
import { viewRecipes, viewExplore, placeFrom } from './home.ts';
import { viewRecipe } from './recipe.ts';
import { viewTranslation } from './translate.ts';
import { viewEdit } from './edit.ts';
import { viewImport } from './keeper.ts';
import { viewBulk } from './bulk.ts';
import { viewSignIn } from './signin.ts';
import { viewAccount } from './account.ts';
import { viewManage } from './group.ts';
import { viewWaiting } from './waiting.ts';
import { viewReview } from './review.ts';
import { viewCompare, viewSent } from './compare.ts';
import { viewSources } from './sources.ts';

// The categories' names in the page's language come first (src/ui/tags.ts): the views show them.
function route(): void {
  void loadTags().finally(show);
}
function show(): void {
  const h = new URLSearchParams(location.hash.slice(1));
  scrollTo(0, 0);
  const r = h.get('r'),
    edit = h.get('edit');
  if (r) {
    void viewRecipe(r, h.get('v'));
    return;
  }
  const tr = h.get('tr');
  if (tr) {
    void viewTranslation(tr, h.get('l') || '');
    return;
  }
  if (edit) {
    void viewEdit(edit);
    return;
  }
  if (h.has('new')) {
    void viewEdit(null);
    return;
  }
  if (h.has('import')) {
    void viewImport();
    return;
  }
  if (h.has('bulk')) {
    void viewBulk();
    return;
  }
  if (h.has('signin')) {
    void viewSignIn();
    return;
  }
  if (h.has('account')) {
    void viewAccount();
    return;
  }
  if (h.has('translations')) {
    void viewWaiting();
    return;
  }
  if (h.has('review')) {
    void viewReview();
    return;
  }
  const compare = h.get('compare');
  if (compare) {
    void viewCompare(compare);
    return;
  }
  if (h.has('sources')) {
    void viewSources();
    return;
  }
  if (h.has('send')) {
    void viewSent();
    return;
  }
  const manage = h.get('manage');
  if (manage) {
    void viewManage(manage);
    return;
  }
  if (h.has('explore')) {
    void viewExplore(h.get('q') || '');
    return;
  }
  void viewRecipes(placeFrom(h));
}
setRouter(route);
addEventListener('hashchange', route);
const describe = (): void => {
  document.querySelector('meta[name="description"]')?.setAttribute('content', tx('layout.description'));
};
// The logo's menu of the other apps of descaps.ca, drawn again with every view: bound once.
bindAppSwitchers();
bindAccountMenus();
// The language menu of the top bar: the page is drawn again in the chosen language (the API answers in it too).
// Logged in, the choice is kept on the account too, so it follows the person to their other devices and apps.
bindLangPickers(async l => {
  await setLang(l);
  // The account keeps the language (fr for fr-FR); the region stays this domain's cookie.
  if (known()?.signedIn) api('PUT', '/lang', { lang: langOf(l) }).catch(() => {});
  describe();
  redraw();
});
await useLang(lang());
describe();
// Installable: the service worker (dist/sw.js), the « new version » bar, the manifest and the home-screen name in the
// page's language (Popote in French, Pie otherwise).
const pwa = startPwa({ lang: lang(), name: tx('layout.appName'), classes: { button: 'btn sm', secondary: 'btn ghost sm' } });
onLang(l => pwa.setLang(l, tx('layout.appName')));
route();
