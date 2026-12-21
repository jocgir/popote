# Popote / Pie: recipes to share with family and friends

*[Version française : LISEZMOI.md](LISEZMOI.md)*

Recipes to keep and to share with your groups, family or friends, with no ads, in twelve languages. Its name follows the language: **Popote** in French, **Pie** in every other language. Both addresses (`popote.descaps.ca`, `pie.descaps.ca`) serve the same app.

- **Each recipe is yours**, and you decide who reads it: nobody else (private); any mix of whole groups, sub-groups of a group and people of a group (read in Potluck: a group of family or friends, its sub-groups are what Potluck calls families); or everyone (public: anyone with its link, and listed in Explore). Sharing gives reading only.
- **Editors**: separately, you choose who may also edit a recipe, with the same choices (a group, sub-groups, people). They change its content and photo; only you delete it, change whom it is shared with or who edits it, or make it public. The recipe page says who reads it and who may edit it.
- **Share without editing**: on its page, the recipe's owner has **Share**: the same choices as in the editor (public, whom it is shared with, who may edit it), saved alone (`PUT /api/recipes/:id/sharing`), without touching the recipe or its date; a public recipe's link can be sent from there too. Others reading a public recipe have « Share the link ».
- **Several recipes at once**: on the home page's latest recipes and in every list (a category, every recipe, search results), **Select** turns the cards into checkboxes: a tap or a click ticks a card instead of opening it, with **Select all** (the whole list: its pages not loaded yet come first), **None** and the count in a bar at the bottom. Only the recipes you may change can be ticked; the others are dimmed. The bar's actions: **Make public** and **Make private**, **Share with…** (the Share picker; added to whom each one is already shared with) for the recipes you own, and **Add a category** (the tag picker) for those you may edit. Making recipes public asks first (« Make these 12 recipes public? »), with a reminder when some were imported from websites: they remain those sites' content. Then a short message says how many changed, or why some could not, and the selection ends; Escape or **Cancel** ends it too (`src/ui/select.ts`, one call `POST /api/recipes/bulk`).
- **From one recipe to the next**: a recipe opened from a list (a category, every recipe, search results, the latest ones, Explore, in the chosen filter) leads to the next and previous ones, loading the list's next page when needed (`src/ui/browse.ts`). It goes round: after the last comes the first (once the whole list is loaded). On a phone or tablet, swipe: the page follows the finger with the coming recipe beside it, drawn as it will look (prepared beforehand, photo included), and it takes the page's place without a blank in between, since the neighbours are fetched while the recipe is read; a short swipe brings the page back. With a mouse, ‹ 3 / 24 › at the end of the row of actions, and the arrow keys. No line of its own. « ‹ Desserts » (the list's name) at the start of the tags line returns to the list, in the installed app too, where there is no Back button; the browser's Back does the same, since moving replaces the address. Not in cooking mode.
- **Recipes**: the home page, like a recipe box: a search box, the latest recipes, and a grid of categories made from the tags, each with the photo of one of its recipes and a count. A category opens its list, a page at a time. A row of filters on the home page and the lists: **All** (yours and those shared with you), **Mine**, each of your groups followed by its sub-groups, and **Public** (anyone's); it narrows the categories too. A shared recipe names the group, sub-group or people it is shared with (« Shared with Les Giroux »).
- **Make my version**: a private copy of a recipe you can read, to adapt it; it keeps a link to the original, and the original lists the variants its readers may see.
- **In French and in English, and other languages on request**: every recipe can be read in French and in English, translated automatically; anyone who reads a recipe may ask for it in another language (below).
- **Adjustable servings**: the quantity at the start of each ingredient line follows (`2 ½ tasses`, `1,5 kg`, `2-3 cloves`), in the line's own style.
- **Cooking mode**: big text, the screen kept on, ingredients and steps ticked off as you go.
- **Import from a website**: paste a recipe page's address; Popote reads the recipe the site publishes for search engines (schema.org `Recipe`), fills in the form, and you read it over before saving. The photo comes too. Its tags are the site's category and cuisine only (`recipeCategory`, `recipeCuisine`, at most 6), not its free-form `keywords`, which sites fill with search phrases (« best cranberry brie dip recipe »); a « … Cuisine » that names an ingredient or a tool (« Kosher Salt Cuisine ») is left out.
- **Import many recipes from the web** (« Import several recipes from the web », on the Recipes page, `#bulk`): paste recipe addresses, one per line, or the address of an article that lists recipes (a roundup such as « 72 party appetizers »), whose recipe links Popote finds (`server/links.ts`: links whose address looks like one recipe's page, or whose text says « recipe », named by the heading above them; galleries, categories, sharing and shop links left out; the article's schema.org `ItemList` too). Only the links in the page as served are found: an article that loads the rest of its list as you scroll shows only its first ones, and the others can be pasted. You tick those to import (at most 100 at a time), then they are imported one at a time with the single import's reader, each line saying what became of it: imported, already there (a recipe of yours with the same source address, without `#…` or tracking parameters, so running the same list again adds only the missing ones), or failed and why, without stopping the others. They are private, or shared with the groups you tick; never public, since they are other sites' recipes. Their French and English versions are queued like any recipe's: with the daily translation budget, a large batch is translated over several days, and the page says so.
- **Import from Recipe Keeper**: in Recipe Keeper, export your recipes (a `.zip`), then choose it in Popote (« Import from Recipe Keeper », on the Recipes page). The zip is read in the browser; you choose whom the recipes are shared with, then they are created one by one, with their tags, times, yields, notes, sources and main photo. Importing a newer export later adds only the new recipes.
- **A photo** per recipe, shrunk in the browser before it is sent.
- **Tags chosen, not typed**: in the editor, a recipe's tags are chips picked from the existing ones (those of your recipes and of those shared with you), so typos, plurals and synonyms do not each start a new category. Typing suggests tags by their name in the page's language or as written, accents and case aside, the most used first; a new tag takes an explicit « Create « … » », the last suggestion. An imported tag that does not exist yet shows as a chip marked new, to keep or replace. Touch and keyboard alike: arrows and Enter to choose, Escape to close, Backspace removes the last chip (`src/ui/tagpicker.ts`, matching in `shared/tags.ts`).
- Search, tags, printing, sharing a public recipe's link.

The language comes from the `lang` cookie (shared by every app of descaps.ca), then from the account's choice, then from the browser's languages, else English; the menu at the top changes it. That menu is descaps-common's (`descaps-common/ui`): each language with a small flag, and the regions some are offered in under a › (French of Canada or France, English of Canada, the United States or the United Kingdom, Spanish of Spain or Mexico, Portuguese of Brazil or Portugal). A region keeps the language's texts and changes its dates, numbers and money; the cookie keeps it, the account keeps the language only.

Popote is free software ([AGPL-3.0](LICENSE)): you may run it yourself or propose improvements. If you put a modified version online, the license asks you to publish its code.

## Accounts and groups: shared with every app of descaps.ca

Popote uses descaps.ca's shared accounts ([descaps-common](https://github.com/jocgir/descaps-common), its « Accounts » section), like [Potluck](https://github.com/jocgir/potluck) and [Pigeon](https://github.com/jocgir/pigeon): one account and one session for every app, and the descaps groups as the families recipes are shared with. Popote serves sign-up and sign-in itself, in its own look (`#signin`): the form is descaps-common's, the same in every app (`mountSignIn`, `descaps-common/ui/signin`; its texts are descaps-common's), and the server mounts descaps-common's handler under `/api/auth` (`signInApi`, in `server/auth.ts`), which only emails its codes in Popote's frame. Each visit starts at the address step (the last address prefilled); a change of language keeps the step; a new password has at least 12 characters, with a strength hint.

- **Anyone signs up** with an email address, even without ever using Potluck: a 6-digit code is emailed to it, and entering it creates the account (the address confirmed). At that step, the person may choose a password, or keep signing in by emailed code.
- **Once an account has a password**, it signs in with it, and no sign-in code is sent to it any more. « Forgot your password? » sends a reset code to choose a new one; it never signs in (the person then signs in with the new password), and the account's sessions end.
- **My account** (`#account`) is descaps-common's page, the same in every app of descaps.ca, drawn in Popote's frame and classes (`mountAccountPage`, `descaps-common/ui/account`; its texts are descaps-common's): the account's addresses (add one and confirm it by its code, make one primary, remove one), its password (set or change it, at least 12 characters, with a strength hint), its language, its images (up to 6; one default, and « the image used here » for Popote) and « Sign out of all my devices ». The server mounts descaps-common's handler under `/api/account` (`accountApi`, in `server/auth.ts`) and only emails its codes in Popote's frame. An old account made by a personal link, with no address yet, is sent there first: the page asks for one.
- **The account menu** (top bar, signed in): the account's image for Popote (`image` in `GET /api/session`, from descaps-common's `appImageIds`, served by `/api/account/images/<id>` without a session and cached for good), My account, **Sign out**. Signing out is descaps-common's `signOut` handler (`POST /api/auth/signout`): it deletes the browser's session rows and removes `pl_session` both for descaps.ca and for this host, so the person is signed out of every app, and another account can sign in.
- **The logo** (top bar, for everyone, signed in or not) opens the other apps of descaps.ca that share sign-in: descaps-common's app switcher (`appSwitcher`, `descaps-common/ui/apps`), Popote's home first, then the others, with their icon and description, in the page's language; the links open in the same tab.
- **Groups and sub-groups**: signing up makes nobody a member of a group. An account belongs to a group only when one of its **confirmed** addresses is the email of an active member of that group (descaps-common's `accountMembers`, `accountGroupIds`). A group is created in Potluck or Pigeon; its managers also manage it here (below); its active members read what is shared with it. Someone who leaves a group (inactive member) no longer sees its recipes. Recipes are shared with whole groups, their sub-groups (Potluck's families; a member may be in several) or their people.
- **Manage the group** (`#manage=<group id>`) is descaps-common's screen, the same in every app of descaps.ca, drawn in Popote's frame and classes (`mountGroupManager`, `descaps-common/ui/group`; its texts are descaps-common's): the group's name, its members (add, rename, email, manager, active, in memory, remove), couples, responsible parents and sub-groups. The account menu has a « Manage the group » link for each group the account manages (`admin` in `GET /api/session`'s `groups`, from descaps-common's `myGroups`); a member who is not a manager gets none. Any active member who opens it reads the members and sub-groups without addresses; only managers change anything (`403 group.adminOnly`), and someone who is not an active member is refused (`403 group.notMember`). The server mounts descaps-common's handler under `/api/groups/<id>/manage` (`manageApi`, in `server/auth.ts`, with the members' images for Popote), with nothing of Popote's own.

What it needs:

- `wrangler.toml` binds the shared database (Potluck's, `PL`): the accounts, sessions, addresses, codes, members, groups and sub-groups. Popote never changes its schema: descaps-common's migrations do, applied from Potluck.
- The **`ACCOUNTS_SECRET` secret**, the same in every app of descaps.ca (`npx wrangler pages secret put ACCOUNTS_SECRET`): it keys the emailed codes and decrypts the descaps-wide mail key. Without it (or without `PL`), the page offers no sign-in; sessions opened elsewhere still work.
- **`COOKIE_DOMAIN = "descaps.ca"`** in `wrangler.toml`: the session cookie is set for the whole domain, so a sign-in in any app is valid in all of them.
- The emails (codes) go out with the **descaps-wide Resend key**, saved once in the shared database with descaps-common's `scripts/account-mail.mjs`; Popote frames them in its own look and name (Popote in French, Pie elsewhere).
- On another address (`*.pages.dev`), the page goes to `POPOTE_URL`, on the shared domain, where the session is shared.

## Install it on a phone or tablet

Pie installs like an app, with its own icon, full screen, without an app store:

- **iPhone, iPad**: open pie.descaps.ca in Safari, tap Share (the square with an arrow), then **Add to Home Screen**. Since iOS 16.4, Chrome, Edge and Firefox offer it in their Share menu too.
- **Android**: open it in Chrome, open the ⋮ menu, then **Install app** (or **Add to Home screen**). Chrome may also offer it in a banner.
- **Computer**: Chrome and Edge show an install button in the address bar.

The installed app is named in the page's language: **Popote** in French, **Pie** otherwise. The server decides it (`functions/index.ts`, `functions/manifest.webmanifest.ts`, `server/pwa-lang.ts`): browsers read the name from the page as served, before the app's code can change it.

Sign in once inside the installed app. On iPhone and iPad an installed app keeps its own cookies, apart from Safari: being signed in in Safari does not carry over, and each installed app of descaps.ca (Potluck, Pigeon, Popote) asks once. On Android it shares Chrome's. The code arrives by email: iOS offers it above the keyboard, or switch to Mail and back, the app stays on the code step. The installed app is named after the page's language: Popote in French, Pie otherwise. popote.descaps.ca and pie.descaps.ca are two addresses, so two separate installed apps: install from one only.

When a new version is online, the app says « A new version is ready » with a Reload button: nothing changes under your feet. Offline, it still opens (the last version kept) and says so; the data (recipes, photos) need the internet.

How it works: `scripts/pwa.mjs` holds the name, the colours and the logo; `public/icons/` the icons drawn from that logo (`node node_modules/descaps-common/scripts/pwa-icons.mjs scripts/pwa.mjs public/icons`, with Chrome; committed, so the build does not need it). `npm run build` writes into `dist/` one manifest per language (`manifest.<lang>.webmanifest`, the page picks its own), the offline page and the service worker (`sw.js`), versioned by the content of what it keeps. That worker is descaps-common's (`descaps-common/pwa/build`, `descaps-common/ui/pwa`): it keeps only the app shell (the page, `app.js`, `style.css`, the chunks, the icons, the fonts), never anything under `/api`, never a request other than GET, never a response that could carry the session. `npm run dev` serves `public/`, without a worker: to try it, `npm run build && npx wrangler pages dev dist`.

## Layout

| File | Role |
|---|---|
| `public/index.html`, `public/style.css` | The page (the frame only; the views are drawn by `app.js`) and its styles |
| `src/ui/*.ts` | The UI code (TypeScript), one module per view: the recipes' home page, its lists and filters, the welcome page and Explore (`home`, with `cards`), a recipe (`recipe`, with cooking mode), the editor (`edit`, with import and photo, and `share`, the sharing pickers and how the recipe page names whom it is shared with), going from one recipe to the next of its list (`browse`), selecting several recipes of a list to change them at once (`select`), importing many recipes from the web (`bulk`), importing a Recipe Keeper export (`keeper`, with `unzip`, which reads the zip with the browser's `DecompressionStream`), signing in or up (`signin`), the account page (`account`) and « Manage the group » (`group`), correcting a translation and « My reading languages » (`translate`); and the tools (`session`, with the account menu, `api`, `dom`, `lang`, `layout`, `nav`, `photo`). `main.ts` reads the address (`#r=…`, `#edit=…`, `#new`, `#c=…`, `#q=…`, `#all`, `&f=…`, `#explore`, `#import`, `#bulk`, `#signin`, `#account`, `#manage=…`) and shows the matching view. `npm run build:ui` bundles them with esbuild into `public/app.js` (with French inside) and one chunk per other language in `public/chunks/`, loaded only when the page shows that language; both are generated and not in git |
| `functions/api/[[path]].ts` | The API router (Cloudflare Pages Functions) |
| `server/*.ts` | The API code: the session, the account's groups and language (`account`), the mounts of descaps-common's sign-in, « My account » and « Manage the group » handlers, and how their codes are emailed (`auth`), the recipes (`recipes`), who may read and edit them (`sharing`), one action on several of them (`bulk`), the home page and the lists (`lists`), photos (`photos`), importing (`importer`, which fetches the page, `extract`, which reads it with no network, and `links`, which finds an article's recipe links and the address a recipe is known by, with no network), recipes in several languages (`translate`, the queue, the budget and the model, and `translations`, its routes), the categories' names by language (`tags`), a Recipe Keeper export (`recipekeeper`, with no file or network access: the page and the import script both use it). Table types are in `server/types.ts` |
| `shared/*.ts` | Shared by the server and the page: the API's types (`api.ts`, so tsc checks both agree), what a recipe may hold and how its lines read (`recipe.ts`), scaling quantities (`quantity.ts`), and the units, in every language, with reading and writing measured lines (`units.ts`), and what of a recipe is translated and which version a reader sees (`translation.ts`), and which existing tags the editor suggests for what is typed (`tags.ts`) |
| `descaps-common` (dependency) | The i18n runtime of every app of descaps.ca (language choice, ICU messages, dates and numbers through `Intl`), the shared accounts (sessions, sign-up and sign-in, addresses, membership by confirmed address, account emails, images), the sign-in form and the « My account » page with their handlers, the account's language, and the shared database's schema (`node_modules/descaps-common/schema.sql`, used by the tests and to create a local database). It is the npm package of the [descaps-common](https://github.com/jocgir/descaps-common) repository, pinned to a version tag in `package.json` |
| `locales/server/<lang>.json`, `locales/ui/<lang>.json` | The catalogs, one JSON file per language, flat dotted keys, in ICU MessageFormat. `server/` holds the API errors (`server/i18n.ts` gives `t()`), `ui/` the page's texts (`src/ui/lang.ts` gives `tx()` and `h()`). French is the source: its keys are the key types, and it fills any gap. The API answers errors as `{ error, code }`: `error` in the person's language, `code` the stable key |
| `migrations/*.sql` | The D1 database tables, one migration per change, in order, tracked in the `popote_migrations` table |
| `scripts/import-recipekeeper.mjs` | Imports a Recipe Keeper export into one account's recipes from the command line, locally or online (below) |
| `scripts/translations.ts` | Translates the existing recipes once (the backfill) and compares Workers AI models, after a report (below) |
| `workers/translate-cron/` | An optional scheduled Worker that drains the translation queue without visits |
| `scripts/structure-ingredients.ts` | Converts the recipes written before measured lines, after a report (below) |
| `scripts/dev-account.mjs` | Makes a ready-made account (with a confirmed address), group and sub-group in the local databases |
| `wrangler.example.toml` | Template of the Cloudflare configuration. Your `wrangler.toml` (with your database ids) is not in git |

### How a recipe is stored

A recipe's ingredients and steps are lists of lines. A line ending with `:` is a section heading (`Frosting:`), so a recipe in parts needs no other structure, and an imported recipe's sections (`HowToSection`) become such lines.

An ingredient with a quantity is a measured line, `{ q, q2?, u?, t, p? }`: its quantity (or range), a unit from a fixed list (`UNITS` in `shared/units.ts`: ml, l, tsp, tbsp, cup, g, kg, lb, oz, pinch, clove, slice, can, bottle, package, packet, bunch, leaf), the ingredient, and, without a unit, its plural (`egg` / `eggs`). It is written back in the recipe's language (`recipes.lang`, `migrations/0003_lang.sql`), the unit agreeing with the scaled quantity by `Intl.PluralRules` (1 cup, 2 cups; French 1 ½ tasse; Russian 2 стакана, 5 стаканов), in that language's order (`小麦粉 2カップ`), with French « de » / « d’ » elided. Cups and tablespoons too small to measure become the next spoon down. The editor has one row per line, the unit chosen from the list; a pasted list, an import and any text line sent to the API are read into measured lines (`parseIngredient`: the usual spellings in every language, « / 50 g » and « (500 ml) » equivalents dropped, a can's size kept). A line it cannot read, or without a quantity (`Salt and pepper`), stays text and is scaled as before. A new recipe's language is the one chosen in the editor; an import's is the one its text is clearly in (French or English), else the account's. In the ingredients, a blank line separates two groups (the cake's, then the frosting's; Recipe Keeper's blank lines are kept), and `or` alone on a line chooses between the group before it and the group after it (back to the previous blank line or heading, up to the next): both sides are framed together, with the `or` between them and no box to tick. After a blank line or before a heading, the choice is between whole sections. A side that nothing closes (the start or end of the list) is a single line. Importing a Recipe Keeper export again updates the recipes not edited since in Pie, and leaves the others alone.

Who reads a recipe: its owner, anyone when it is public, and the active members reached by its read shares; who edits it: its owner and those reached by its edit shares (editing implies reading). A share names a whole group, a sub-group (`family` in the API, as in Potluck) or a member; the owner may only name their own groups, and the sub-groups and active members of those groups (`recipe.badGroup` otherwise; a sub-group or a member gone from Potluck is dropped). A reader sees the names of the shares in their own groups only, and the ids go to the owner only (`GET /api/share-options` lists the owner's groups with their sub-groups and people, for the pickers). When an editor saves, what they send for the author, public, readers and editors is ignored; the owner's readers and editors change only when sent. `POST /api/recipes/bulk { ids, action, readers?, tags? }` (`server/bulk.ts`, at most 100 ids; the page sends a larger selection in several calls) applies one action to several recipes, each checked as if alone: `public`, `private` and `share` (which adds `readers` to the read shares, removing none) for their owner, `tag` (which adds `tags`, canonical as in the editor, dating the recipe like an edit) for whoever may edit them. What may be done is done in one batch; the answer lists the ids done and, for the others, the code and message of the refusal (`recipe.notFound`, `recipe.ownerOnly`, `recipe.cannotEdit`, `bulk.tooManyTags`). The lists' cards say whether the reader may change each one (`canEdit`) and whether it was imported from the web (`web`). A recipe the reader may not see answers 404, as if it did not exist; someone who reads it but may not edit it gets 403 (`recipe.cannotEdit`), and only its owner deletes it (`recipe.ownerOnly`). Deleting a recipe keeps the versions others made of it, without their link. A photo is served at an address that changes with it, so browsers keep it; a private or shared recipe's photo is served only to its readers.

The home page (`GET /api/home?filter=…`) and the lists (`GET /api/recipes?filter=…&tag=…&q=…&sort=title|recent&cursor=…`) are filtered, counted and paged by the server (`server/lists.ts`): a filter is `all`, `mine`, `public`, `g:<group>` (shared in one of one's groups) or `s:<sub-group>` (shared with one of its sub-groups), and always keeps to what the reader may read. The categories come from `recipe_tags` (`migrations/0005_tags.sql`), one indexed row per tag, kept in step with `recipes.tags` by triggers; each category's photo is that of its latest changed recipe with one. A list page holds 48 recipes (at most 100) and the next one starts after the last row shown (a keyset cursor), so no page reads every recipe.

## Recipes in several languages

Every recipe is read in French and in English: written in one, it is translated automatically into the other. Other languages (the app's twelve) are translated only when someone asks, so nothing is translated for nobody. A translation, once made, serves everyone who reads the recipe.

- **What the reader sees**: the recipe in the page's language when it is written or translated in it; else the first of their **reading languages** it is in (« My reading languages », on the account page: the languages read besides the page's); else the original, with « This recipe is written in … · Translate into … ». A French or English reader always gets their language: if it is not made yet, it is queued first and the page shows it as soon as it is there.
- **Marked**: « Translated automatically · See the original », or « Reviewed » for a translation corrected by someone. The other versions are a click away, and « Translate into … » lists the languages it is not in yet, for anyone signed in who reads it.
- **Only text is translated**: the title, summary, yield, notes, the steps and the ingredients' names and text lines. A measured line keeps its quantity and unit (`{ q, u, t, p }`, with `t` and `p` translated) and its unit is written in the translation's language from the catalogs (`shared/units.ts`), so servings scale the same way. Headings keep their colon, and « ou » between two choices becomes the language's word.
- **Correcting a translation** (`#tr=<recipe>&l=<lang>`): those who may edit the recipe (its owner and editors) correct it text by text, beside the original; it becomes « Reviewed ». A reader cannot (`403`).
- **When the recipe changes**: its machine translations are made again; a corrected one is kept and marked « to review », never overwritten by a model. A change of quantity only changes nothing: quantities and units are taken from the recipe when shown.
- **Search and lists** find a recipe by its translated title and ingredients, and show the title in the reader's language (sorted by it).
- **« Translate all my recipes into … »**, on the account page, queues one's own recipes after what people are reading.
- **Categories** (tags) are shown in the reader's language too: a recipe keeps its tags as written (« desserts », « pains »), and `tag_labels` (`migrations/0007_tag_labels.sql`, `server/tags.ts`) gives each one's name in other languages (« breads »). The page loads them once (`GET /api/tags`, a visitor getting only the public recipes' ones) and shows a tag's label, else the tag; filters and counts still go by the tag. The same answer lists the tags the editor offers, with their counts: those of one's own recipes and of those shared with one (the editor loads it afresh). The editor sends the chosen tags as they are kept and a new one as typed; a label sent back is saved as its tag, so a category is not split by language; any other text is a new tag. A tag missing its French or English name gets it from the model while the queue drains, within the day's budget. Search finds a recipe by its categories' labels.

How it works (`server/translate.ts`, `shared/translation.ts`, `migrations/0006_translations.sql`):

- `recipe_translations` holds one row per recipe and language: the translated text, `origin` (`machine` or `human`), `review`, `source_hash` (the hash of the text it was made from: another hash means the recipe changed since), the `model`, and the dates. `recipes.lang` was null for the oldest recipes: the server fills it the first time one is read (its text's language, else French), and the backfill script does it for all of them.
- `translation_requests` is the queue: recipe, language, who asked, `priority` (0 someone is reading it, 1 the automatic French or English version, 2 a batch), `status` (queued, working, done, failed after 3 tries) and dates. One open request per recipe and language; asking again only raises its priority.
- **Workers AI** translates (the `AI` binding, model `@cf/google/gemma-4-26b-a4b-it` by default, `TRANSLATE_MODEL` to change it), the recipe's texts sent as one JSON list and read back in order; an answer that does not fit (another count, an empty text) is refused and tried again.
- **The daily budget** (`translation_budget`): each call reserves its estimated neurons for the day (UTC) before it runs, then its actual use replaces the estimate. Past the cap (`TRANSLATE_DAILY_NEURONS`, 2,000 of the free 10,000 by default to keep the use modest, never more than 10,000) nothing more is translated until the next day, and the page says « resumes tomorrow ». A recipe costs about 12 neurons with Gemma 4, so about 170 translations a day fit under the default cap.
- **The queue drains as people use the app**: after a recipe is shown, the home page loaded, a recipe saved or a translation asked for, one translation is made in the request's `waitUntil`, the most urgent first. Pages has no cron, so a batch or what waits for tomorrow's budget waits for visits: `workers/translate-cron/` is an optional small Worker that drains a few requests once an hour with the same code and budget (deploy: its `wrangler.example.toml`). With a family's traffic, a batch of a few hundred recipes takes a few days through visits alone, or a day or two with the Worker.
- A local run (`DEV=1`) translates with a fake model (« [en] Tarte au sucre »), unless `TRANSLATE_LIVE=1` asks for Workers AI (the account's neurons); either way, the `[ai]` binding needs `wrangler login`.

### Choosing the model

A first look at two Workers AI models, on a sample of 10 of the family's recipes (French to English), December 2026. The model is a setting (`TRANSLATE_MODEL`): small models are to be tried further later, and this choice may change.

| | Gemma 4 26B (`@cf/google/gemma-4-26b-a4b-it`) | Llama 3.3 70B (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) |
|---|---|---|
| Answers that fit | 10/10 | 10/10 |
| Neurons per recipe | about 12 | about 62 |
| Recipes per day under the default cap (2,000 neurons) | about 170 | about 30 |
| Past the free quota | about $0.00013 per recipe | about $0.0007 per recipe |
| Time | about 7 s | about 3.5 s |
| Quality | natural, keeps Québec terms (35% cream, packed brown sugar) | more literal (« Cream Sugar », « flours », « in dice ») |

Gemma 4 thinks before answering unless told not to: it is called with `enable_thinking: false` and JSON output, else a translation takes minutes and about 220 neurons. Its prompt states the number of texts; without it, 1 answer in 10 was shifted (refused, not stored).

## Translating the existing recipes

A one-time backfill gives each existing recipe its French or English version, translated outside Workers AI (a light Claude model run locally) so as not to spend the daily quota. `scripts/translations.ts`:

```bash
node scripts/translations.ts export --remote --out export/translate          # one job per recipe and missing language
node scripts/translations.ts report --in export/translate --label haiku      # after the translations are made
node scripts/translations.ts apply  --remote --in export/translate --label haiku          # writes the SQL only
node scripts/translations.ts apply  --remote --in export/translate --label haiku --yes    # writes to the database
```

Each job (`<id>.<lang>.job.json`) holds the recipe's texts and their hash; a translation is `<id>.<lang>.<label>.out.json` (`{"t": [...]}`, one text per job text). The report puts each text beside its translation and lists the ingredient names that still start with a unit the app did not recognise (« t. de farine »: fix the recipe, no translation can get it right). `apply` never replaces a translation already there; a recipe changed since its job is seen by its hash and translated again by the app. `compare --models a,b` runs the jobs on Workers AI models instead, for the table above. Everything goes to `export/` (git-ignored): it is the family's recipes, never commit it.

## Try it locally

No Cloudflare account needed.

```bash
npm install
cp wrangler.example.toml wrangler.toml
printf 'ACCOUNTS_SECRET=local-secret\nDEV=1\n' > .dev.vars
npm run db:local
npm run dev:account
npm run dev
```

Then open http://localhost:8790 and sign up with any address: with `DEV=1` and no mail key saved, no email is sent and the code shows on the page. `npm run dev:account` makes a ready-made local account instead (`cook@example.test`, with a group, « Famille Test », that it manages: its account menu offers « Manage the group ») and says which cookie to set in the browser's console to use it (or sign in with its address). `npm run dev` bundles the UI once at startup; to rebundle it on every change in `src/ui/`, also run `npm run build:ui -- --watch` in another terminal.

## Tests

```bash
npm test
npm run typecheck
```

- `test/quantity.test.ts` checks scaling: whole numbers, decimals with a point or a comma, fractions, ranges, lines without a quantity.
- `test/tags.test.ts` checks which tags the editor suggests: accents and case aside, by label or as written, those starting with the text first, then the most used; « Create » only when no tag is exactly what is typed; an imported tag matched to an existing one.
- `test/extract.test.ts` checks importing: recipes in `@graph`, sections of steps, durations, images, broken pages, tags from the category and cuisine only.
- `test/links.test.ts` checks a bulk import's discovery on a made-up roundup page (`test/fixtures/roundup.html`, no network): its recipe links, each once, in order, named by their headings, without the menus, galleries, categories and sharing links; an `ItemList`; which addresses look like a recipe's; the address a recipe is known by.
- `test/i18n.test.ts` checks the languages: `checkCatalogs` (descaps-common) finds nothing missing, extra or invalid, every message formats in every language, and the app is named Popote in French and Pie elsewhere.
- `test/recipekeeper.test.ts` and `test/unzip.test.ts` check importing a Recipe Keeper export: its recipes (sections, numbered steps, sources, merged tags, photos) and reading a zip.
- `test/api.test.mjs` starts the app on throwaway local databases (Popote's migrations and the shared database's real schema) as a local run (`DEV=1`, codes returned instead of emailed; `OFFLINE=1`, new passwords not checked against known breaches, so no network is needed), and uses it the way a browser does: who sees a private, group, sub-group, person or public recipe, the home page's categories and filters and the lists' pages, Potluck membership changes taking effect, what editors may and may not do, sharing only within one's groups, several recipes changed at once (each one checked, the refusals reported), variants, photos, deleting, the account's language; and the shared accounts: someone who never used Potluck signs up in Popote by code and writes a recipe, signing in with a password (no code offered once one is set), a reset that never signs in, « My account » through `/api/account` (401 without a session, the page's view, adding and confirming an address, the password rules, a route that is not its own), the account's images (added, in the session as Popote's top bar shows it, served without a session, Popote's own choice), « Sign out of all my devices », membership only through a confirmed address of an active member, « Manage the group » through `/api/groups/<id>/manage` (the groups one manages in the session; a manager changes the group, a member only reads it, a stranger is refused), and signing out (the session row deleted, the cookie removed for descaps.ca and for the host, then another account signs in) and recipes in several languages (an English reader getting the English version, marked, with the original a click away; search in the translations; « Translate into … » for readers only, made once and read by everyone; reading languages; correcting a translation, for those who may edit the recipe only, « Reviewed » then « to review » after a change; the daily budget saying « resumes tomorrow » then resuming; « Translate all my recipes »), and a bulk import from made-up pages on a local server (an article's links, a recipe found again by its address and not imported twice, private or shared with the groups chosen and never public, failures saying why).
- `test/translation.test.ts` checks what of a recipe is translated and how it is put back (quantities and units kept, headings, « or »), a model's answer that does not fit being refused, a translation taking the recipe's current quantities, when a translation is out of date (its hash: the text and language, not the quantities), and which version a reader sees (their language, their reading languages, the original, « See the original »).
- `test/translate.test.ts` runs the queue and the budget on Popote's migrations in SQLite (`node:sqlite`, behind a small stand-in for D1) with a fake model: a new recipe queuing its other language, an older recipe's language guessed, the queue's order (priority, then age; a stuck request taken again), the budget stopping at its cap (a request waits as it was, nothing spent), the actual use replacing the estimate, a machine translation made again after a change while a human one is marked to review and never replaced, a failing answer given up after 3 tries.
- `test/migrations.test.ts` runs Popote's migrations in order on an empty SQLite database (`node:sqlite`): the groups recipes were shared with become whole-group read shares.
- `test/pwa.test.mjs` checks the installable app: the icons' sizes, a manifest per language from the build, and the service worker run against a fake network: no `/api` response (with a session cookie, even with cacheable headers, GET or not, a navigation or not) is ever cached or answered by the worker.
- `test/pwa-lang.test.ts` checks the installed name by language: the manifest and page get « Popote » for a French cookie or browser, « Pie » otherwise; the manifest is private and revalidated, and the page revalidated but never private, since the service worker keeps it as the app's shell (a private page would stop the installed app from ever updating).
- `npm run typecheck` checks the API (`tsconfig.json`), the tests (`test/tsconfig.json`) and the UI (`src/ui/tsconfig.json`).

The tests also run on GitHub for every PR.

## Importing a Recipe Keeper export

In the app: « Import from Recipe Keeper », on the Recipes page (`#import`). Or from the command line, for one account found by its email in the shared database:

```bash
node scripts/import-recipekeeper.mjs RecipeKeeper.zip --email you@example.com --share groups --dry-run
node scripts/import-recipekeeper.mjs RecipeKeeper.zip --email you@example.com --share groups --remote
```

`--share` is `private` (the default), `groups` (every group of the account) or `public`; `--remote` writes online, else locally; `--dry-run` writes nothing and keeps the SQL in `export/` (git-ignored). A photo too big for one D1 statement is shrunk with macOS's `sips`.

Its lines are read like the app's import (measured lines, in the language its text is clearly in, else the account's).

Each imported recipe keeps its origin (`recipes.origin`, `recipekeeper:<its Recipe Keeper id>`, `migrations/0002_origin.sql`). Importing again finds the recipes already there: the app's button leaves them as they are and adds only the new ones; the script updates them, keeping how each one is shared. The courses and categories become tags, near-duplicates merged (`TAG_MERGES` in `server/recipekeeper.ts`: Dessert → desserts, Petit-déjeuner → déjeuners…). Recipe Keeper's ratings and extra photos are not kept (Popote keeps one photo per recipe). Never put a real export in the repository.

## Converting older recipes

Recipes saved before measured lines keep their text lines until they are saved again. `scripts/structure-ingredients.ts` converts them all at once: it writes a report first (each line next to what it becomes; it holds the recipes, so keep it out of the repository), and changes nothing without `--apply`. Recipes without a language get the one their text is clearly in, else `--lang` (French by default).

```bash
node scripts/structure-ingredients.ts --local --report /tmp/report.txt
node scripts/structure-ingredients.ts --remote --report /tmp/report.txt --apply
```

## Run it on your own Cloudflare account (free)

1. Log in: `npx wrangler login`.
2. `cp wrangler.example.toml wrangler.toml`, and put the shared (Potluck's) database id in the `PL` block. Keep `COOKIE_DOMAIN`, and set the `ACCOUNTS_SECRET` secret, the same as Potluck's and Pigeon's: `npx wrangler pages secret put ACCOUNTS_SECRET`.
3. `npx wrangler d1 create popote`, then copy the `database_id` it prints into the `DB` block.
4. `npm run db:remote` creates the tables (only the migrations not yet applied).
5. `npm run deploy` bundles the UI, builds `dist/` (where `index.html` loads `app.js` and `style.css` with a content hash) and puts it online.
6. Custom domains: in the dashboard, **Workers & Pages → popote → Custom domains**, add each name (`popote.descaps.ca`, `pie.descaps.ca`). Set `POPOTE_URL` to the one people should be sent to from `pages.dev`.

### Upgrading to descaps-common 1.5.0

With descaps-common 1.5.0, « My account » needs descaps-common's migration `0003-account-center.sql` on the shared database (Potluck's), run from Potluck. Then deploy Potluck, Pigeon and Popote one right after the other: a password set in an app on 1.5.0 is peppered, and an app still on 1.4.x would refuse it. Potluck's photo avatars can then be copied into the accounts' images (descaps-common's `scripts/avatars-to-accounts.sql`, run from Potluck).

### Deploy: « Manage the group » (descaps-common 1.7.0)

No migration: the screen uses the shared database's tables as they are. descaps-common v1.7.0 must be tagged first; then refresh `package-lock.json` (`npm install`) and deploy (`npm run deploy`). The apps (Potluck, Pigeon, Popote) can deploy in any order.

### Deploy: recipes in several languages

1. Apply migration 0006 (`npm run db:remote`): it only adds tables.
2. Bind Workers AI: the `[ai]` block of `wrangler.example.toml` in your `wrangler.toml`.
3. Deploy (`npm run deploy`). The French and English versions of recipes written from then on are made as people use the app.
4. The existing recipes: the backfill above, written only once its report is read over.
5. Optional: the scheduled Worker (`workers/translate-cron/`), so the queue drains without visits.

## Contributing

Fork, branch, then open a PR. Before sending it, `npm test` and `npm run typecheck` must pass. Never add real data (names, recipes from a family, emails) to the repository, not even in tests: `test/` only uses made-up data. A new text gets a key in every catalog of its side (`locales/server/` or `locales/ui/`), French first; `npm test` says what is missing.
