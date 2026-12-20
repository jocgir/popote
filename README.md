# Popote / Pie: the family recipe book

*[Version française : LISEZMOI.md](LISEZMOI.md)*

A recipe book for families, with no ads, in twelve languages. Its name follows the language: **Popote** in French, **Pie** in every other language. Both addresses (`popote.descaps.ca`, `pie.descaps.ca`) serve the same app.

- **Each recipe is yours**, in your book, and you decide who sees it: nobody else (private), the members of one or more of your groups (your family, a descaps.ca group), or everyone (public: anyone with its link, and listed in Explore).
- **Family**: the recipes the members of your groups share with you, in one list.
- **Make my version**: a private copy of a recipe you can see, to adapt it; it keeps a link to the original, and the original lists the variants its readers may see.
- **Adjustable servings**: the quantity at the start of each ingredient line follows (`2 ½ tasses`, `1,5 kg`, `2-3 cloves`), in the line's own style.
- **Cooking mode**: big text, the screen kept on, ingredients and steps ticked off as you go.
- **Import from a website**: paste a recipe page's address; Popote reads the recipe the site publishes for search engines (schema.org `Recipe`), fills in the form, and you read it over before saving. The photo comes too.
- **Import from Recipe Keeper**: in Recipe Keeper, export your recipes (a `.zip`), then choose it in Popote (« Import from Recipe Keeper », in My book). The zip is read in the browser; you choose whom the recipes are shared with, then they are created one by one, with their tags, times, yields, notes, sources and main photo. Importing a newer export later adds only the new recipes.
- **A photo** per recipe, shrunk in the browser before it is sent.
- Search, tags, printing, sharing a public recipe's link.

The language comes from the `lang` cookie (shared by every app of descaps.ca), then from the account's choice, then from the browser's languages, else English; the menu at the top changes it. That menu is descaps-common's (`descaps-common/ui`): each language with a small flag, and the regions some are offered in under a › (French of Canada or France, English of Canada, the United States or the United Kingdom, Spanish of Spain or Mexico, Portuguese of Brazil or Portugal). A region keeps the language's texts and changes its dates, numbers and money; the cookie keeps it, the account keeps the language only.

Popote is free software ([AGPL-3.0](LICENSE)): you may run it yourself or propose improvements. If you put a modified version online, the license asks you to publish its code.

## Accounts and families: shared with every app of descaps.ca

Popote uses descaps.ca's shared accounts ([descaps-common](https://github.com/jocgir/descaps-common), its « Accounts » section), like [Potluck](https://github.com/jocgir/potluck) and [Pigeon](https://github.com/jocgir/pigeon): one account and one session for every app, and the descaps groups as the families recipes are shared with. Popote serves sign-up and sign-in itself, in its own look (`#signin`, `server/auth.ts`):

- **Anyone signs up** with an email address, even without ever using Potluck: a 6-digit code is emailed to it, and entering it creates the account (the address confirmed). At that step, the person may choose a password, or keep signing in by emailed code.
- **Once an account has a password**, it signs in with it, and no sign-in code is sent to it any more. « Forgot your password? » sends a reset code to choose a new one; it never signs in (the person then signs in with the new password), and the account's sessions end.
- **My account** (`#account`): the account's addresses (add one and confirm it by its code, make one primary, remove one), choosing or changing the password. An old account made by a personal link, with no address yet, is sent there first to add one.
- **The account menu** (top bar, signed in): My account, **Sign out**, and the other apps of descaps.ca that share sign-in (descaps-common's `descapsApps`, `descaps-common/apps`: Potluck and Pigeon, with their icon and description, in the page's language; the links open in the same tab). Signing out is descaps-common's `signOut` handler (`POST /api/auth/signout`): it deletes the browser's session rows and removes `pl_session` both for descaps.ca and for this host, so the person is signed out of every app, and another account can sign in. Signed out, the same app list shows discreetly in the footer.
- **Families**: signing up makes nobody a member of a group. An account belongs to a group only when one of its **confirmed** addresses is the email of an active member of that group (descaps-common's `accountMembers`, `accountGroupIds`). A group is created and managed in Potluck or Pigeon; its active members read what is shared with it. Someone who leaves a group (inactive member) no longer sees its recipes.

What it needs:

- `wrangler.toml` binds the shared database (Potluck's, `PL`): the accounts, sessions, addresses, codes, members and groups. Popote never changes its schema: descaps-common's migrations do, applied from Potluck.
- The **`ACCOUNTS_SECRET` secret**, the same in every app of descaps.ca (`npx wrangler pages secret put ACCOUNTS_SECRET`): it keys the emailed codes and decrypts the descaps-wide mail key. Without it (or without `PL`), the page offers no sign-in; sessions opened elsewhere still work.
- **`COOKIE_DOMAIN = "descaps.ca"`** in `wrangler.toml`: the session cookie is set for the whole domain, so a sign-in in any app is valid in all of them.
- The emails (codes) go out with the **descaps-wide Resend key**, saved once in the shared database with descaps-common's `scripts/account-mail.ts`; Popote frames them in its own look and name (Popote in French, Pie elsewhere).
- On another address (`*.pages.dev`), the page goes to `POPOTE_URL`, on the shared domain, where the session is shared.

## Layout

| File | Role |
|---|---|
| `public/index.html`, `public/style.css` | The page (the frame only; the views are drawn by `app.js`) and its styles |
| `src/ui/*.ts` | The UI code (TypeScript), one module per view: the lists (`home`, with `cards`), a recipe (`recipe`, with cooking mode), the editor (`edit`, with import and photo), importing a Recipe Keeper export (`keeper`, with `unzip`, which reads the zip with the browser's `DecompressionStream`), signing in or up (`signin`) and the account page (`account`); and the tools (`session`, with the account menu, `apps`, the other apps of descaps.ca, `api`, `dom`, `lang`, `layout`, `nav`, `photo`). `main.ts` reads the address (`#r=…`, `#edit=…`, `#new`, `#family`, `#explore`, `#import`, `#signin`, `#account`) and shows the matching view. `npm run build:ui` bundles them with esbuild into `public/app.js` (with French inside) and one chunk per other language in `public/chunks/`, loaded only when the page shows that language; both are generated and not in git |
| `functions/api/[[path]].ts` | The API router (Cloudflare Pages Functions) |
| `server/*.ts` | The API code: the session, the account's groups and language (`account`), signing up and in, addresses and password (`auth`), the recipes and who may read them (`recipes`), photos (`photos`), importing (`importer`, which fetches the page, and `extract`, which reads it with no network), a Recipe Keeper export (`recipekeeper`, with no file or network access: the page and the import script both use it). Table types are in `server/types.ts` |
| `shared/*.ts` | Shared by the server and the page: the API's types (`api.ts`, so tsc checks both agree), what a recipe may hold and how its lines read (`recipe.ts`), scaling quantities (`quantity.ts`), and the units, in every language, with reading and writing measured lines (`units.ts`) |
| `descaps-common` (dependency) | The i18n runtime of every app of descaps.ca (language choice, ICU messages, dates and numbers through `Intl`), the shared accounts (sessions, sign-up and sign-in, addresses, membership by confirmed address, account emails), the account's language, and the shared database's schema (`node_modules/descaps-common/schema.sql`, used by the tests and to create a local database). It is the npm package of the [descaps-common](https://github.com/jocgir/descaps-common) repository, pinned to a version tag in `package.json` |
| `locales/server/<lang>.json`, `locales/ui/<lang>.json` | The catalogs, one JSON file per language, flat dotted keys, in ICU MessageFormat. `server/` holds the API errors (`server/i18n.ts` gives `t()`), `ui/` the page's texts (`src/ui/lang.ts` gives `tx()` and `h()`). French is the source: its keys are the key types, and it fills any gap. The API answers errors as `{ error, code }`: `error` in the person's language, `code` the stable key |
| `migrations/*.sql` | The D1 database tables, one migration per change, in order, tracked in the `popote_migrations` table |
| `scripts/import-recipekeeper.mjs` | Imports a Recipe Keeper export into one account's book from the command line, locally or online (below) |
| `scripts/structure-ingredients.ts` | Converts the recipes written before measured lines, after a report (below) |
| `scripts/dev-account.mjs` | Makes a ready-made account (with a confirmed address) and family in the local databases |
| `wrangler.example.toml` | Template of the Cloudflare configuration. Your `wrangler.toml` (with your database ids) is not in git |

### How a recipe is stored

A recipe's ingredients and steps are lists of lines. A line ending with `:` is a section heading (`Frosting:`), so a recipe in parts needs no other structure, and an imported recipe's sections (`HowToSection`) become such lines.

An ingredient with a quantity is a measured line, `{ q, q2?, u?, t, p? }`: its quantity (or range), a unit from a fixed list (`UNITS` in `shared/units.ts`: ml, l, tsp, tbsp, cup, g, kg, lb, oz, pinch, clove, slice, can, bottle, package, packet, bunch, leaf), the ingredient, and, without a unit, its plural (`egg` / `eggs`). It is written back in the recipe's language (`recipes.lang`, `migrations/0003_lang.sql`), the unit agreeing with the scaled quantity by `Intl.PluralRules` (1 cup, 2 cups; French 1 ½ tasse; Russian 2 стакана, 5 стаканов), in that language's order (`小麦粉 2カップ`), with French « de » / « d’ » elided. Cups and tablespoons too small to measure become the next spoon down. The editor has one row per line, the unit chosen from the list; a pasted list, an import and any text line sent to the API are read into measured lines (`parseIngredient`: the usual spellings in every language, « / 50 g » and « (500 ml) » equivalents dropped, a can's size kept). A line it cannot read, or without a quantity (`Salt and pepper`), stays text and is scaled as before. A new recipe's language is the one chosen in the editor; an import's is the one its text is clearly in (French or English), else the account's. In the ingredients, a blank line separates two groups (the cake's, then the frosting's; Recipe Keeper's blank lines are kept), and `or` alone on a line chooses between the group before it and the group after it (back to the previous blank line or heading, up to the next): both sides are framed together, with the `or` between them and no box to tick. After a blank line or before a heading, the choice is between whole sections. A side that nothing closes (the start or end of the list) is a single line. Importing a Recipe Keeper export again updates the recipes not edited since in Pie, and leaves the others alone.

A recipe the reader may not see answers 404, as if it did not exist; only its owner changes or deletes it (403 for the others who can read it). Deleting a recipe keeps the versions others made of it, without their link. A photo is served at an address that changes with it, so browsers keep it; a private or family recipe's photo is served only to its readers.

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

Then open http://localhost:8790 and sign up with any address: with `DEV=1` and no mail key saved, no email is sent and the code shows on the page. `npm run dev:account` makes a ready-made local account instead (`cook@example.test`, with a group, « Famille Test ») and says which cookie to set in the browser's console to use it (or sign in with its address). `npm run dev` bundles the UI once at startup; to rebundle it on every change in `src/ui/`, also run `npm run build:ui -- --watch` in another terminal.

## Tests

```bash
npm test
npm run typecheck
```

- `test/quantity.test.ts` checks scaling: whole numbers, decimals with a point or a comma, fractions, ranges, lines without a quantity.
- `test/extract.test.ts` checks importing: recipes in `@graph`, sections of steps, durations, images, broken pages.
- `test/i18n.test.ts` checks the languages: `checkCatalogs` (descaps-common) finds nothing missing, extra or invalid, every message formats in every language, and the app is named Popote in French and Pie elsewhere.
- `test/recipekeeper.test.ts` and `test/unzip.test.ts` check importing a Recipe Keeper export: its recipes (sections, numbered steps, sources, merged tags, photos) and reading a zip.
- `test/api.test.mjs` starts the app on throwaway local databases (Popote's migrations and the shared database's real schema) as a local run (`DEV=1`, codes returned instead of emailed), and uses it the way a browser does: who sees a private, family or public recipe, sharing only with one's groups, variants, photos, deleting, the account's language; and the shared accounts: someone who never used Potluck signs up in Popote by code and writes a recipe, signing in with a password (no code offered once one is set), a reset that never signs in, adding and confirming an address, membership only through a confirmed address of an active member, and signing out (the session row deleted, the cookie removed for descaps.ca and for the host, then another account signs in).
- `npm run typecheck` checks the API (`tsconfig.json`), the tests (`test/tsconfig.json`) and the UI (`src/ui/tsconfig.json`).

The tests also run on GitHub for every PR.

## Importing a Recipe Keeper export

In the app: « Import from Recipe Keeper », in My book (`#import`). Or from the command line, for one account found by its email in the shared database:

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

## Contributing

Fork, branch, then open a PR. Before sending it, `npm test` and `npm run typecheck` must pass. Never add real data (names, recipes from a family, emails) to the repository, not even in tests: `test/` only uses made-up data. A new text gets a key in every catalog of its side (`locales/server/` or `locales/ui/`), French first; `npm test` says what is missing.
