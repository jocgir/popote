# Popote / Pie: recipes to share with family and friends

*[Version française : LISEZMOI.md](LISEZMOI.md)*

Recipes to keep and to share with your groups, family or friends, with no ads, in twelve languages. Its name follows the language: **Popote** in French, **Pie** in every other language. Both addresses (`popote.descaps.ca`, `pie.descaps.ca`) serve the same app.

- **Each recipe is yours**, and you decide who reads it: nobody else (private); any mix of whole groups, sub-groups of a group and people of a group (read in Potluck: a group of family or friends, its sub-groups are what Potluck calls families); or everyone (public: anyone with its link, and listed in Explore). Sharing gives reading only.
- **Editors**: separately, you choose who may also edit a recipe, with the same choices (a group, sub-groups, people). They change its content and photo; only you delete it, change whom it is shared with or who edits it, or make it public. The recipe page says who reads it and who may edit it.
- **Recipes**: the home page, like a recipe box: a search box, the latest recipes, and a grid of categories made from the tags, each with the photo of one of its recipes and a count. A category opens its list, a page at a time. A row of filters on the home page and the lists: **All** (yours and those shared with you), **Mine**, each of your groups followed by its sub-groups, and **Public** (anyone's); it narrows the categories too. A shared recipe names the group, sub-group or people it is shared with (« Shared with Les Giroux »).
- **Make my version**: a private copy of a recipe you can read, to adapt it; it keeps a link to the original, and the original lists the variants its readers may see.
- **Adjustable servings**: the quantity at the start of each ingredient line follows (`2 ½ tasses`, `1,5 kg`, `2-3 cloves`), in the line's own style.
- **Cooking mode**: big text, the screen kept on, ingredients and steps ticked off as you go.
- **Import from a website**: paste a recipe page's address; Popote reads the recipe the site publishes for search engines (schema.org `Recipe`), fills in the form, and you read it over before saving. The photo comes too.
- **Import from Recipe Keeper**: in Recipe Keeper, export your recipes (a `.zip`), then choose it in Popote (« Import from Recipe Keeper », on the Recipes page). The zip is read in the browser; you choose whom the recipes are shared with, then they are created one by one, with their tags, times, yields, notes, sources and main photo. Importing a newer export later adds only the new recipes.
- **A photo** per recipe, shrunk in the browser before it is sent.
- Search, tags, printing, sharing a public recipe's link.

The language comes from the `lang` cookie (shared by every app of descaps.ca), then from the account's choice, then from the browser's languages, else English; the menu at the top changes it.

Popote is free software ([AGPL-3.0](LICENSE)): you may run it yourself or propose improvements. If you put a modified version online, the license asks you to publish its code.

## Accounts and groups: Potluck's

Popote has no accounts of its own. It uses the Potluck account of the browser (its session cookie, set for the whole domain) and Potluck's groups, their sub-groups (Potluck's families; a member may be in several) and their members as whom recipes are shared with, through [descaps-common](https://github.com/jocgir/descaps-common), like [Pigeon](https://github.com/jocgir/pigeon). Groups and families are created and managed in Potluck or Pigeon. Popote keeps only the ids a recipe is shared with (`recipe_shares`, `migrations/0004_shares.sql`) and reads who is in them in Potluck at each request, so a change there takes effect without touching the recipes: someone who leaves a group or a family (or becomes an inactive member) no longer reads what was shared with it, and a newcomer to a shared family does.

- `wrangler.toml` binds Potluck's database (`PL`): Popote reads its sessions, accounts, members, groups and families there, and writes only the account's chosen language.
- `POTLUCK_URL` says where to log in; Potluck must set `COOKIE_DOMAIN` so its cookie reaches Popote, and both must be on that domain. Potluck accepts coming back to any address of its domain, so no change is needed there.
- On another address (`*.pages.dev`), the page goes to `POPOTE_URL`, where logging in works.

## Layout

| File | Role |
|---|---|
| `public/index.html`, `public/style.css` | The page (the frame only; the views are drawn by `app.js`) and its styles |
| `src/ui/*.ts` | The UI code (TypeScript), one module per view: the recipes' home page, its lists and filters, the welcome page and Explore (`home`, with `cards`), a recipe (`recipe`, with cooking mode), the editor (`edit`, with import and photo, and `share`, the sharing pickers and how the recipe page names whom it is shared with), importing a Recipe Keeper export (`keeper`, with `unzip`, which reads the zip with the browser's `DecompressionStream`); and the tools (`session`, `api`, `dom`, `lang`, `layout`, `nav`, `photo`). `main.ts` reads the address (`#r=…`, `#edit=…`, `#new`, `#c=…`, `#q=…`, `#all`, `&f=…`, `#explore`, `#import`) and shows the matching view. `npm run build:ui` bundles them with esbuild into `public/app.js` (with French inside) and one chunk per other language in `public/chunks/`, loaded only when the page shows that language; both are generated and not in git |
| `functions/api/[[path]].ts` | The API router (Cloudflare Pages Functions) |
| `server/*.ts` | The API code: Potluck's session, groups and the account's language (`account`), the recipes (`recipes`), who may read and edit them (`sharing`), the home page and the lists (`lists`), photos (`photos`), importing (`importer`, which fetches the page, and `extract`, which reads it with no network), a Recipe Keeper export (`recipekeeper`, with no file or network access: the page and the import script both use it). Table types are in `server/types.ts` |
| `shared/*.ts` | Shared by the server and the page: the API's types (`api.ts`, so tsc checks both agree), what a recipe may hold and how its lines read (`recipe.ts`), scaling quantities (`quantity.ts`), and the units, in every language, with reading and writing measured lines (`units.ts`) |
| `descaps-common` (dependency) | The i18n runtime of every app of descaps.ca (language choice, ICU messages, dates and numbers through `Intl`), the account's language, and Potluck's database schema (`node_modules/descaps-common/schema.sql`, used by the tests and to create a local database). It is the npm package of the [descaps-common](https://github.com/jocgir/descaps-common) repository, pinned to a version tag in `package.json` |
| `locales/server/<lang>.json`, `locales/ui/<lang>.json` | The catalogs, one JSON file per language, flat dotted keys, in ICU MessageFormat. `server/` holds the API errors (`server/i18n.ts` gives `t()`), `ui/` the page's texts (`src/ui/lang.ts` gives `tx()` and `h()`). French is the source: its keys are the key types, and it fills any gap. The API answers errors as `{ error, code }`: `error` in the person's language, `code` the stable key |
| `migrations/*.sql` | The D1 database tables, one migration per change, in order, tracked in the `popote_migrations` table |
| `scripts/import-recipekeeper.mjs` | Imports a Recipe Keeper export into one account's recipes from the command line, locally or online (below) |
| `scripts/structure-ingredients.ts` | Converts the recipes written before measured lines, after a report (below) |
| `scripts/dev-account.mjs` | Makes a made-up account and group in the local databases, to try Popote without Potluck |
| `wrangler.example.toml` | Template of the Cloudflare configuration. Your `wrangler.toml` (with your database ids) is not in git |

### How a recipe is stored

A recipe's ingredients and steps are lists of lines. A line ending with `:` is a section heading (`Frosting:`), so a recipe in parts needs no other structure, and an imported recipe's sections (`HowToSection`) become such lines.

An ingredient with a quantity is a measured line, `{ q, q2?, u?, t, p? }`: its quantity (or range), a unit from a fixed list (`UNITS` in `shared/units.ts`: ml, l, tsp, tbsp, cup, g, kg, lb, oz, pinch, clove, slice, can, bottle, package, packet, bunch, leaf), the ingredient, and, without a unit, its plural (`egg` / `eggs`). It is written back in the recipe's language (`recipes.lang`, `migrations/0003_lang.sql`), the unit agreeing with the scaled quantity by `Intl.PluralRules` (1 cup, 2 cups; French 1 ½ tasse; Russian 2 стакана, 5 стаканов), in that language's order (`小麦粉 2カップ`), with French « de » / « d’ » elided. Cups and tablespoons too small to measure become the next spoon down. The editor has one row per line, the unit chosen from the list; a pasted list, an import and any text line sent to the API are read into measured lines (`parseIngredient`: the usual spellings in every language, « / 50 g » and « (500 ml) » equivalents dropped, a can's size kept). A line it cannot read, or without a quantity (`Salt and pepper`), stays text and is scaled as before. A new recipe's language is the one chosen in the editor; an import's is the one its text is clearly in (French or English), else the account's. In the ingredients, a blank line separates two groups (the cake's, then the frosting's; Recipe Keeper's blank lines are kept), and `or` alone on a line chooses between the group before it and the group after it (back to the previous blank line or heading, up to the next): both sides are framed together, with the `or` between them and no box to tick. After a blank line or before a heading, the choice is between whole sections. A side that nothing closes (the start or end of the list) is a single line. Importing a Recipe Keeper export again updates the recipes not edited since in Pie, and leaves the others alone.

Who reads a recipe: its owner, anyone when it is public, and the active members reached by its read shares; who edits it: its owner and those reached by its edit shares (editing implies reading). A share names a whole group, a sub-group (`family` in the API, as in Potluck) or a member; the owner may only name their own groups, and the sub-groups and active members of those groups (`recipe.badGroup` otherwise; a sub-group or a member gone from Potluck is dropped). A reader sees the names of the shares in their own groups only, and the ids go to the owner only (`GET /api/share-options` lists the owner's groups with their sub-groups and people, for the pickers). When an editor saves, what they send for the author, public, readers and editors is ignored; the owner's readers and editors change only when sent. A recipe the reader may not see answers 404, as if it did not exist; someone who reads it but may not edit it gets 403 (`recipe.cannotEdit`), and only its owner deletes it (`recipe.ownerOnly`). Deleting a recipe keeps the versions others made of it, without their link. A photo is served at an address that changes with it, so browsers keep it; a private or shared recipe's photo is served only to its readers.

The home page (`GET /api/home?filter=…`) and the lists (`GET /api/recipes?filter=…&tag=…&q=…&sort=title|recent&cursor=…`) are filtered, counted and paged by the server (`server/lists.ts`): a filter is `all`, `mine`, `public`, `g:<group>` (shared in one of one's groups) or `s:<sub-group>` (shared with one of its sub-groups), and always keeps to what the reader may read. The categories come from `recipe_tags` (`migrations/0005_tags.sql`), one indexed row per tag, kept in step with `recipes.tags` by triggers; each category's photo is that of its latest changed recipe with one. A list page holds 48 recipes (at most 100) and the next one starts after the last row shown (a keyset cursor), so no page reads every recipe.

## Try it locally

No Cloudflare account needed.

```bash
npm install
cp wrangler.example.toml wrangler.toml
npm run db:local
npm run dev:account
npm run dev
```

Then open http://localhost:8790. `npm run dev:account` makes a local account (with a group, « Famille Test ») and says which cookie to set in the browser's console to use it. `npm run dev` bundles the UI once at startup; to rebundle it on every change in `src/ui/`, also run `npm run build:ui -- --watch` in another terminal.

## Tests

```bash
npm test
npm run typecheck
```

- `test/quantity.test.ts` checks scaling: whole numbers, decimals with a point or a comma, fractions, ranges, lines without a quantity.
- `test/extract.test.ts` checks importing: recipes in `@graph`, sections of steps, durations, images, broken pages.
- `test/i18n.test.ts` checks the languages: `checkCatalogs` (descaps-common) finds nothing missing, extra or invalid, every message formats in every language, and the app is named Popote in French and Pie elsewhere.
- `test/recipekeeper.test.ts` and `test/unzip.test.ts` check importing a Recipe Keeper export: its recipes (sections, numbered steps, sources, merged tags, photos) and reading a zip.
- `test/api.test.mjs` starts the app on throwaway local databases (Popote's migrations and Potluck's real schema) and uses it the way a browser does: who sees a private, group, sub-group, person or public recipe, the home page's categories and filters and the lists' pages, Potluck membership changes taking effect, what editors may and may not do, sharing only within one's groups, variants, photos, deleting, the account's language.
- `test/migrations.test.ts` runs Popote's migrations in order on an empty SQLite database (`node:sqlite`): the groups recipes were shared with become whole-group read shares.
- `npm run typecheck` checks the API (`tsconfig.json`), the tests (`test/tsconfig.json`) and the UI (`src/ui/tsconfig.json`).

The tests also run on GitHub for every PR.

## Importing a Recipe Keeper export

In the app: « Import from Recipe Keeper », on the Recipes page (`#import`). Or from the command line, for one account found by its email in Potluck's database:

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
2. `cp wrangler.example.toml wrangler.toml`, and put Potluck's database id in the `PL` block.
3. `npx wrangler d1 create popote`, then copy the `database_id` it prints into the `DB` block.
4. `npm run db:remote` creates the tables (only the migrations not yet applied).
5. `npm run deploy` bundles the UI, builds `dist/` (where `index.html` loads `app.js` and `style.css` with a content hash) and puts it online.
6. Custom domains: in the dashboard, **Workers & Pages → popote → Custom domains**, add each name (`popote.descaps.ca`, `pie.descaps.ca`). Set `POPOTE_URL` to the one people should be sent to from `pages.dev`.

## Contributing

Fork, branch, then open a PR. Before sending it, `npm test` and `npm run typecheck` must pass. Never add real data (names, recipes from a family, emails) to the repository, not even in tests: `test/` only uses made-up data. A new text gets a key in every catalog of its side (`locales/server/` or `locales/ui/`), French first; `npm test` says what is missing.
