# Popote / Pie : le carnet de recettes de la famille

*[English version: README.md](README.md)*

Un carnet de recettes pour les familles, sans publicité, en douze langues. Son nom suit la langue : **Popote** en français, **Pie** dans toutes les autres langues. Les deux adresses (`popote.descaps.ca`, `pie.descaps.ca`) servent la même application.

- **Chaque recette est à vous**, dans votre carnet, et vous décidez qui la lit : personne d'autre (privée) ; n'importe quel mélange de groupes entiers, de familles d'un groupe et de personnes d'un groupe (lus dans Potluck) ; ou tout le monde (publique : toute personne qui a son lien, et elle paraît dans Explorer). Partager ne donne que la lecture.
- **Qui peut la modifier** : à part, vous choisissez qui peut aussi modifier une recette, avec les mêmes choix (un groupe, des familles, des personnes). Ces personnes changent son contenu et sa photo ; vous seul la supprimez, changez avec qui elle est partagée ou qui la modifie, ou la rendez publique. La page de la recette dit qui la lit et qui peut la modifier.
- **Famille** : les recettes partagées avec vous (avec vos groupes, vos familles ou vous), dans une seule liste.
- **Faire ma version** : une copie privée d'une recette que vous pouvez lire, pour l'adapter ; elle garde un lien vers l'originale, et l'originale montre les variantes que ses lecteurs peuvent voir.
- **Portions ajustables** : la quantité au début de chaque ligne d'ingrédient suit (`2 ½ tasses`, `1,5 kg`, `2-3 gousses`), dans le style de la ligne.
- **Mode cuisine** : gros caractères, écran qui reste allumé, ingrédients et étapes cochés au fur et à mesure.
- **Import depuis un site web** : collez l'adresse d'une page de recette ; Popote lit la recette que le site publie pour les moteurs de recherche (schema.org `Recipe`), remplit le formulaire, et vous relisez avant d'enregistrer. La photo suit.
- **Import depuis Recipe Keeper** : dans Recipe Keeper, exportez vos recettes (un `.zip`), puis choisissez-le dans Popote (« Importer de Recipe Keeper », dans Mon carnet). Le zip est lu dans le navigateur ; vous choisissez avec qui les recettes sont partagées, puis elles sont créées une à une, avec leurs étiquettes, temps, rendements, notes, sources et leur photo principale. Importer plus tard un export plus récent n'ajoute que les nouvelles recettes.
- **Une photo** par recette, réduite dans le navigateur avant l'envoi.
- Recherche, étiquettes, impression, partage du lien d'une recette publique.

La langue vient du témoin `lang` (partagé par toutes les applications de descaps.ca), puis du choix fait sur le compte, puis des langues du navigateur, sinon l'anglais ; le menu en haut la change.

Popote est un logiciel libre (licence [AGPL-3.0](LICENSE)) : vous pouvez l'installer chez vous ou proposer des améliorations. Si vous mettez en ligne une version modifiée, la licence vous demande d'en publier le code.

## Comptes et familles : ceux de Potluck

Popote n'a pas de comptes à lui. Il utilise le compte Potluck du navigateur (son témoin de session, posé pour tout le domaine) et les groupes de Potluck, leurs familles (les sous-groupes d'un groupe ; un membre peut être dans plusieurs) et leurs membres comme ceux avec qui partager, par [descaps-common](https://github.com/jocgir/descaps-common), comme [Pigeon](https://github.com/jocgir/pigeon). Groupes et familles se créent et se gèrent dans Potluck ou dans Pigeon. Popote ne garde que les identifiants avec qui une recette est partagée (`recipe_shares`, `migrations/0004_shares.sql`) et lit qui en fait partie dans Potluck à chaque requête : un changement là-bas compte sans toucher aux recettes. Une personne qui quitte un groupe ou une famille (ou devient membre inactif) ne lit plus ce qui était partagé avec eux, et une personne qui arrive dans une famille partagée le lit.

- `wrangler.toml` relie la base de Potluck (`PL`) : Popote y lit les sessions, comptes, membres, groupes et familles, et n'y écrit que la langue choisie sur le compte.
- `POTLUCK_URL` dit où se connecter ; Potluck doit définir `COOKIE_DOMAIN` pour que son témoin atteigne Popote, et les deux doivent être sur ce domaine. Potluck accepte de revenir à toute adresse de son domaine : rien à changer de son côté.
- Sur une autre adresse (`*.pages.dev`), la page va à `POPOTE_URL`, où la connexion fonctionne.

## Structure

| Fichier | Rôle |
|---|---|
| `public/index.html`, `public/style.css` | La page (le cadre seulement ; les vues sont dessinées par `app.js`) et ses styles |
| `src/ui/*.ts` | Le code de l'interface (TypeScript), un module par vue : les listes (`home`, avec `cards`), une recette (`recipe`, avec le mode cuisine), l'éditeur (`edit`, avec l'import et la photo, et `share`, les choix de partage et la façon dont la page d'une recette nomme ceux avec qui elle est partagée), l'import d'un export Recipe Keeper (`keeper`, avec `unzip`, qui lit le zip avec le `DecompressionStream` du navigateur) ; et les outils (`session`, `api`, `dom`, `lang`, `layout`, `nav`, `photo`). `main.ts` lit l'adresse (`#r=…`, `#edit=…`, `#new`, `#family`, `#explore`, `#import`) et affiche la bonne vue. `npm run build:ui` les assemble avec esbuild dans `public/app.js` (avec le français dedans) et un morceau par autre langue dans `public/chunks/`, chargé seulement quand la page montre cette langue ; tous sont générés et ne sont pas dans git |
| `functions/api/[[path]].ts` | Le routeur de l'API (Cloudflare Pages Functions) |
| `server/*.ts` | Le code de l'API : session de Potluck, groupes et langue du compte (`account`), les recettes (`recipes`), qui peut les lire et les modifier (`sharing`), les photos (`photos`), l'import (`importer`, qui va chercher la page, et `extract`, qui la lit sans réseau), un export Recipe Keeper (`recipekeeper`, sans accès aux fichiers ni au réseau : la page et le script d'import s'en servent tous deux). Les types des tables sont dans `server/types.ts` |
| `shared/*.ts` | Partagé par le serveur et la page : les types de l'API (`api.ts`, pour que tsc vérifie que les deux s'accordent), ce qu'une recette peut contenir et comment se lisent ses lignes (`recipe.ts`), l'ajustement des quantités (`quantity.ts`), et les unités, dans chaque langue, avec la lecture et l'écriture des lignes mesurées (`units.ts`) |
| `descaps-common` (dépendance) | Le moteur de langues de toutes les applications de descaps.ca (choix de la langue, messages ICU, dates et nombres par `Intl`), la langue du compte, et le schéma de la base de Potluck (`node_modules/descaps-common/schema.sql`, utilisé par les tests et pour créer une base locale). C'est le paquet npm du dépôt [descaps-common](https://github.com/jocgir/descaps-common), fixé à une étiquette de version dans `package.json` |
| `locales/server/<langue>.json`, `locales/ui/<langue>.json` | Les catalogues, un fichier JSON par langue, clés plates à points, en ICU MessageFormat. `server/` contient les erreurs de l'API (`server/i18n.ts` donne `t()`), `ui/` les textes de la page (`src/ui/lang.ts` donne `tx()` et `h()`). Le français est la source : ses clés donnent les types des clés, et il comble tout manque. L'API répond aux erreurs par `{ error, code }` : `error` dans la langue de la personne, `code` la clé stable |
| `migrations/*.sql` | Les tables de la base D1, une migration par changement, dans l'ordre, suivies dans la table `popote_migrations` |
| `scripts/import-recipekeeper.mjs` | Importe un export Recipe Keeper dans le carnet d'un compte, en ligne de commande, en local ou en ligne (plus bas) |
| `scripts/structure-ingredients.ts` | Convertit les recettes écrites avant les lignes mesurées, après un rapport (plus bas) |
| `scripts/dev-account.mjs` | Crée un compte et une famille fictifs dans les bases locales, pour essayer Popote sans Potluck |
| `wrangler.example.toml` | Modèle de la configuration Cloudflare. Votre `wrangler.toml` (avec les identifiants de vos bases) n'est pas dans git |

### Comment une recette est gardée

Les ingrédients et les étapes d'une recette sont des listes de lignes. Une ligne qui finit par `:` est un titre de section (`Glaçage :`) : une recette en plusieurs parties n'a besoin de rien d'autre, et les sections d'une recette importée (`HowToSection`) deviennent de telles lignes.

Un ingrédient avec une quantité est une ligne mesurée, `{ q, q2?, u?, t, p? }` : sa quantité (ou un intervalle), une unité prise dans une liste fixe (`UNITS` dans `shared/units.ts` : ml, l, c. à thé, c. à soupe, tasse, g, kg, lb, oz, pincée, gousse, tranche, boîte, bouteille, paquet, sachet, botte, feuille), l'ingrédient, et, sans unité, son pluriel (`œuf` / `œufs`). Elle est réécrite dans la langue de la recette (`recipes.lang`, `migrations/0003_lang.sql`), l'unité accordée avec la quantité ajustée par `Intl.PluralRules` (1 tasse, 2 tasses ; 1 ½ tasse en français ; 2 стакана, 5 стаканов en russe), dans l'ordre de cette langue (`小麦粉 2カップ`), avec le « de » / « d’ » élidé en français. Des tasses et des cuillères à soupe trop petites pour se mesurer deviennent la cuillère d'en dessous. L'éditeur a une rangée par ligne, l'unité choisie dans la liste ; une liste collée, un import et toute ligne de texte envoyée à l'API sont lus en lignes mesurées (`parseIngredient` : les graphies courantes de chaque langue, les équivalents « / 50 g » et « (500 ml) » retirés, la taille d'une boîte gardée). Une ligne qu'il ne sait pas lire, ou sans quantité (`Sel et poivre`), reste du texte et s'ajuste comme avant. La langue d'une nouvelle recette est celle choisie dans l'éditeur ; celle d'un import, la langue que son texte montre clairement (français ou anglais), sinon celle du compte. Dans les ingrédients, une ligne vide sépare deux groupes (ceux du gâteau, puis ceux du glaçage; les lignes vides de Recipe Keeper sont gardées), et `ou` seul sur sa ligne choisit entre le groupe qui le précède et celui qui le suit (jusqu'à la ligne vide ou au titre d'avant, et d'après) : les deux côtés sont encadrés ensemble, avec le `ou` entre eux et sans case à cocher. Après une ligne vide ou avant un titre, le choix porte sur des sections entières. Un côté que rien ne ferme (le début ou la fin de la liste) se limite à une ligne. Importer de nouveau un export de Recipe Keeper met à jour les recettes qui n'ont pas été modifiées depuis dans Popote, et laisse les autres.

Qui lit une recette : la personne qui l'a écrite, tout le monde si elle est publique, et les membres actifs que rejoignent ses partages en lecture ; qui la modifie : la personne qui l'a écrite et ceux que rejoignent ses partages en modification (modifier permet aussi de lire). Un partage nomme un groupe entier, une famille ou un membre ; on ne peut nommer que ses propres groupes, et les familles et membres actifs de ces groupes (`recipe.badGroup` sinon ; une famille ou un membre disparu de Potluck est retiré). Une personne qui lit la recette ne voit que les noms des partages de ses propres groupes, et les identifiants ne vont qu'à la personne qui l'a écrite (`GET /api/share-options` liste ses groupes avec leurs familles et leurs personnes, pour les choix de partage). Quand une personne qui peut la modifier l'enregistre, ce qu'elle envoie pour la signature, la publication, les lecteurs et ceux qui peuvent la modifier est ignoré ; ceux-ci ne changent pour la personne qui l'a écrite que s'ils sont envoyés. Une recette que la personne ne peut pas voir répond 404, comme si elle n'existait pas ; une personne qui la lit sans pouvoir la modifier reçoit 403 (`recipe.cannotEdit`), et seule la personne qui l'a écrite la supprime (`recipe.ownerOnly`). Supprimer une recette garde les versions que d'autres en ont faites, sans leur lien. Une photo est servie à une adresse qui change avec elle, donc les navigateurs la gardent ; la photo d'une recette privée ou familiale n'est servie qu'à ses lecteurs.

## Essayer en local

Aucun compte Cloudflare n'est nécessaire.

```bash
npm install
cp wrangler.example.toml wrangler.toml
npm run db:local
npm run dev:account
npm run dev
```

Ouvrez ensuite http://localhost:8790. `npm run dev:account` crée un compte local (avec un groupe, « Famille Test ») et indique le témoin à poser dans la console du navigateur pour l'utiliser. `npm run dev` assemble l'interface une fois au démarrage ; pour la réassembler à chaque changement dans `src/ui/`, lancez aussi `npm run build:ui -- --watch` dans un autre terminal.

## Tests

```bash
npm test
npm run typecheck
```

- `test/quantity.test.ts` vérifie l'ajustement : nombres entiers, décimales avec point ou virgule, fractions, intervalles, lignes sans quantité.
- `test/extract.test.ts` vérifie l'import : recettes dans un `@graph`, sections d'étapes, durées, images, pages brisées.
- `test/i18n.test.ts` vérifie les langues : `checkCatalogs` (descaps-common) ne trouve rien de manquant, de trop ou d'invalide, chaque message se formate dans chaque langue, et l'application s'appelle Popote en français et Pie ailleurs.
- `test/recipekeeper.test.ts` et `test/unzip.test.ts` vérifient l'import d'un export Recipe Keeper : ses recettes (sections, étapes numérotées, sources, étiquettes fusionnées, photos) et la lecture d'un zip.
- `test/api.test.mjs` démarre l'application sur des bases locales jetables (les migrations de Popote et le vrai schéma de Potluck) et s'en sert comme un navigateur : qui voit une recette privée, partagée avec un groupe, une famille ou une personne, ou publique, les changements de membres dans Potluck qui comptent, ce que peuvent et ne peuvent pas faire ceux qui modifient, le partage avec ses seuls groupes, les variantes, les photos, la suppression, la langue du compte.
- `test/migrations.test.ts` applique les migrations de Popote dans l'ordre sur une base SQLite vide (`node:sqlite`) : les groupes avec qui les recettes étaient partagées deviennent des partages en lecture avec le groupe entier.
- `npm run typecheck` vérifie l'API (`tsconfig.json`), les tests (`test/tsconfig.json`) et l'interface (`src/ui/tsconfig.json`).

Les tests roulent aussi sur GitHub pour chaque PR.

## Importer un export Recipe Keeper

Dans l'application : « Importer de Recipe Keeper », dans Mon carnet (`#import`). Ou en ligne de commande, pour un compte trouvé par son courriel dans la base de Potluck :

```bash
node scripts/import-recipekeeper.mjs RecipeKeeper.zip --email vous@exemple.com --share groups --dry-run
node scripts/import-recipekeeper.mjs RecipeKeeper.zip --email vous@exemple.com --share groups --remote
```

`--share` vaut `private` (par défaut), `groups` (tous les groupes du compte) ou `public` ; `--remote` écrit en ligne, sinon en local ; `--dry-run` n'écrit rien et garde le SQL dans `export/` (ignoré par git). Une photo trop lourde pour une seule instruction D1 est réduite avec `sips` (macOS).

Ses lignes sont lues comme par l'import de l'app (lignes mesurées, dans la langue que son texte montre clairement, sinon celle du compte).

Chaque recette importée garde son origine (`recipes.origin`, `recipekeeper:<son identifiant Recipe Keeper>`, `migrations/0002_origin.sql`). Un nouvel import retrouve les recettes déjà là : le bouton de l'application les laisse telles quelles et n'ajoute que les nouvelles ; le script les met à jour, sans changer avec qui chacune est partagée. Les plats et catégories deviennent des étiquettes, les quasi-doublons fusionnés (`TAG_MERGES` dans `server/recipekeeper.ts` : Dessert → desserts, Petit-déjeuner → déjeuners…). Les cotes de Recipe Keeper et les photos supplémentaires ne sont pas gardées (Popote garde une photo par recette). Ne mettez jamais un vrai export dans le dépôt.

## Convertir les recettes plus anciennes

Les recettes enregistrées avant les lignes mesurées gardent leurs lignes de texte jusqu'à leur prochain enregistrement. `scripts/structure-ingredients.ts` les convertit toutes d'un coup : il écrit d'abord un rapport (chaque ligne à côté de ce qu'elle devient ; il contient les recettes, gardez-le hors du dépôt), et ne change rien sans `--apply`. Les recettes sans langue reçoivent celle que leur texte montre clairement, sinon `--lang` (le français par défaut).

```bash
node scripts/structure-ingredients.ts --local --report /tmp/rapport.txt
node scripts/structure-ingredients.ts --remote --report /tmp/rapport.txt --apply
```

## L'installer sur votre propre compte Cloudflare (gratuit)

1. Connectez-vous : `npx wrangler login`.
2. `cp wrangler.example.toml wrangler.toml`, et mettez l'identifiant de la base de Potluck dans le bloc `PL`.
3. `npx wrangler d1 create popote`, puis copiez le `database_id` affiché dans le bloc `DB`.
4. `npm run db:remote` crée les tables (seulement les migrations pas encore faites).
5. `npm run deploy` assemble l'interface, construit `dist/` (où `index.html` charge `app.js` et `style.css` avec une empreinte du contenu) et met le tout en ligne.
6. Domaines personnalisés : dans le tableau de bord, **Workers & Pages → popote → Custom domains**, ajoutez chaque nom (`popote.descaps.ca`, `pie.descaps.ca`). Mettez dans `POPOTE_URL` celui vers lequel envoyer les gens depuis `pages.dev`.

## Contribuer

Faites une copie (fork), une branche, puis ouvrez une PR. Avant de l'envoyer, `npm test` et `npm run typecheck` doivent passer. N'ajoutez jamais de vraies données (noms, recettes d'une famille, courriels) au dépôt, même pas dans les tests : `test/` n'utilise que des données inventées. Un nouveau texte reçoit une clé dans chaque catalogue de son côté (`locales/server/` ou `locales/ui/`), le français d'abord ; `npm test` dit ce qui manque.
