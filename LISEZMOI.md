# Popote / Pie : le carnet de recettes de la famille

*[English version: README.md](README.md)*

Un carnet de recettes pour les familles, sans publicité, en douze langues. Son nom suit la langue : **Popote** en français, **Pie** dans toutes les autres langues. Les deux adresses (`popote.descaps.ca`, `pie.descaps.ca`) servent la même application.

- **Chaque recette est à vous**, dans votre carnet, et vous décidez qui la voit : personne d'autre (privée), les membres d'un ou de plusieurs de vos groupes (votre famille, un groupe de descaps.ca), ou tout le monde (publique : toute personne qui a son lien, et elle paraît dans Explorer).
- **Famille** : les recettes que les membres de vos groupes partagent avec vous, dans une seule liste.
- **Faire ma version** : une copie privée d'une recette que vous pouvez voir, pour l'adapter ; elle garde un lien vers l'originale, et l'originale montre les variantes que ses lecteurs peuvent voir.
- **Portions ajustables** : la quantité au début de chaque ligne d'ingrédient suit (`2 ½ tasses`, `1,5 kg`, `2-3 gousses`), dans le style de la ligne.
- **Mode cuisine** : gros caractères, écran qui reste allumé, ingrédients et étapes cochés au fur et à mesure.
- **Import depuis un site web** : collez l'adresse d'une page de recette ; Popote lit la recette que le site publie pour les moteurs de recherche (schema.org `Recipe`), remplit le formulaire, et vous relisez avant d'enregistrer. La photo suit.
- **Import depuis Recipe Keeper** : dans Recipe Keeper, exportez vos recettes (un `.zip`), puis choisissez-le dans Popote (« Importer de Recipe Keeper », dans Mon carnet). Le zip est lu dans le navigateur ; vous choisissez avec qui les recettes sont partagées, puis elles sont créées une à une, avec leurs étiquettes, temps, rendements, notes, sources et leur photo principale. Importer plus tard un export plus récent n'ajoute que les nouvelles recettes.
- **Une photo** par recette, réduite dans le navigateur avant l'envoi.
- Recherche, étiquettes, impression, partage du lien d'une recette publique.

La langue vient du témoin `lang` (partagé par toutes les applications de descaps.ca), puis du choix fait sur le compte, puis des langues du navigateur, sinon l'anglais ; le menu en haut la change. Ce menu est celui de descaps-common (`descaps-common/ui`) : chaque langue avec un petit drapeau, et les régions où certaines sont offertes sous un › (français du Canada ou de France, anglais du Canada, des États-Unis ou du Royaume-Uni, espagnol d'Espagne ou du Mexique, portugais du Brésil ou du Portugal). Une région garde les textes de la langue et change ses dates, ses nombres et l'argent ; le témoin la garde, le compte ne garde que la langue.

Popote est un logiciel libre (licence [AGPL-3.0](LICENSE)) : vous pouvez l'installer chez vous ou proposer des améliorations. Si vous mettez en ligne une version modifiée, la licence vous demande d'en publier le code.

## Comptes et familles : partagés avec toutes les applications de descaps.ca

Popote utilise les comptes partagés de descaps.ca ([descaps-common](https://github.com/jocgir/descaps-common), sa section « Comptes »), comme [Potluck](https://github.com/jocgir/potluck) et [Pigeon](https://github.com/jocgir/pigeon) : un seul compte et une seule session pour toutes les applications, et les groupes de descaps comme familles avec qui partager. Popote sert lui-même l'inscription et la connexion, à son image (`#signin`, `server/auth.ts`) :

- **Tout le monde peut s'inscrire** avec une adresse courriel, même sans avoir jamais utilisé Potluck : un code à 6 chiffres y est envoyé, et l'entrer crée le compte (l'adresse est confirmée). À cette étape, la personne peut choisir un mot de passe, ou continuer à se connecter par code reçu par courriel.
- **Une fois qu'un compte a un mot de passe**, il se connecte avec, et aucun code de connexion ne lui est plus envoyé. « Mot de passe oublié? » envoie un code pour en choisir un nouveau ; il ne connecte jamais (la personne se connecte ensuite avec le nouveau mot de passe), et les sessions du compte prennent fin.
- **Mon compte** (`#account`) : les adresses du compte (en ajouter une et la confirmer par son code, en rendre une principale, en retirer une), choisir ou changer le mot de passe. Un ancien compte créé par un lien personnel, sans adresse encore, y est d'abord envoyé pour en ajouter une.
- **Le menu du compte** (barre du haut, une fois connecté) : Mon compte, **Se déconnecter**, et les autres applications de descaps.ca qui partagent la connexion (`descapsApps` de descaps-common, `descaps-common/apps` : Potluck et Pigeon, avec leur icône et leur description, dans la langue de la page ; les liens s'ouvrent dans le même onglet). La déconnexion est le gestionnaire `signOut` de descaps-common (`POST /api/auth/signout`) : il supprime les sessions du navigateur et retire `pl_session` à la fois pour descaps.ca et pour cette adresse, donc la personne est déconnectée de toutes les applications, et un autre compte peut se connecter. Déconnecté, la même liste d'applications paraît discrètement dans le pied de page.
- **Familles** : s'inscrire ne rend membre d'aucun groupe. Un compte fait partie d'un groupe seulement si une de ses adresses **confirmées** est le courriel d'un membre actif de ce groupe (`accountMembers`, `accountGroupIds` de descaps-common). Un groupe se crée et se gère dans Potluck ou dans Pigeon ; ses membres actifs lisent ce qui est partagé avec lui. Une personne qui quitte un groupe (membre inactif) ne voit plus ses recettes.

Ce qu'il faut :

- `wrangler.toml` relie la base partagée (celle de Potluck, `PL`) : les comptes, sessions, adresses, codes, membres et groupes. Popote ne change jamais son schéma : ce sont les migrations de descaps-common, appliquées depuis Potluck.
- Le **secret `ACCOUNTS_SECRET`**, le même dans toutes les applications de descaps.ca (`npx wrangler pages secret put ACCOUNTS_SECRET`) : il sert aux codes envoyés et déchiffre la clé d'envoi de courriels de descaps. Sans lui (ou sans `PL`), la page n'offre pas de connexion ; les sessions ouvertes ailleurs fonctionnent toujours.
- **`COOKIE_DOMAIN = "descaps.ca"`** dans `wrangler.toml` : le témoin de session est posé pour tout le domaine, donc une connexion dans une application vaut pour toutes.
- Les courriels (codes) partent avec la **clé Resend de descaps**, enregistrée une fois dans la base partagée avec `scripts/account-mail.ts` de descaps-common ; Popote les habille à son image et à son nom (Popote en français, Pie ailleurs).
- Sur une autre adresse (`*.pages.dev`), la page va à `POPOTE_URL`, sur le domaine partagé, où la session est partagée.

## Structure

| Fichier | Rôle |
|---|---|
| `public/index.html`, `public/style.css` | La page (le cadre seulement ; les vues sont dessinées par `app.js`) et ses styles |
| `src/ui/*.ts` | Le code de l'interface (TypeScript), un module par vue : les listes (`home`, avec `cards`), une recette (`recipe`, avec le mode cuisine), l'éditeur (`edit`, avec l'import et la photo), l'import d'un export Recipe Keeper (`keeper`, avec `unzip`, qui lit le zip avec le `DecompressionStream` du navigateur), la connexion ou l'inscription (`signin`) et la page du compte (`account`) ; et les outils (`session`, avec le menu du compte, `apps`, les autres applications de descaps.ca, `api`, `dom`, `lang`, `layout`, `nav`, `photo`). `main.ts` lit l'adresse (`#r=…`, `#edit=…`, `#new`, `#family`, `#explore`, `#import`, `#signin`, `#account`) et affiche la bonne vue. `npm run build:ui` les assemble avec esbuild dans `public/app.js` (avec le français dedans) et un morceau par autre langue dans `public/chunks/`, chargé seulement quand la page montre cette langue ; tous sont générés et ne sont pas dans git |
| `functions/api/[[path]].ts` | Le routeur de l'API (Cloudflare Pages Functions) |
| `server/*.ts` | Le code de l'API : la session, les groupes et la langue du compte (`account`), l'inscription et la connexion, les adresses et le mot de passe (`auth`), les recettes et qui peut les lire (`recipes`), les photos (`photos`), l'import (`importer`, qui va chercher la page, et `extract`, qui la lit sans réseau), un export Recipe Keeper (`recipekeeper`, sans accès aux fichiers ni au réseau : la page et le script d'import s'en servent tous deux). Les types des tables sont dans `server/types.ts` |
| `shared/*.ts` | Partagé par le serveur et la page : les types de l'API (`api.ts`, pour que tsc vérifie que les deux s'accordent), ce qu'une recette peut contenir et comment se lisent ses lignes (`recipe.ts`), l'ajustement des quantités (`quantity.ts`), et les unités, dans chaque langue, avec la lecture et l'écriture des lignes mesurées (`units.ts`) |
| `descaps-common` (dépendance) | Le moteur de langues de toutes les applications de descaps.ca (choix de la langue, messages ICU, dates et nombres par `Intl`), les comptes partagés (sessions, inscription et connexion, adresses, appartenance par adresse confirmée, courriels des comptes), la langue du compte, et le schéma de la base partagée (`node_modules/descaps-common/schema.sql`, utilisé par les tests et pour créer une base locale). C'est le paquet npm du dépôt [descaps-common](https://github.com/jocgir/descaps-common), fixé à une étiquette de version dans `package.json` |
| `locales/server/<langue>.json`, `locales/ui/<langue>.json` | Les catalogues, un fichier JSON par langue, clés plates à points, en ICU MessageFormat. `server/` contient les erreurs de l'API (`server/i18n.ts` donne `t()`), `ui/` les textes de la page (`src/ui/lang.ts` donne `tx()` et `h()`). Le français est la source : ses clés donnent les types des clés, et il comble tout manque. L'API répond aux erreurs par `{ error, code }` : `error` dans la langue de la personne, `code` la clé stable |
| `migrations/*.sql` | Les tables de la base D1, une migration par changement, dans l'ordre, suivies dans la table `popote_migrations` |
| `scripts/import-recipekeeper.mjs` | Importe un export Recipe Keeper dans le carnet d'un compte, en ligne de commande, en local ou en ligne (plus bas) |
| `scripts/structure-ingredients.ts` | Convertit les recettes écrites avant les lignes mesurées, après un rapport (plus bas) |
| `scripts/dev-account.mjs` | Crée un compte tout prêt (avec une adresse confirmée) et une famille fictifs dans les bases locales |
| `wrangler.example.toml` | Modèle de la configuration Cloudflare. Votre `wrangler.toml` (avec les identifiants de vos bases) n'est pas dans git |

### Comment une recette est gardée

Les ingrédients et les étapes d'une recette sont des listes de lignes. Une ligne qui finit par `:` est un titre de section (`Glaçage :`) : une recette en plusieurs parties n'a besoin de rien d'autre, et les sections d'une recette importée (`HowToSection`) deviennent de telles lignes.

Un ingrédient avec une quantité est une ligne mesurée, `{ q, q2?, u?, t, p? }` : sa quantité (ou un intervalle), une unité prise dans une liste fixe (`UNITS` dans `shared/units.ts` : ml, l, c. à thé, c. à soupe, tasse, g, kg, lb, oz, pincée, gousse, tranche, boîte, bouteille, paquet, sachet, botte, feuille), l'ingrédient, et, sans unité, son pluriel (`œuf` / `œufs`). Elle est réécrite dans la langue de la recette (`recipes.lang`, `migrations/0003_lang.sql`), l'unité accordée avec la quantité ajustée par `Intl.PluralRules` (1 tasse, 2 tasses ; 1 ½ tasse en français ; 2 стакана, 5 стаканов en russe), dans l'ordre de cette langue (`小麦粉 2カップ`), avec le « de » / « d’ » élidé en français. Des tasses et des cuillères à soupe trop petites pour se mesurer deviennent la cuillère d'en dessous. L'éditeur a une rangée par ligne, l'unité choisie dans la liste ; une liste collée, un import et toute ligne de texte envoyée à l'API sont lus en lignes mesurées (`parseIngredient` : les graphies courantes de chaque langue, les équivalents « / 50 g » et « (500 ml) » retirés, la taille d'une boîte gardée). Une ligne qu'il ne sait pas lire, ou sans quantité (`Sel et poivre`), reste du texte et s'ajuste comme avant. La langue d'une nouvelle recette est celle choisie dans l'éditeur ; celle d'un import, la langue que son texte montre clairement (français ou anglais), sinon celle du compte. Dans les ingrédients, une ligne vide sépare deux groupes (ceux du gâteau, puis ceux du glaçage; les lignes vides de Recipe Keeper sont gardées), et `ou` seul sur sa ligne choisit entre le groupe qui le précède et celui qui le suit (jusqu'à la ligne vide ou au titre d'avant, et d'après) : les deux côtés sont encadrés ensemble, avec le `ou` entre eux et sans case à cocher. Après une ligne vide ou avant un titre, le choix porte sur des sections entières. Un côté que rien ne ferme (le début ou la fin de la liste) se limite à une ligne. Importer de nouveau un export de Recipe Keeper met à jour les recettes qui n'ont pas été modifiées depuis dans Popote, et laisse les autres.

Une recette que la personne ne peut pas voir répond 404, comme si elle n'existait pas ; seule la personne qui l'a écrite la modifie ou la supprime (403 pour les autres qui peuvent la lire). Supprimer une recette garde les versions que d'autres en ont faites, sans leur lien. Une photo est servie à une adresse qui change avec elle, donc les navigateurs la gardent ; la photo d'une recette privée ou familiale n'est servie qu'à ses lecteurs.

## Essayer en local

Aucun compte Cloudflare n'est nécessaire.

```bash
npm install
cp wrangler.example.toml wrangler.toml
printf 'ACCOUNTS_SECRET=local-secret\nDEV=1\n' > .dev.vars
npm run db:local
npm run dev:account
npm run dev
```

Ouvrez ensuite http://localhost:8790 et inscrivez-vous avec n'importe quelle adresse : avec `DEV=1` et sans clé d'envoi enregistrée, aucun courriel ne part et le code s'affiche sur la page. `npm run dev:account` crée plutôt un compte local tout prêt (`cook@example.test`, avec un groupe, « Famille Test ») et indique le témoin à poser dans la console du navigateur pour l'utiliser (ou connectez-vous avec son adresse). `npm run dev` assemble l'interface une fois au démarrage ; pour la réassembler à chaque changement dans `src/ui/`, lancez aussi `npm run build:ui -- --watch` dans un autre terminal.

## Tests

```bash
npm test
npm run typecheck
```

- `test/quantity.test.ts` vérifie l'ajustement : nombres entiers, décimales avec point ou virgule, fractions, intervalles, lignes sans quantité.
- `test/extract.test.ts` vérifie l'import : recettes dans un `@graph`, sections d'étapes, durées, images, pages brisées.
- `test/i18n.test.ts` vérifie les langues : `checkCatalogs` (descaps-common) ne trouve rien de manquant, de trop ou d'invalide, chaque message se formate dans chaque langue, et l'application s'appelle Popote en français et Pie ailleurs.
- `test/recipekeeper.test.ts` et `test/unzip.test.ts` vérifient l'import d'un export Recipe Keeper : ses recettes (sections, étapes numérotées, sources, étiquettes fusionnées, photos) et la lecture d'un zip.
- `test/api.test.mjs` démarre l'application sur des bases locales jetables (les migrations de Popote et le vrai schéma de la base partagée) en essai local (`DEV=1`, les codes rendus au lieu d'être envoyés), et s'en sert comme un navigateur : qui voit une recette privée, familiale ou publique, le partage avec ses seuls groupes, les variantes, les photos, la suppression, la langue du compte ; et les comptes partagés : une personne qui n'a jamais utilisé Potluck s'inscrit dans Popote par code et écrit une recette, la connexion par mot de passe (plus de code offert une fois qu'il existe), la réinitialisation qui ne connecte jamais, l'ajout et la confirmation d'une adresse, l'appartenance à une famille seulement par une adresse confirmée d'un membre actif, et la déconnexion (la session supprimée, le témoin retiré pour descaps.ca et pour l'adresse, puis un autre compte se connecte).
- `npm run typecheck` vérifie l'API (`tsconfig.json`), les tests (`test/tsconfig.json`) et l'interface (`src/ui/tsconfig.json`).

Les tests roulent aussi sur GitHub pour chaque PR.

## Importer un export Recipe Keeper

Dans l'application : « Importer de Recipe Keeper », dans Mon carnet (`#import`). Ou en ligne de commande, pour un compte trouvé par son courriel dans la base partagée :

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
2. `cp wrangler.example.toml wrangler.toml`, et mettez l'identifiant de la base partagée (celle de Potluck) dans le bloc `PL`. Gardez `COOKIE_DOMAIN`, et définissez le secret `ACCOUNTS_SECRET`, le même que celui de Potluck et de Pigeon : `npx wrangler pages secret put ACCOUNTS_SECRET`.
3. `npx wrangler d1 create popote`, puis copiez le `database_id` affiché dans le bloc `DB`.
4. `npm run db:remote` crée les tables (seulement les migrations pas encore faites).
5. `npm run deploy` assemble l'interface, construit `dist/` (où `index.html` charge `app.js` et `style.css` avec une empreinte du contenu) et met le tout en ligne.
6. Domaines personnalisés : dans le tableau de bord, **Workers & Pages → popote → Custom domains**, ajoutez chaque nom (`popote.descaps.ca`, `pie.descaps.ca`). Mettez dans `POPOTE_URL` celui vers lequel envoyer les gens depuis `pages.dev`.

## Contribuer

Faites une copie (fork), une branche, puis ouvrez une PR. Avant de l'envoyer, `npm test` et `npm run typecheck` doivent passer. N'ajoutez jamais de vraies données (noms, recettes d'une famille, courriels) au dépôt, même pas dans les tests : `test/` n'utilise que des données inventées. Un nouveau texte reçoit une clé dans chaque catalogue de son côté (`locales/server/` ou `locales/ui/`), le français d'abord ; `npm test` dit ce qui manque.
