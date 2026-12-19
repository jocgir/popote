# Popote / Pie: the family recipe book

*[Version française : LISEZMOI.md](LISEZMOI.md)*

A recipe book for families, with no ads, in twelve languages. Its name follows the language: **Popote** in French, **Pie** in every other language. Both addresses (`popote.descaps.ca`, `pie.descaps.ca`) serve the same app.

- **Each recipe is yours**, in your book, and you decide who sees it: nobody else (private), the members of one or more of your groups (your family, read in Potluck), or everyone (public: anyone with its link, and listed in Explore).
- **Family**: the recipes the members of your groups share with you, in one list.
- **Make my version**: a private copy of a recipe you can see, to adapt it; it keeps a link to the original, and the original lists the variants its readers may see.
- **Adjustable servings**: the quantity at the start of each ingredient line follows (`2 ½ tasses`, `1,5 kg`, `2-3 cloves`), in the line's own style.
- **Cooking mode**: big text, the screen kept on, ingredients and steps ticked off as you go.
- **Import from a website**: paste a recipe page's address; Popote reads the recipe the site publishes for search engines (schema.org `Recipe`), fills in the form, and you read it over before saving. The photo comes too.
- **A photo** per recipe, shrunk in the browser before it is sent.
- Search, tags, printing, sharing a public recipe's link.

The language comes from the `lang` cookie (shared by every app of descaps.ca), then from the account's choice, then from the browser's languages, else English; the menu at the top changes it.

Popote is free software ([AGPL-3.0](LICENSE)): you may run it yourself or propose improvements. If you put a modified version online, the license asks you to publish its code.

## Accounts and families: Potluck's

Popote has no accounts of its own. It uses the Potluck account of the browser (its session cookie, set for the whole domain) and Potluck's groups as the families recipes are shared with, through [descaps-common](https://github.com/jocgir/descaps-common), like [Pigeon](https://github.com/jocgir/pigeon). A group is created and managed in Potluck or Pigeon; its active members read what is shared with it. Someone who leaves a group (inactive member) no longer sees its recipes.

- `wrangler.toml` binds Potluck's database (`PL`): Popote reads its sessions, accounts, members and groups there, and writes only the account's chosen language.
- `POTLUCK_URL` says where to log in; Potluck must set `COOKIE_DOMAIN` so its cookie reaches Popote, and both must be on that domain. Potluck accepts coming back to any address of its domain, so no change is needed there.
- On another address (`*.pages.dev`), the page goes to `POPOTE_URL`, where logging in works.

## Layout

| File | Role |
|---|---|
| `public/index.html`, `public/style.css` | The page (the frame only; the views are drawn by `app.js`) and its styles |
| `src/ui/*.ts` | The UI code (TypeScript), one module per view: the lists (`home`, with `cards`), a recipe (`recipe`, with cooking mode), the editor (`edit`, with import and photo); and the tools (`session`, `api`, `dom`, `lang`, `layout`, `nav`). `main.ts` reads the address (`#r=…`, `#edit=…`, `#new`, `#family`, `#explore`) and shows the matching view. `npm run build:ui` bundles them with esbuild into `public/app.js` (with French inside) and one chunk per other language in `public/chunks/`, loaded only when the page shows that language; both are generated and not in git |
| `functions/api/[[path]].ts` | The API router (Cloudflare Pages Functions) |
| `server/*.ts` | The API code: Potluck's session, groups and the account's language (`account`), the recipes and who may read them (`recipes`), photos (`photos`), importing (`importer`, which fetches the page, and `extract`, which reads it with no network). Table types are in `server/types.ts` |
| `shared/*.ts` | Shared by the server and the page: the API's types (`api.ts`, so tsc checks both agree), what a recipe may hold and how its lines read (`recipe.ts`), and scaling quantities (`quantity.ts`) |
| `descaps-common` (dependency) | The i18n runtime of every app of descaps.ca (language choice, ICU messages, dates and numbers through `Intl`), the account's language, and Potluck's database schema (`node_modules/descaps-common/schema.sql`, used by the tests and to create a local database). It is the npm package of the [descaps-common](https://github.com/jocgir/descaps-common) repository, pinned to a version tag in `package.json` |
| `locales/server/<lang>.json`, `locales/ui/<lang>.json` | The catalogs, one JSON file per language, flat dotted keys, in ICU MessageFormat. `server/` holds the API errors (`server/i18n.ts` gives `t()`), `ui/` the page's texts (`src/ui/lang.ts` gives `tx()` and `h()`). French is the source: its keys are the key types, and it fills any gap. The API answers errors as `{ error, code }`: `error` in the person's language, `code` the stable key |
| `migrations/*.sql` | The D1 database tables, one migration per change, in order, tracked in the `popote_migrations` table |
| `scripts/dev-account.mjs` | Makes a made-up account and family in the local databases, to try Popote without Potluck |
| `wrangler.example.toml` | Template of the Cloudflare configuration. Your `wrangler.toml` (with your database ids) is not in git |

### How a recipe is stored

A recipe's ingredients and steps are lists of lines. A line ending with `:` is a section heading (`Frosting:`), so a recipe in parts needs no other structure, and an imported recipe's sections (`HowToSection`) become such lines. Only the quantity at the start of an ingredient line is scaled; a line without one (`Salt and pepper`) stays as written.

A recipe the reader may not see answers 404, as if it did not exist; only its owner changes or deletes it (403 for the others who can read it). Deleting a recipe keeps the versions others made of it, without their link. A photo is served at an address that changes with it, so browsers keep it; a private or family recipe's photo is served only to its readers.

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
- `test/api.test.mjs` starts the app on throwaway local databases (Popote's migrations and Potluck's real schema) and uses it the way a browser does: who sees a private, family or public recipe, sharing only with one's groups, variants, photos, deleting, the account's language.
- `npm run typecheck` checks the API (`tsconfig.json`), the tests (`test/tsconfig.json`) and the UI (`src/ui/tsconfig.json`).

The tests also run on GitHub for every PR.

## Run it on your own Cloudflare account (free)

1. Log in: `npx wrangler login`.
2. `cp wrangler.example.toml wrangler.toml`, and put Potluck's database id in the `PL` block.
3. `npx wrangler d1 create popote`, then copy the `database_id` it prints into the `DB` block.
4. `npm run db:remote` creates the tables (only the migrations not yet applied).
5. `npm run deploy` bundles the UI, builds `dist/` (where `index.html` loads `app.js` and `style.css` with a content hash) and puts it online.
6. Custom domains: in the dashboard, **Workers & Pages → popote → Custom domains**, add each name (`popote.descaps.ca`, `pie.descaps.ca`). Set `POPOTE_URL` to the one people should be sent to from `pages.dev`.

## Contributing

Fork, branch, then open a PR. Before sending it, `npm test` and `npm run typecheck` must pass. Never add real data (names, recipes from a family, emails) to the repository, not even in tests: `test/` only uses made-up data. A new text gets a key in every catalog of its side (`locales/server/` or `locales/ui/`), French first; `npm test` says what is missing.
