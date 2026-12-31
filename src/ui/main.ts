// Entry point: reads the address's hash and draws the matching view.
//   (empty) the recipes' home page · #c=<tag> a category · #q=… a search · #all every recipe (each with &f=<filter>)
//   #explore[&q=…] public recipes
//   #r=…[&v=<lang>|original] a recipe, in a version · #tr=…&l=<lang> correcting its translation
//   #new a new recipe · #edit=… changing one of mine · #import importing a Recipe Keeper export
//   #import&url=<page> a new recipe, imported from that page (or from the address a shared text holds)
//   #bulk[&url=<page>] importing many recipes from the web, those a page leads to
//   #signin[&back=…] signing in or up · #account the account's addresses and password
//   #translations « Waiting translations »
//   #review « Review categories »
//   #compare=…[&link=<address>] a recipe beside what its source says now, or beside a page to link as its source · #sources « Check the sources »
//   #send&page=…&recipe=… a recipe sent by the « Send to Popote » bookmarklet
//   #manage=<group> « Manage the group »
import { importAddress, sharedHash } from '../../shared/address.ts';
import { setRouter, redraw } from './nav.ts';
import { langOf } from 'descaps-common/i18n';
import { bindAppSwitchers } from 'descaps-common/ui/apps';
import { bindHeaderEnds } from 'descaps-common/ui/header-end';
import { startPwa } from 'descaps-common/ui/pwa';
import { enableDrag } from './drag.ts';
import { lang, setLang, useLang, onLang, tx } from './lang.ts';
import { api } from './api.ts';
import { known } from './session.ts';
import { loadTags } from './tags.ts';
import { viewRecipes, viewExplore, placeFrom } from './home.ts';
import { viewRecipe } from './recipe.ts';
import { forgetOld } from './progress.ts';
import { sendUnsent } from './sync.ts';
import { arriving, inPlace } from './browse.ts';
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
function route(): Promise<void> {
  return loadTags().finally(show);
}
function show(): void | Promise<void> {
  const h = new URLSearchParams(location.hash.slice(1));
  const r = h.get('r'),
    edit = h.get('edit');
  // A recipe taking another's place: the one shown does not move, the new one starts at its top once drawn (browse.ts).
  if (!inPlace(arriving(r))) scrollTo(0, 0);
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
    const address = importAddress(location.hash);
    if (address === undefined) void viewImport();
    else void viewEdit(null, address);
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
    return viewAccount();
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
    void viewCompare(compare, h.get('link'));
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
// Opened from the system's share menu (the manifest's share_target): what it sent becomes the import's address, before
// anything else, so that signing in comes back to it.
const shared = sharedHash(location.search);
if (shared !== null) history.replaceState(null, '', location.pathname + '#' + shared);
setRouter(route);
addEventListener('hashchange', route);
const describe = (): void => {
  document.querySelector('meta[name="description"]')?.setAttribute('content', tx('layout.description'));
};
// The logo's menu of the other apps of descaps.ca, drawn again with every view: bound once.
bindAppSwitchers();
// The lists put in order by dragging (the editor's ingredients and photos): bound once too.
enableDrag();
// The language menu, in the top bar or on « My account »: the page is drawn again in the chosen language (the API answers in it too).
// Logged in, the choice is kept on the account too, so it follows the person to their other devices and apps.
bindHeaderEnds(async l => {
  await setLang(l);
  // The account keeps the language (fr for fr-FR); the region stays this domain's cookie.
  if (known()?.signedIn) api('PUT', '/lang', { lang: langOf(l) }).catch(() => {});
  describe();
  // « My account » is drawn after a call: its language menu gets the focus back once it is there.
  await redraw();
});
await useLang(lang());
describe();
// Installable: the service worker (dist/sw.js), the « new version » bar, the manifest and the home-screen name in the
// page's language (Popote in French, Pie otherwise). The bar waits while a recipe has ticks or a form is not saved: see
// .pwa-update in style.css.
const pwa = startPwa({ lang: lang(), name: tx('layout.appName'), classes: { button: 'btn sm', secondary: 'btn ghost sm' } });
onLang(l => pwa.setLang(l, tx('layout.appName')));
forgetOld();
addEventListener('online', () => void sendUnsent());
void route();
