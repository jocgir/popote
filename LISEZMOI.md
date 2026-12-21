# Popote / Pie : les recettes à partager en famille ou entre amis

*[English version: README.md](README.md)*

Des recettes à garder et à partager avec vos groupes, famille ou amis, sans publicité, en douze langues. Son nom suit la langue : **Popote** en français, **Pie** dans toutes les autres langues. Les deux adresses (`popote.descaps.ca`, `pie.descaps.ca`) servent la même application.

- **Chaque recette est à vous**, et vous décidez qui la lit : personne d'autre (privée) ; n'importe quel mélange de groupes entiers, de sous-groupes d'un groupe et de personnes d'un groupe (lus dans Potluck : un groupe de famille ou d'amis, ses sous-groupes sont ce que Potluck appelle des familles) ; ou tout le monde (publique : toute personne qui a son lien, et elle paraît dans Explorer). Partager ne donne que la lecture.
- **Qui peut la modifier** : à part, vous choisissez qui peut aussi modifier une recette, avec les mêmes choix (un groupe, des sous-groupes, des personnes). Ces personnes changent son contenu et sa photo ; vous seul la supprimez, changez avec qui elle est partagée ou qui la modifie, ou la rendez publique. La page de la recette dit qui la lit et qui peut la modifier.
- **Partager sans modifier** : sur sa page, la propriétaire d'une recette a **Partager** : les mêmes choix que dans l'éditeur (publique, avec qui elle est partagée, qui peut la modifier), enregistrés seuls (`PUT /api/recipes/:id/sharing`), sans toucher à la recette ni à sa date ; le lien d'une recette publique peut aussi s'envoyer de là. Les autres qui lisent une recette publique ont « Partager le lien ».
- **D'une recette à l'autre** : une recette ouverte depuis une liste (une catégorie, toutes les recettes, des résultats de recherche, les dernières, Explorer, dans le filtre choisi) mène à la suivante et à la précédente, en chargeant la page suivante de la liste au besoin (`src/ui/browse.ts`). On fait le tour : après la dernière vient la première (une fois toute la liste chargée). Sur un téléphone ou une tablette, on glisse : la page suit le doigt avec, à côté, la recette qui vient, telle qu'elle s'affichera (préparée d'avance, photo comprise), et elle prend la place de la page sans blanc entre les deux, puisque les voisines sont chargées pendant qu'on lit la recette ; un petit glissement ramène la page. À la souris, ‹ 3 / 24 › au bout de la rangée d'actions, et les flèches du clavier. Pas de ligne à part. « ‹ Desserts » (le nom de la liste), au début de la ligne des étiquettes, ramène à la liste, aussi dans l'app installée, qui n'a pas de bouton Retour ; le Retour du navigateur fait de même, puisque passer d'une recette à l'autre remplace l'adresse. Pas en mode cuisine.
- **Recettes** : la page d'accueil, comme une boîte à recettes : une recherche, les dernières recettes, et une grille de catégories faites à partir des étiquettes, chacune avec la photo d'une de ses recettes et leur nombre. Une catégorie ouvre sa liste, une page à la fois. Une rangée de filtres sur l'accueil et les listes : **Toutes** (les vôtres et celles partagées avec vous), **Les miennes**, chacun de vos groupes suivi de ses sous-groupes, et **Publiques** (celles de tout le monde) ; il restreint aussi les catégories. Une recette partagée nomme le groupe, le sous-groupe ou les personnes avec qui elle l'est (« Partagée avec Les Giroux »).
- **Faire ma version** : une copie privée d'une recette que vous pouvez lire, pour l'adapter ; elle garde un lien vers l'originale, et l'originale montre les variantes que ses lecteurs peuvent voir.
- **En français et en anglais, et d'autres langues sur demande** : chaque recette se lit en français et en anglais, traduite automatiquement ; qui lit une recette peut la demander dans une autre langue (plus bas).
- **Portions ajustables** : la quantité au début de chaque ligne d'ingrédient suit (`2 ½ tasses`, `1,5 kg`, `2-3 gousses`), dans le style de la ligne.
- **Mode cuisine** : gros caractères, écran qui reste allumé, ingrédients et étapes cochés au fur et à mesure.
- **Import depuis un site web** : collez l'adresse d'une page de recette ; Popote lit la recette que le site publie pour les moteurs de recherche (schema.org `Recipe`), remplit le formulaire, et vous relisez avant d'enregistrer. La photo suit.
- **Import depuis Recipe Keeper** : dans Recipe Keeper, exportez vos recettes (un `.zip`), puis choisissez-le dans Popote (« Importer de Recipe Keeper », dans la page Recettes). Le zip est lu dans le navigateur ; vous choisissez avec qui les recettes sont partagées, puis elles sont créées une à une, avec leurs étiquettes, temps, rendements, notes, sources et leur photo principale. Importer plus tard un export plus récent n'ajoute que les nouvelles recettes.
- **Une photo** par recette, réduite dans le navigateur avant l'envoi.
- Recherche, étiquettes, impression, partage du lien d'une recette publique.

La langue vient du témoin `lang` (partagé par toutes les applications de descaps.ca), puis du choix fait sur le compte, puis des langues du navigateur, sinon l'anglais ; le menu en haut la change. Ce menu est celui de descaps-common (`descaps-common/ui`) : chaque langue avec un petit drapeau, et les régions où certaines sont offertes sous un › (français du Canada ou de France, anglais du Canada, des États-Unis ou du Royaume-Uni, espagnol d'Espagne ou du Mexique, portugais du Brésil ou du Portugal). Une région garde les textes de la langue et change ses dates, ses nombres et l'argent ; le témoin la garde, le compte ne garde que la langue.

Popote est un logiciel libre (licence [AGPL-3.0](LICENSE)) : vous pouvez l'installer chez vous ou proposer des améliorations. Si vous mettez en ligne une version modifiée, la licence vous demande d'en publier le code.

## Comptes et groupes : partagés avec toutes les applications de descaps.ca

Popote utilise les comptes partagés de descaps.ca ([descaps-common](https://github.com/jocgir/descaps-common), sa section « Comptes »), comme [Potluck](https://github.com/jocgir/potluck) et [Pigeon](https://github.com/jocgir/pigeon) : un seul compte et une seule session pour toutes les applications, et les groupes de descaps, leurs sous-groupes et leurs membres comme ceux avec qui partager. Popote sert lui-même l'inscription et la connexion, à son image (`#signin`) : le formulaire est celui de descaps-common, le même dans toutes les applications (`mountSignIn`, `descaps-common/ui/signin` ; ses textes sont ceux de descaps-common), et le serveur monte le gestionnaire de descaps-common sous `/api/auth` (`signInApi`, dans `server/auth.ts`), qui ne fait qu'envoyer ses codes dans le cadre de Popote. Chaque visite commence à l'étape de l'adresse (la dernière adresse déjà remplie) ; un changement de langue garde l'étape ; un nouveau mot de passe a au moins 12 caractères, avec un indice de solidité.

- **Tout le monde peut s'inscrire** avec une adresse courriel, même sans avoir jamais utilisé Potluck : un code à 6 chiffres y est envoyé, et l'entrer crée le compte (l'adresse est confirmée). À cette étape, la personne peut choisir un mot de passe, ou continuer à se connecter par code reçu par courriel.
- **Une fois qu'un compte a un mot de passe**, il se connecte avec, et aucun code de connexion ne lui est plus envoyé. « Mot de passe oublié? » envoie un code pour en choisir un nouveau ; il ne connecte jamais (la personne se connecte ensuite avec le nouveau mot de passe), et les sessions du compte prennent fin.
- **Mon compte** (`#account`) est la page de descaps-common, la même dans toutes les applications de descaps.ca, dessinée dans le cadre et avec les classes de Popote (`mountAccountPage`, `descaps-common/ui/account` ; ses textes sont ceux de descaps-common) : les adresses du compte (en ajouter une et la confirmer par son code, en rendre une principale, en retirer une), son mot de passe (le choisir ou le changer, au moins 12 caractères, avec un indice de solidité), sa langue, ses images (jusqu'à 6 ; une par défaut, et « l'image utilisée ici » pour Popote) et « Me déconnecter de tous mes appareils ». Le serveur monte le gestionnaire de descaps-common sous `/api/account` (`accountApi`, dans `server/auth.ts`) et ne fait qu'envoyer ses codes dans le cadre de Popote. Un ancien compte créé par un lien personnel, sans adresse encore, y est d'abord envoyé : la page en demande une.
- **Le menu du compte** (barre du haut, une fois connecté) : l'image du compte pour Popote (`image` dans `GET /api/session`, par `appImageIds` de descaps-common, servie par `/api/account/images/<id>` sans session et gardée en cache pour de bon), Mon compte, **Se déconnecter**. La déconnexion est le gestionnaire `signOut` de descaps-common (`POST /api/auth/signout`) : il supprime les sessions du navigateur et retire `pl_session` à la fois pour descaps.ca et pour cette adresse, donc la personne est déconnectée de toutes les applications, et un autre compte peut se connecter.
- **Le logo** (barre du haut, pour tout le monde, connecté ou non) ouvre les autres applications de descaps.ca qui partagent la connexion : le sélecteur d'apps de descaps-common (`appSwitcher`, `descaps-common/ui/apps`), l'accueil de Popote en premier, puis les autres, avec leur icône et leur description, dans la langue de la page ; les liens s'ouvrent dans le même onglet.
- **Groupes et sous-groupes** : s'inscrire ne rend membre d'aucun groupe. Un compte fait partie d'un groupe seulement si une de ses adresses **confirmées** est le courriel d'un membre actif de ce groupe (`accountMembers`, `accountGroupIds` de descaps-common). Un groupe se crée dans Potluck ou dans Pigeon ; ses gestionnaires le gèrent aussi ici (plus bas) ; ses membres actifs lisent ce qui est partagé avec lui. Une personne qui quitte un groupe (membre inactif) ne voit plus ses recettes.
- **Gérer le groupe** (`#manage=<id du groupe>`) est l'écran de descaps-common, le même dans toutes les applications de descaps.ca, dessiné dans le cadre et avec les classes de Popote (`mountGroupManager`, `descaps-common/ui/group` ; ses textes sont ceux de descaps-common) : le nom du groupe, ses membres (ajouter, renommer, courriel, gestionnaire, actif, en mémoire, retirer), les couples, les parents responsables et les sous-groupes. Le menu du compte offre un lien « Gérer le groupe » pour chaque groupe que le compte gère (`admin` dans les `groups` de `GET /api/session`, par `myGroups` de descaps-common) ; un membre qui n'est pas gestionnaire n'en a pas. Tout membre actif qui l'ouvre lit les membres et les sous-groupes, sans les adresses ; seuls les gestionnaires changent quelque chose (`403 group.adminOnly`), et qui n'est pas membre actif est refusé (`403 group.notMember`). Le serveur monte le gestionnaire de descaps-common sous `/api/groups/<id>/manage` (`manageApi`, dans `server/auth.ts`, avec les images des membres pour Popote), sans rien de propre à Popote.

Ce qu'il faut :

- `wrangler.toml` relie la base partagée (celle de Potluck, `PL`) : les comptes, sessions, adresses, codes, membres, groupes et sous-groupes. Popote ne change jamais son schéma : ce sont les migrations de descaps-common, appliquées depuis Potluck.
- Le **secret `ACCOUNTS_SECRET`**, le même dans toutes les applications de descaps.ca (`npx wrangler pages secret put ACCOUNTS_SECRET`) : il sert aux codes envoyés et déchiffre la clé d'envoi de courriels de descaps. Sans lui (ou sans `PL`), la page n'offre pas de connexion ; les sessions ouvertes ailleurs fonctionnent toujours.
- **`COOKIE_DOMAIN = "descaps.ca"`** dans `wrangler.toml` : le témoin de session est posé pour tout le domaine, donc une connexion dans une application vaut pour toutes.
- Les courriels (codes) partent avec la **clé Resend de descaps**, enregistrée une fois dans la base partagée avec `scripts/account-mail.mjs` de descaps-common ; Popote les habille à son image et à son nom (Popote en français, Pie ailleurs).
- Sur une autre adresse (`*.pages.dev`), la page va à `POPOTE_URL`, sur le domaine partagé, où la session est partagée.

## L'installer sur un téléphone ou une tablette

Popote s'installe comme une app, avec son icône, en plein écran, sans magasin d'applications :

- **iPhone, iPad** : ouvrez popote.descaps.ca dans Safari, touchez Partager (le carré avec une flèche), puis **Sur l'écran d'accueil**. Depuis iOS 16.4, Chrome, Edge et Firefox l'offrent aussi dans leur menu Partager.
- **Android** : ouvrez-la dans Chrome, ouvrez le menu ⋮, puis **Installer l'application** (ou **Ajouter à l'écran d'accueil**). Chrome peut aussi le proposer dans un bandeau.
- **Ordinateur** : Chrome et Edge montrent un bouton d'installation dans la barre d'adresse.

L'app installée porte le nom de la langue de la page : **Popote** en français, **Pie** autrement. Le serveur le choisit (`functions/index.ts`, `functions/manifest.webmanifest.ts`, `server/pwa-lang.ts`) : les navigateurs lisent le nom dans la page telle qu'envoyée, avant que le code de l'app puisse le changer.

Connectez-vous une fois dans l'app installée. Sur iPhone et iPad, une app installée garde ses propres témoins, à part de Safari : être connecté dans Safari ne suit pas, et chaque app installée de descaps.ca (Potluck, Pigeon, Popote) le demande une fois. Sur Android, elle partage ceux de Chrome. Le code arrive par courriel : iOS l'offre au-dessus du clavier, ou passez à Mail et revenez, l'app reste à l'étape du code. L'app installée prend le nom de la langue de la page : Popote en français, Pie sinon. popote.descaps.ca et pie.descaps.ca sont deux adresses, donc deux apps installées distinctes : installez-la depuis une seule.

Quand une nouvelle version est en ligne, l'app affiche « Une nouvelle version est prête » avec un bouton Recharger : rien ne change sous vos doigts. Hors ligne, elle s'ouvre quand même (la dernière version gardée) et le dit ; les données (recettes, photos) ont besoin d'Internet.

Comment ça marche : `scripts/pwa.mjs` contient le nom, les couleurs et le logo ; `public/icons/` les icônes tirées de ce logo (`node node_modules/descaps-common/scripts/pwa-icons.mjs scripts/pwa.mjs public/icons`, avec Chrome ; versionnées, donc le build n'en a pas besoin). `npm run build` écrit dans `dist/` un manifeste par langue (`manifest.<lang>.webmanifest`, la page choisit le sien), la page hors ligne et le service worker (`sw.js`), versionné par le contenu de ce qu'il garde. Ce worker est celui de descaps-common (`descaps-common/pwa/build`, `descaps-common/ui/pwa`) : il ne garde que la coquille de l'app (la page, `app.js`, `style.css`, les morceaux, les icônes, les polices), jamais rien sous `/api`, jamais une requête autre que GET, jamais une réponse qui pourrait porter la session. `npm run dev` sert `public/`, sans worker : pour l'essayer, `npm run build && npx wrangler pages dev dist`.

## Structure

| Fichier | Rôle |
|---|---|
| `public/index.html`, `public/style.css` | La page (le cadre seulement ; les vues sont dessinées par `app.js`) et ses styles |
| `src/ui/*.ts` | Le code de l'interface (TypeScript), un module par vue : l'accueil des recettes, ses listes et ses filtres, la page de bienvenue et Explorer (`home`, avec `cards`), une recette (`recipe`, avec le mode cuisine), l'éditeur (`edit`, avec l'import et la photo, et `share`, les choix de partage et la façon dont la page d'une recette nomme ceux avec qui elle est partagée), le passage d'une recette à l'autre de sa liste (`browse`), l'import d'un export Recipe Keeper (`keeper`, avec `unzip`, qui lit le zip avec le `DecompressionStream` du navigateur), la connexion ou l'inscription (`signin`), la page du compte (`account`) et « Gérer le groupe » (`group`), la correction d'une traduction et « Mes langues de lecture » (`translate`) ; et les outils (`session`, `api`, `dom`, `lang`, `layout`, `nav`, `photo`). `main.ts` lit l'adresse (`#r=…`, `#edit=…`, `#new`, `#c=…`, `#q=…`, `#all`, `&f=…`, `#explore`, `#import`, `#signin`, `#account`, `#manage=…`) et affiche la bonne vue. `npm run build:ui` les assemble avec esbuild dans `public/app.js` (avec le français dedans) et un morceau par autre langue dans `public/chunks/`, chargé seulement quand la page montre cette langue ; tous sont générés et ne sont pas dans git |
| `functions/api/[[path]].ts` | Le routeur de l'API (Cloudflare Pages Functions) |
| `server/*.ts` | Le code de l'API : la session, les groupes et la langue du compte (`account`), les montages des gestionnaires de connexion, de « Mon compte » et de « Gérer le groupe » de descaps-common, et l'envoi de leurs codes (`auth`), les recettes (`recipes`), qui peut les lire et les modifier (`sharing`), l'accueil et les listes (`lists`), les photos (`photos`), l'import (`importer`, qui va chercher la page, et `extract`, qui la lit sans réseau), les recettes en plusieurs langues (`translate`, la file, le budget et le modèle, et `translations`, ses routes), les noms des catégories selon la langue (`tags`), un export Recipe Keeper (`recipekeeper`, sans accès aux fichiers ni au réseau : la page et le script d'import s'en servent tous deux). Les types des tables sont dans `server/types.ts` |
| `shared/*.ts` | Partagé par le serveur et la page : les types de l'API (`api.ts`, pour que tsc vérifie que les deux s'accordent), ce qu'une recette peut contenir et comment se lisent ses lignes (`recipe.ts`), l'ajustement des quantités (`quantity.ts`), et les unités, dans chaque langue, avec la lecture et l'écriture des lignes mesurées (`units.ts`), et ce qui se traduit dans une recette et quelle version voit un lecteur (`translation.ts`) |
| `descaps-common` (dépendance) | Le moteur de langues de toutes les applications de descaps.ca (choix de la langue, messages ICU, dates et nombres par `Intl`), les comptes partagés (sessions, inscription et connexion, adresses, appartenance par adresse confirmée, courriels des comptes, images), le formulaire de connexion et la page « Mon compte » avec leurs gestionnaires, la langue du compte, et le schéma de la base partagée (`node_modules/descaps-common/schema.sql`, utilisé par les tests et pour créer une base locale). C'est le paquet npm du dépôt [descaps-common](https://github.com/jocgir/descaps-common), fixé à une étiquette de version dans `package.json` |
| `locales/server/<langue>.json`, `locales/ui/<langue>.json` | Les catalogues, un fichier JSON par langue, clés plates à points, en ICU MessageFormat. `server/` contient les erreurs de l'API (`server/i18n.ts` donne `t()`), `ui/` les textes de la page (`src/ui/lang.ts` donne `tx()` et `h()`). Le français est la source : ses clés donnent les types des clés, et il comble tout manque. L'API répond aux erreurs par `{ error, code }` : `error` dans la langue de la personne, `code` la clé stable |
| `migrations/*.sql` | Les tables de la base D1, une migration par changement, dans l'ordre, suivies dans la table `popote_migrations` |
| `scripts/import-recipekeeper.mjs` | Importe un export Recipe Keeper dans les recettes d'un compte, en ligne de commande, en local ou en ligne (plus bas) |
| `scripts/translations.ts` | Traduit une fois les recettes existantes (le rattrapage) et compare des modèles de Workers AI, après un rapport (plus bas) |
| `workers/translate-cron/` | Un Worker planifié facultatif qui vide la file des traductions sans visites |
| `scripts/structure-ingredients.ts` | Convertit les recettes écrites avant les lignes mesurées, après un rapport (plus bas) |
| `scripts/dev-account.mjs` | Crée un compte tout prêt (avec une adresse confirmée), un groupe et un sous-groupe fictifs dans les bases locales |
| `wrangler.example.toml` | Modèle de la configuration Cloudflare. Votre `wrangler.toml` (avec les identifiants de vos bases) n'est pas dans git |

### Comment une recette est gardée

Les ingrédients et les étapes d'une recette sont des listes de lignes. Une ligne qui finit par `:` est un titre de section (`Glaçage :`) : une recette en plusieurs parties n'a besoin de rien d'autre, et les sections d'une recette importée (`HowToSection`) deviennent de telles lignes.

Un ingrédient avec une quantité est une ligne mesurée, `{ q, q2?, u?, t, p? }` : sa quantité (ou un intervalle), une unité prise dans une liste fixe (`UNITS` dans `shared/units.ts` : ml, l, c. à thé, c. à soupe, tasse, g, kg, lb, oz, pincée, gousse, tranche, boîte, bouteille, paquet, sachet, botte, feuille), l'ingrédient, et, sans unité, son pluriel (`œuf` / `œufs`). Elle est réécrite dans la langue de la recette (`recipes.lang`, `migrations/0003_lang.sql`), l'unité accordée avec la quantité ajustée par `Intl.PluralRules` (1 tasse, 2 tasses ; 1 ½ tasse en français ; 2 стакана, 5 стаканов en russe), dans l'ordre de cette langue (`小麦粉 2カップ`), avec le « de » / « d’ » élidé en français. Des tasses et des cuillères à soupe trop petites pour se mesurer deviennent la cuillère d'en dessous. L'éditeur a une rangée par ligne, l'unité choisie dans la liste ; une liste collée, un import et toute ligne de texte envoyée à l'API sont lus en lignes mesurées (`parseIngredient` : les graphies courantes de chaque langue, les équivalents « / 50 g » et « (500 ml) » retirés, la taille d'une boîte gardée). Une ligne qu'il ne sait pas lire, ou sans quantité (`Sel et poivre`), reste du texte et s'ajuste comme avant. La langue d'une nouvelle recette est celle choisie dans l'éditeur ; celle d'un import, la langue que son texte montre clairement (français ou anglais), sinon celle du compte. Dans les ingrédients, une ligne vide sépare deux groupes (ceux du gâteau, puis ceux du glaçage; les lignes vides de Recipe Keeper sont gardées), et `ou` seul sur sa ligne choisit entre le groupe qui le précède et celui qui le suit (jusqu'à la ligne vide ou au titre d'avant, et d'après) : les deux côtés sont encadrés ensemble, avec le `ou` entre eux et sans case à cocher. Après une ligne vide ou avant un titre, le choix porte sur des sections entières. Un côté que rien ne ferme (le début ou la fin de la liste) se limite à une ligne. Importer de nouveau un export de Recipe Keeper met à jour les recettes qui n'ont pas été modifiées depuis dans Popote, et laisse les autres.

Qui lit une recette : la personne qui l'a écrite, tout le monde si elle est publique, et les membres actifs que rejoignent ses partages en lecture ; qui la modifie : la personne qui l'a écrite et ceux que rejoignent ses partages en modification (modifier permet aussi de lire). Un partage nomme un groupe entier, un sous-groupe (`family` dans l'API, comme dans Potluck) ou un membre ; on ne peut nommer que ses propres groupes, et les sous-groupes et membres actifs de ces groupes (`recipe.badGroup` sinon ; un sous-groupe ou un membre disparu de Potluck est retiré). Une personne qui lit la recette ne voit que les noms des partages de ses propres groupes, et les identifiants ne vont qu'à la personne qui l'a écrite (`GET /api/share-options` liste ses groupes avec leurs sous-groupes et leurs personnes, pour les choix de partage). Quand une personne qui peut la modifier l'enregistre, ce qu'elle envoie pour la signature, la publication, les lecteurs et ceux qui peuvent la modifier est ignoré ; ceux-ci ne changent pour la personne qui l'a écrite que s'ils sont envoyés. Une recette que la personne ne peut pas voir répond 404, comme si elle n'existait pas ; une personne qui la lit sans pouvoir la modifier reçoit 403 (`recipe.cannotEdit`), et seule la personne qui l'a écrite la supprime (`recipe.ownerOnly`). Supprimer une recette garde les versions que d'autres en ont faites, sans leur lien. Une photo est servie à une adresse qui change avec elle, donc les navigateurs la gardent ; la photo d'une recette privée ou partagée n'est servie qu'à ses lecteurs.

L'accueil (`GET /api/home?filter=…`) et les listes (`GET /api/recipes?filter=…&tag=…&q=…&sort=title|recent&cursor=…`) sont filtrés, comptés et découpés en pages par le serveur (`server/lists.ts`) : un filtre vaut `all`, `mine`, `public`, `g:<groupe>` (partagées dans un de ses groupes) ou `s:<sous-groupe>` (partagées avec un de ses sous-groupes), et s'en tient toujours à ce que la personne peut lire. Les catégories viennent de `recipe_tags` (`migrations/0005_tags.sql`), une rangée indexée par étiquette, tenue à jour avec `recipes.tags` par des déclencheurs ; la photo d'une catégorie est celle de sa recette modifiée le plus récemment qui en a une. Une page de liste contient 48 recettes (100 au plus) et la suivante commence après la dernière rangée montrée (un curseur sur la clé de tri), donc aucune page ne lit toutes les recettes.

## Des recettes en plusieurs langues

Chaque recette se lit en français et en anglais : écrite dans l'une, elle est traduite automatiquement dans l'autre. Les autres langues (les douze de l'application) ne sont traduites que si quelqu'un le demande, pour ne rien traduire pour personne. Une traduction, une fois faite, sert à tous ceux qui lisent la recette.

- **Ce que voit le lecteur** : la recette dans la langue de la page quand elle y est écrite ou traduite ; sinon dans la première de ses **langues de lecture** où elle l'est (« Mes langues de lecture », sur la page du compte : les langues lues en plus de celle de la page) ; sinon l'original, avec « Cette recette est écrite en … · Traduire en … ». Un lecteur francophone ou anglophone a toujours sa langue : si elle n'est pas encore faite, elle passe en tête de la file et la page l'affiche dès qu'elle est prête.
- **Indiquée** : « Traduite automatiquement · Voir l'original », ou « Révisée » pour une traduction corrigée par quelqu'un. Les autres versions sont à un clic, et « Traduire en… » propose les langues où elle n'est pas encore, à toute personne connectée qui la lit.
- **Seul le texte est traduit** : le titre, le résumé, le rendement, les notes, les étapes, et les noms et lignes de texte des ingrédients. Une ligne mesurée garde sa quantité et son unité (`{ q, u, t, p }`, `t` et `p` traduits), et son unité s'écrit dans la langue de la traduction à partir des catalogues (`shared/units.ts`) : les portions s'ajustent pareil. Les titres de section gardent leur deux-points, et « ou » entre deux choix devient le mot de la langue.
- **Corriger une traduction** (`#tr=<recette>&l=<langue>`) : ceux qui peuvent modifier la recette (sa propriétaire et ses éditeurs) la corrigent texte par texte, à côté de l'original ; elle devient « Révisée ». Un lecteur ne le peut pas (`403`).
- **Quand la recette change** : ses traductions automatiques sont refaites ; une traduction corrigée est gardée et marquée « à revoir », jamais remplacée par un modèle. Un changement de quantité seul ne change rien : les quantités et les unités viennent de la recette à l'affichage.
- **La recherche et les listes** trouvent une recette par son titre et ses ingrédients traduits, et montrent le titre dans la langue du lecteur (triées selon lui).
- **« Traduire toutes mes recettes »**, sur la page du compte, met ses propres recettes en file, après ce que les gens sont en train de lire.
- **Les catégories** (étiquettes) s'affichent aussi dans la langue du lecteur : une recette garde ses étiquettes telles qu'écrites (« desserts », « pains »), et `tag_labels` (`migrations/0007_tag_labels.sql`, `server/tags.ts`) donne le nom de chacune dans d'autres langues (« breads »). La page les charge une fois (`GET /api/tags`, un visiteur n'ayant que celles des recettes publiques) et montre le nom d'une étiquette, sinon l'étiquette ; les filtres et les compteurs vont toujours par l'étiquette. Un nom tapé dans l'éditeur est enregistré comme son étiquette, pour qu'une catégorie ne se divise pas selon la langue ; tout autre texte est une nouvelle étiquette. Une étiquette sans son nom français ou anglais le reçoit du modèle quand la file se vide, dans le budget du jour. La recherche trouve une recette par les noms de ses catégories.

Comment ça marche (`server/translate.ts`, `shared/translation.ts`, `migrations/0006_translations.sql`) :

- `recipe_translations` garde une ligne par recette et par langue : le texte traduit, `origin` (`machine` ou `human`), `review`, `source_hash` (l'empreinte du texte d'où elle vient : une autre empreinte veut dire que la recette a changé depuis), le `model` et les dates. `recipes.lang` était vide pour les plus vieilles recettes : le serveur le remplit la première fois qu'on en lit une (la langue de son texte, sinon le français), et le script de rattrapage le fait pour toutes.
- `translation_requests` est la file : recette, langue, qui l'a demandée, `priority` (0 quelqu'un la lit, 1 la version française ou anglaise automatique, 2 un lot), `status` (en attente, en cours, faite, échouée après 3 essais) et les dates. Une seule demande ouverte par recette et langue ; la redemander ne fait qu'en monter la priorité.
- **Workers AI** traduit (la liaison `AI`, le modèle `@cf/google/gemma-4-26b-a4b-it` par défaut, `TRANSLATE_MODEL` pour en changer) : les textes de la recette partent en une liste JSON et reviennent dans l'ordre ; une réponse qui ne correspond pas (un autre nombre, un texte vide) est refusée et réessayée.
- **Le budget du jour** (`translation_budget`) : chaque appel réserve ses neurones estimés pour la journée (UTC) avant de partir, puis sa consommation réelle remplace l'estimation. Passé le plafond (`TRANSLATE_DAILY_NEURONS`, 2 000 des 10 000 gratuits par défaut, pour un usage modeste, jamais plus de 10 000), plus rien n'est traduit avant le lendemain, et la page dit « reprend demain ». Une recette coûte environ 12 neurones avec Gemma 4 : environ 170 traductions par jour tiennent sous le plafond par défaut.
- **La file se vide au fil des visites** : après l'affichage d'une recette, de la page d'accueil, l'enregistrement d'une recette ou une demande de traduction, une traduction est faite dans le `waitUntil` de la requête, la plus urgente d'abord. Pages n'a pas de cron : un lot, ou ce qui attend le budget du lendemain, attend des visites. `workers/translate-cron/` est un petit Worker facultatif qui traite quelques demandes une fois l'heure, avec le même code et le même budget (déploiement : son `wrangler.example.toml`). Avec l'achalandage d'une famille, un lot de quelques centaines de recettes prend quelques jours par les seules visites, un jour ou deux avec le Worker.
- En local (`DEV=1`), un faux modèle traduit (« [en] Tarte au sucre »), sauf si `TRANSLATE_LIVE=1` demande Workers AI (les neurones du compte) ; dans les deux cas, la liaison `[ai]` demande `wrangler login`.

### Le choix du modèle

Un premier coup d'œil à deux modèles de Workers AI, sur un échantillon de 10 recettes de la famille (du français vers l'anglais), décembre 2026. Le modèle est un réglage (`TRANSLATE_MODEL`) : les petits modèles seront essayés plus à fond plus tard, et ce choix pourra changer.

| | Gemma 4 26B (`@cf/google/gemma-4-26b-a4b-it`) | Llama 3.3 70B (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) |
|---|---|---|
| Réponses valides | 10/10 | 10/10 |
| Neurones par recette | environ 12 | environ 62 |
| Recettes par jour sous le plafond par défaut (2 000 neurones) | environ 170 | environ 30 |
| Au-delà du quota gratuit | environ 0,00013 $ par recette | environ 0,0007 $ par recette |
| Temps | environ 7 s | environ 3,5 s |
| Qualité | naturelle, garde les termes québécois (35% cream, packed brown sugar) | plus littérale (« Cream Sugar », « flours », « in dice ») |

Gemma 4 réfléchit avant de répondre, sauf si on le lui défend : on l'appelle avec `enable_thinking: false` et une sortie JSON, sinon une traduction prend des minutes et environ 220 neurones. Son invite donne le nombre de textes ; sans lui, une réponse sur 10 était décalée (refusée, pas gardée).

## Traduire les recettes existantes

Un rattrapage, fait une fois, donne à chaque recette existante sa version française ou anglaise, traduite hors de Workers AI (un modèle Claude léger, en local) pour ne pas entamer le quota du jour. `scripts/translations.ts` :

```bash
node scripts/translations.ts export --remote --out export/translate          # une tâche par recette et langue manquante
node scripts/translations.ts report --in export/translate --label haiku      # une fois les traductions faites
node scripts/translations.ts apply  --remote --in export/translate --label haiku          # écrit seulement le SQL
node scripts/translations.ts apply  --remote --in export/translate --label haiku --yes    # écrit dans la base
```

Chaque tâche (`<id>.<langue>.job.json`) contient les textes de la recette et leur empreinte ; une traduction est `<id>.<langue>.<étiquette>.out.json` (`{"t": [...]}`, un texte par texte de la tâche). Le rapport met chaque texte à côté de sa traduction et liste les noms d'ingrédients qui commencent encore par une unité que l'application n'a pas reconnue (« t. de farine » : corrigez la recette, aucune traduction ne peut bien faire). `apply` ne remplace jamais une traduction déjà là ; une recette changée depuis sa tâche se voit à son empreinte, et l'application la retraduit. `compare --models a,b` passe plutôt les tâches à des modèles de Workers AI, pour le tableau ci-dessus. Tout va dans `export/` (ignoré par git) : ce sont les recettes de la famille, ne les versionnez jamais.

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

Ouvrez ensuite http://localhost:8790 et inscrivez-vous avec n'importe quelle adresse : avec `DEV=1` et sans clé d'envoi enregistrée, aucun courriel ne part et le code s'affiche sur la page. `npm run dev:account` crée plutôt un compte local tout prêt (`cook@example.test`, avec un groupe, « Famille Test », qu’il gère : son menu de compte offre « Gérer le groupe ») et indique le témoin à poser dans la console du navigateur pour l'utiliser (ou connectez-vous avec son adresse). `npm run dev` assemble l'interface une fois au démarrage ; pour la réassembler à chaque changement dans `src/ui/`, lancez aussi `npm run build:ui -- --watch` dans un autre terminal.

## Tests

```bash
npm test
npm run typecheck
```

- `test/quantity.test.ts` vérifie l'ajustement : nombres entiers, décimales avec point ou virgule, fractions, intervalles, lignes sans quantité.
- `test/extract.test.ts` vérifie l'import : recettes dans un `@graph`, sections d'étapes, durées, images, pages brisées.
- `test/i18n.test.ts` vérifie les langues : `checkCatalogs` (descaps-common) ne trouve rien de manquant, de trop ou d'invalide, chaque message se formate dans chaque langue, et l'application s'appelle Popote en français et Pie ailleurs.
- `test/recipekeeper.test.ts` et `test/unzip.test.ts` vérifient l'import d'un export Recipe Keeper : ses recettes (sections, étapes numérotées, sources, étiquettes fusionnées, photos) et la lecture d'un zip.
- `test/api.test.mjs` démarre l'application sur des bases locales jetables (les migrations de Popote et le vrai schéma de la base partagée) en essai local (`DEV=1`, les codes rendus au lieu d'être envoyés ; `OFFLINE=1`, les nouveaux mots de passe ne sont pas vérifiés contre les fuites connues, donc sans réseau), et s'en sert comme un navigateur : qui voit une recette privée, partagée avec un groupe, un sous-groupe ou une personne, ou publique, les catégories et filtres de l'accueil et les pages des listes, les changements de membres dans Potluck qui comptent, ce que peuvent et ne peuvent pas faire ceux qui modifient, le partage avec ses seuls groupes, les variantes, les photos, la suppression, la langue du compte ; et les comptes partagés : une personne qui n'a jamais utilisé Potluck s'inscrit dans Popote par code et écrit une recette, la connexion par mot de passe (plus de code une fois qu'il est choisi), une réinitialisation qui ne connecte jamais, « Mon compte » par `/api/account` (401 sans session, la vue de la page, l'ajout et la confirmation d'une adresse, les règles du mot de passe, une route qui n'est pas la sienne), les images du compte (ajoutées, dans la session comme la barre du haut de Popote la montre, servies sans session, le choix propre à Popote), « Me déconnecter de tous mes appareils », l'appartenance seulement par une adresse confirmée d'un membre actif, « Gérer le groupe » par `/api/groups/<id>/manage` (les groupes qu'on gère dans la session ; un gestionnaire change le groupe, un membre le lit seulement, un étranger est refusé), et la déconnexion (la session effacée, le témoin retiré pour descaps.ca et pour l'hôte, puis un autre compte se connecte) et les recettes en plusieurs langues (un lecteur anglophone qui a la version anglaise, indiquée, l'original à un clic ; la recherche dans les traductions ; « Traduire en… » pour les lecteurs seulement, faite une fois et lue par tous ; les langues de lecture ; corriger une traduction, seulement pour ceux qui peuvent modifier la recette, « Révisée » puis « à revoir » après un changement ; le budget du jour qui dit « reprend demain » puis reprend ; « Traduire toutes mes recettes »).
- `test/translation.test.ts` vérifie ce qui se traduit dans une recette et comment c'est remis en place (quantités et unités gardées, titres de section, « ou »), le refus d'une réponse de modèle qui ne correspond pas, une traduction qui prend les quantités actuelles de la recette, quand une traduction est périmée (son empreinte : le texte et la langue, pas les quantités), et quelle version voit un lecteur (sa langue, ses langues de lecture, l'original, « Voir l'original »).
- `test/translate.test.ts` fait tourner la file et le budget sur les migrations de Popote dans SQLite (`node:sqlite`, derrière une petite imitation de D1) avec un faux modèle : une nouvelle recette qui met son autre langue en file, la langue d'une vieille recette devinée, l'ordre de la file (priorité, puis ancienneté ; une demande bloquée reprise), le budget qui s'arrête au plafond (une demande attend telle quelle, rien n'est dépensé), la consommation réelle qui remplace l'estimation, une traduction automatique refaite après un changement alors qu'une traduction humaine est marquée à revoir et jamais remplacée, une réponse fautive abandonnée après 3 essais.
- `test/migrations.test.ts` applique les migrations de Popote dans l'ordre sur une base SQLite vide (`node:sqlite`) : les groupes avec qui les recettes étaient partagées deviennent des partages en lecture avec le groupe entier.
- `test/pwa.test.mjs` vérifie l'app installable : la taille des icônes, un manifeste par langue au build, et le service worker lancé contre un faux réseau : aucune réponse de `/api` (avec un témoin de session, même avec des en-têtes qui permettent le cache, GET ou non, navigation ou non) n'est jamais gardée ni servie par le worker.
- `test/pwa-lang.test.ts` vérifie le nom de l'app installée selon la langue : le manifeste et la page disent « Popote » pour un témoin ou un navigateur en français, « Pie » autrement ; le manifeste est privé et revalidé, et la page revalidée mais jamais privée, puisque le service worker la garde comme coquille de l'app (une page privée empêcherait l'app installée de se mettre à jour).
- `npm run typecheck` vérifie l'API (`tsconfig.json`), les tests (`test/tsconfig.json`) et l'interface (`src/ui/tsconfig.json`).

Les tests roulent aussi sur GitHub pour chaque PR.

## Importer un export Recipe Keeper

Dans l'application : « Importer de Recipe Keeper », dans la page Recettes (`#import`). Ou en ligne de commande, pour un compte trouvé par son courriel dans la base partagée :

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

### Passer à descaps-common 1.5.0

Avec descaps-common 1.5.0, « Mon compte » demande la migration `0003-account-center.sql` de descaps-common sur la base partagée (celle de Potluck), lancée depuis Potluck. Ensuite, déployer Potluck, Pigeon et Popote l'un juste après l'autre : un mot de passe choisi dans une application en 1.5.0 est poivré, et une application encore en 1.4.x le refuserait. Les photos des membres de Potluck peuvent ensuite être copiées dans les images des comptes (`scripts/avatars-to-accounts.sql` de descaps-common, lancé depuis Potluck).

### Déployer : « Gérer le groupe » (descaps-common 1.7.0)

Aucune migration : l'écran utilise les tables de la base partagée telles quelles. Il faut d'abord étiqueter descaps-common v1.7.0 ; ensuite, rafraîchir `package-lock.json` (`npm install`) et déployer (`npm run deploy`). Les applications (Potluck, Pigeon, Popote) peuvent être déployées dans n'importe quel ordre.

### Déployer : les recettes en plusieurs langues

1. Appliquer la migration 0006 (`npm run db:remote`) : elle ne fait qu'ajouter des tables.
2. Lier Workers AI : le bloc `[ai]` de `wrangler.example.toml` dans votre `wrangler.toml`.
3. Déployer (`npm run deploy`). Les versions française et anglaise des recettes écrites à partir de là se font au fil des visites.
4. Les recettes existantes : le rattrapage plus haut, écrit seulement après relecture de son rapport.
5. Facultatif : le Worker planifié (`workers/translate-cron/`), pour vider la file sans visites.

## Contribuer

Faites une copie (fork), une branche, puis ouvrez une PR. Avant de l'envoyer, `npm test` et `npm run typecheck` doivent passer. N'ajoutez jamais de vraies données (noms, recettes d'une famille, courriels) au dépôt, même pas dans les tests : `test/` n'utilise que des données inventées. Un nouveau texte reçoit une clé dans chaque catalogue de son côté (`locales/server/` ou `locales/ui/`), le français d'abord ; `npm test` dit ce qui manque.
