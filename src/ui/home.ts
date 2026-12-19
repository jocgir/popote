// The lists: my book (#), what my groups share (#family), the public recipes (#explore). Logged out, the welcome page:
// what the app is, logging in, and the public recipes.
import type { BookView, ExploreView, SessionView } from '../../shared/api.ts';
import { $, app, esc } from './dom.ts';
import { api } from './api.ts';
import { top, footer, potArt, fatal } from './layout.ts';
import { getSession, navLinks, loginUrl } from './session.ts';
import { cardList } from './cards.ts';
import { h, tx } from './lang.ts';

const explore = async (q: string): Promise<ExploreView['recipes']> => (await api<ExploreView>('GET', '/explore' + (q.trim() ? '?q=' + encodeURIComponent(q.trim()) : ''))).recipes;

function down(): void {
  app.innerHTML = top() + `<main class="wrap narrow"><div class="card center"><h2>${h('home.down')}</h2>
    <p class="hint">${h('home.downHint')}</p><button class="btn mt" id="retry">${h('home.retry')}</button></div></main>${footer()}`;
  $('#retry').onclick = () => location.reload();
}

/** The welcome page, logged out: the pitch, logging in, and the public recipes. */
async function welcome(s: SessionView): Promise<void> {
  const hero = `<div class="hero"><div><h1>${h('home.headline')}</h1><p>${h('home.pitch')}</p>
    <ul class="pts"><li>${h('home.point.family')}</li><li>${h('home.point.public')}</li><li>${h('home.point.scale')}</li><li>${h('home.point.import')}</li></ul>
    ${s.enabled && s.login ? `<a class="btn big gold mt" href="${esc(loginUrl(s))}">${h('home.login')}</a><p class="sub">${h('home.loginHint')}</p>`
      : `<p class="sub">${h('home.noLogin')}</p>`}</div><div class="art">${potArt()}</div></div>`;
  app.innerHTML = top(navLinks(s), hero) + `<main class="wrap"><h2>${h('home.latest')}</h2><div id="list" class="mt"></div></main>${footer()}`;
  cardList($('#list'), await explore('').catch(() => []), { showAuthor: true, empty: tx('explore.empty'), search: explore });
}

export async function viewList(tab: 'mine' | 'family' | 'explore', q = ''): Promise<void> {
  const s = await getSession();
  if (s === 'away') return;
  if (s === 'down') { down(); return; }
  if (!s.email && tab !== 'explore') { document.title = tx('layout.appName'); await welcome(s); return; }
  document.title = `${tx(`nav.${tab}`)} · ${tx('layout.appName')}`;
  const head: Record<typeof tab, string> = {
    mine: `<h1>${h('book.title')}</h1><p class="hint">${h('book.hint')} <a href="#import">${h('keeper.link')}</a></p>`,
    family: `<h1>${h('family.title')}</h1><p class="hint">${h('family.hint', { groups: s.groups.map(g => g.name).join(', ') })}</p>`,
    explore: `<h1>${h('explore.title')}</h1><p class="hint">${h('explore.hint')}</p>`
  };
  app.innerHTML = top(navLinks(s, tab)) + `<main class="wrap"><div class="head">${head[tab]}</div><div id="list" class="mt"><p class="empty">${h('common.loading')}</p></div></main>${footer()}`;
  try {
    if (tab === 'explore') { cardList($('#list'), await explore(q), { showAuthor: true, empty: tx('explore.empty'), search: explore, q }); return; }
    const book = await api<BookView>('GET', '/recipes');
    if (tab === 'mine') cardList($('#list'), book.mine, { showAuthor: false, empty: tx('book.empty') });
    else cardList($('#list'), book.family, { showAuthor: true, empty: tx('family.empty') });
  } catch (e) { fatal((e as Error).message, navLinks(s)); }
}
