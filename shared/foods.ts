// What a cup of the usual foods weighs, to show a weight in cups and spoons or a cup in grams (shared/measures.ts), and
// how an ingredient's name is matched to one of them, in French and English.
//
// Source: Health Canada, Canadian Nutrient File (Fichier canadien sur les éléments nutritifs), its « serving size »
// measures, read in December 2026: https://health-infobase.canada.ca/nutrition/canadian-nutrient-file/. Contains
// information licensed under the Open Government Licence – Canada
// (https://open.canada.ca/en/open-government-licence-canada). They are already for 250 ml (not a cup of
// 237 or 240 ml), or for 125, 100, 15 or 5 ml, then multiplied to 250. `cnf` is the food's code there. Grams are rounded
// to the unit. A food it does not measure by the cup comes from USDA FoodData Central (`usda`, its FDC id), whose cup is
// 236.6 ml. A food without a source stays out of the table.
//
// Never a guess: every word of the name must be known, either in the food's name or as a word that changes nothing
// (« fondu », « bio »). « Farine d'amande » is not « farine », « farine sans gluten » is nothing. Left out on purpose,
// since they name two things: « sucre en poudre » (icing sugar in Québec, fine sugar in France), « levure » (yeast or
// baking powder), « raisins » in French (fresh or dried), fresh yeast, coarse salt, milk powder.
import type { Lang } from 'descaps-common';

export interface Food {
  /** Its code in the Canadian Nutrient File, or null when it comes from `usda`. */
  cnf: number | null;
  /** Its FDC id in USDA FoodData Central, for a food the Canadian file does not measure by the cup. */
  usda?: number;
  /** Grams in 250 ml. */
  g: number;
  /** Its names in French and in English, « | » between them; « {a,b} » is a choice of words. The words' order does not matter. */
  fr: string;
  en: string;
  /** Words that may come with it and change nothing, in both languages. */
  also?: string;
  /** Words that make it something else, although they change nothing to other foods. */
  not?: string;
  /** Poured: measured in ml, not weighed, in metric. */
  ml?: true;
}
const f = (cnf: number | null, g: number, fr: string, en: string, more: Omit<Food, 'cnf' | 'g' | 'fr' | 'en'> = {}): Food => ({
  cnf,
  g,
  fr,
  en,
  ...more,
});

const SIZES = 'petit petite gros grosse grand grande moyen moyenne small medium large baby pele pelee peeled';
const NUTS =
  'grille grillee roti rotie nature naturel sale salee toasted roasted raw cru crue salted unsalted blanchie mondee emondee blanched';
const BERRY = 'surgele surgelee congele congelee frozen equeute equeutee hulled mur mure ripe sauvage wild';
const CHEESE =
  'fort doux vieux vieilli extra marbre orange blanc jaune leger allege sharp mild old aged white yellow light ecreme partiellement skim part';
const GRATED = '{rape,rapee,shredded,grated}';
export const FOODS: Food[] = [
  // Flours and starches
  f(4501, 132, 'farine', 'flour', {
    also: 'tout toute tous usage usages ble froment blanc blanche blanchi blanchie non ordinaire patissiere type t45 t55 t65 fluide all purpose white plain wheat bleached unbleached enriched enrichie',
  }),
  f(4444, 132, 'farine {levante,fermentante} | farine levure incorporee | farine auto levante', 'self {rising,raising} flour', {
    also: 'auto',
  }),
  f(
    4500,
    127,
    'farine {complete,integrale} | farine {ble,grain} entier',
    'whole {wheat,meal,grain} flour | wholemeal flour | wholewheat flour',
    {
      also: 'ble wheat',
    },
  ),
  f(4445, 145, 'farine pain | farine boulangerie', 'bread flour', { also: 'ble blanche white strong' }),
  f(4446, 145, 'farine patisserie | farine gateau', '{cake,pastry} flour | cake pastry flour', { also: 'ble blanche' }),
  f(4488, 127, 'farine sarrasin', 'buckwheat flour'),
  f(4430, 108, 'farine seigle', 'rye flour'),
  f(4873, 171, 'farine malt orge | farine orge maltee', '{malted,malt} barley flour'),
  f(4872, 156, 'farine orge', 'barley flour'),
  f(4429, 167, 'farine riz', 'rice flour', { also: 'blanc white complet brown' }),
  f(4417, 124, 'farine mais', 'corn flour'),
  f(4886, 97, 'farine pois chiche', '{chickpea,besan,gram} flour'),
  f(3322, 90, 'farine soja', 'soy flour'),
  f(2534, 101, '{poudre,farine} amande | amande {moulue,poudre}', 'almond {flour,meal} | ground almond', { also: NUTS }),
  f(4419, 135, 'fecule mais | amidon mais | maizena', 'cornstarch | corn starch'),
  // Sugars
  f(4318, 211, 'sucre', 'sugar', {
    also: 'blanc blanche granule cristal cristallise semoule canne superfin white granulated caster cane superfine',
  }),
  f(4319, 127, 'sucre {glace,glacer,impalpable}', '{icing,powdered,confectioner} sugar', { also: 'poudre' }),
  f(4317, 233, 'cassonade | sucre {brun,roux} | vergeoise', 'brown sugar', {
    also: 'pale dore doree fonce foncee blond blonde brune light dark golden',
  }),
  // Butter and fats
  f(118, 240, 'beurre', 'butter', { also: 'sale doux demi sel non sans salted unsalted sweet margarine clarifie' }),
  f(null, 240, 'margarine', 'margarine', { usda: 171435, also: 'sale doux sel non sans salted unsalted' }),
  f(5316, 217, 'shortening | graisse vegetale', 'shortening', { also: 'vegetable vegetal' }),
  f(420, 230, 'huile {coco,coprah}', 'coconut oil', { also: 'vierge extra virgin' }),
  f(422, 228, 'huile', 'oil', {
    ml: true,
    also: 'olive canola colza tournesol mais arachide sesame noix noisette pepin raisin avocat vegetale vegetal vierge extra neutre friture cuisson sunflower corn peanut walnut hazelnut grape grapeseed seed avocado vegetable virgin neutral cooking',
  }),
  // Dairy and other liquids
  f(2933, 250, 'eau', 'water', { ml: true, also: 'bouillante glacee boiling ice iced robinet filtree' }),
  f(113, 258, 'lait', 'milk', { ml: true, also: 'entier ecreme demi partiellement vache homogeneise whole skim skimmed semi lowfat' }),
  f(124, 259, 'babeurre | lait beurre | lait {fermente,ribot}', 'buttermilk', { ml: true }),
  f(140, 266, 'lait evapore | lait concentre non sucre', 'evaporated milk', { ml: true }),
  f(68, 323, 'lait condense sucre | lait condense | lait concentre sucre', 'sweetened condensed milk | condensed milk'),
  f(2565, 239, 'lait coco', 'coconut milk', { ml: true }),
  f(7225, 254, '{lait,boisson} {amande,soja,avoine}', '{almond,soy,oat} {milk,beverage}', { ml: true, also: 'unsweetened' }),
  f(138, 252, 'creme', 'cream', {
    ml: true,
    also: 'liquide fleurette entiere entier fouetter champetre table cuisson heavy whipping light single double',
  }),
  f(139, 243, 'creme {fraiche,epaisse,sure,aigre,acidulee} | creme fraiche epaisse', 'sour cream | creme fraiche', {
    also: 'legere light',
  }),
  f(6961, 265, 'yogourt | yaourt | yoghourt | yogourt grec | yaourt grec', 'yogurt | yoghurt | greek yogurt', {
    also: 'nature grecque vanille balkan mediterraneen brasse entier maigre leger vanilla whole lowfat',
  }),
  f(28, 245, 'fromage creme', 'cream cheese', { also: 'philadelphia leger light brique block' }),
  f(43, 262, 'ricotta', 'ricotta', { also: 'fromage cheese' }),
  f(120, 239, 'cottage', 'cottage cheese', { also: 'fromage' }),
  f(931, 257, 'bouillon {poulet,volaille,boeuf,legume} | bouillon', '{chicken,beef,vegetable} {broth,stock} | broth', {
    ml: true,
    not: 'cube',
  }),
  f(1619, 262, 'jus {orange,pomme,ananas}', '{orange,apple,pineapple} juice', { ml: true, also: 'presse squeezed freshly' }),
  f(1589, 258, 'jus {citron,lime}', '{lemon,lime} juice', { ml: true, also: 'vert presse squeezed freshly' }),
  f(14, 254, 'vinaigre', 'vinegar', { ml: true, also: 'blanc cidre vin rouge riz balsamique white cider apple wine red rice balsamic' }),
  f(3403, 269, 'sauce {soja,soya}', 'soy sauce', { ml: true }),
  // Honey, syrups and spreads
  f(4294, 358, 'miel', 'honey', { also: 'liquide cremeux clair fleur trefle liquid clover creamed' }),
  f(4326, 333, 'sirop erable', 'maple syrup', { ml: true, also: 'veritable ambre dore amber golden' }),
  f(4323, 347, 'sirop mais', 'corn syrup', { also: 'blanc clair fonce light dark' }),
  f(4299, 356, 'melasse', 'molasses', { also: 'fantaisie fancy' }),
  f(4295, 338, 'confiture', 'jam', {
    also: 'fraise framboise abricot bleuet myrtille cerise peche prune mure figue strawberry raspberry apricot blueberry cherry peach plum blackberry fig',
  }),
  f(4298, 338, 'marmelade', 'marmalade', { also: 'orange' }),
  f(3414, 273, 'beurre {arachide,cacahuete,cacahouete}', 'peanut butter', {
    also: 'cremeux croquant naturel smooth crunchy creamy natural',
  }),
  f(2605, 264, '{beurre,puree} amande', 'almond butter'),
  f(2608, 254, 'tahini | tahin | tahine | {beurre,puree} sesame', 'tahini', { also: 'pate paste' }),
  f(531, 233, 'mayonnaise', 'mayonnaise | mayo'),
  f(2494, 254, 'ketchup', 'ketchup'),
  f(4970, 263, 'moutarde jaune', 'yellow mustard'),
  f(2258, 291, '{pate,concentre} tomate', 'tomato paste'),
  f(2259, 264, '{puree,coulis} tomate', 'tomato puree', { ml: true }),
  f(5557, 258, 'sauce tomate', 'tomato sauce', { ml: true }),
  f(1700, 258, 'compote pomme', 'applesauce | apple sauce', { also: 'non sucree unsweetened' }),
  f(2192, 259, 'puree {citrouille,potiron}', 'pumpkin puree | canned pumpkin', { also: 'canned' }),
  // Baking
  f(4223, 91, 'cacao | poudre cacao | cacao non sucre', 'cocoa | cocoa powder', {
    also: 'poudre amer alcalinise hollandais unsweetened dutch process processed',
  }),
  f(4148, 178, '{pepite,brisure,grain} chocolat', 'chocolate chip', {
    also: 'noir lait blanc mi amer sucre semi mini pur dark milk white sweet semisweet bittersweet',
  }),
  f(4002, 235, 'poudre {pate,lever} | levure chimique', 'baking powder', { also: 'double action acting' }),
  f(4005, 235, 'bicarbonate | soda pate | bicarbonate {soude,sodium}', 'baking soda | bicarbonate soda', { also: 'alimentaire' }),
  f(4006, 155, 'creme tartre', 'cream tartar'),
  f(214, 309, 'sel', 'salt', { also: 'table' }),
  f(4008, 205, 'levure {seche,instantanee,deshydratee} | levure boulanger {seche,instantanee,deshydratee}', '{dry,instant} yeast', {
    also: 'active rapide seche rapid quick rise boulangerie dry',
    not: 'frais fraiche fresh',
  }),
  f(178, 115, 'cannelle moulue | cannelle', 'ground cinnamon | cinnamon', { also: 'poudre', not: 'morceau piece' }),
  f(4183, 53, 'mini guimauve | mini marshmallow', 'mini marshmallow | miniature marshmallow'),
  f(4069, 114, 'chapelure', 'breadcrumb | bread crumb', { also: 'nature seche dry', not: 'frais fraiche fresh' }),
  f(3826, 89, '{chapelure,miette} {graham,biscuit graham}', 'graham crumb | graham cracker crumb', { also: 'biscuit wafer' }),
  f(2559, 96, 'noix coco rapee | coco rapee', '{shredded,desiccated} coconut', { also: 'non sucree sechee unsweetened dried dry' }),
  // Oats, cereals, rice, pasta
  f(1443, 100, 'flocon avoine | gruau | avoine', 'oat | rolled oat | oatmeal', { also: 'rapide cuisson minute quick cooking' }),
  f(1462, 111, 'gros flocon avoine', 'large flake oat | old fashioned oat', { also: 'rolled' }),
  f(4493, 99, 'son avoine', 'oat bran'),
  f(4442, 61, 'son ble', 'wheat bran'),
  f(4443, 122, 'germe ble', 'wheat germ'),
  f(1242, 30, 'corn flakes | flocon mais', 'corn flakes'),
  f(1265, 29, 'rice krispies | riz souffle', 'rice krispies | crisped rice'),
  f(4471, 196, 'riz', 'rice', { also: 'blanc long grain basmati jasmin etuve parfume thai white jasmine parboiled cru uncooked' }),
  f(4476, 211, 'riz {arborio,carnaroli,rond,risotto,sushi}', '{arborio,carnaroli,sushi,risotto} rice | short grain rice', {
    also: 'blanc court grain white italien',
  }),
  f(4496, 196, 'riz {brun,complet,integral}', 'brown rice', { also: 'long grain basmati' }),
  f(4449, 169, 'riz sauvage', 'wild rice'),
  f(4523, 167, 'riz cuit', 'cooked rice', { also: 'blanc long grain basmati jasmin white' }),
  f(4506, 111, 'macaroni | coquillette', 'macaroni', { also: 'pate coude elbow dry sec' }),
  f(4510, 89, 'fusilli | rotini', 'fusilli | rotini', { also: 'pate pasta dry sec' }),
  f(4512, 40, 'nouille oeuf', 'egg noodle', { also: 'dry seche' }),
  f(4478, 177, 'semoule', 'semolina', { also: 'ble dur fine moyenne durum wheat flour' }),
  f(4470, 168, 'semoule mais | polenta', 'cornmeal | corn meal | polenta', { also: 'jaune yellow' }),
  f(4420, 183, 'couscous', 'couscous', { also: 'moyen dry sec' }),
  f(4414, 148, 'boulgour | boulghour | bulgur', 'bulgur', { also: 'wheat' }),
  f(4495, 180, 'quinoa', 'quinoa', { also: 'blanc rouge white red' }),
  f(4411, 211, 'orge {perle,monde}', '{pearl,pearled} barley'),
  f(4491, 211, 'millet', 'millet'),
  f(4433, 161, 'perle tapioca', 'pearl tapioca | tapioca pearl'),
  // Dried legumes
  f(3392, 203, 'lentille', 'lentil', {
    also: 'verte rouge corail rose brune blonde noire puy beluga seche green red brown black dry dried',
  }),
  f(3393, 209, 'lentille cuite', 'cooked lentil', { also: 'verte brune green brown' }),
  f(3394, 208, 'pois casse', 'split pea', { also: 'vert jaune green yellow dry dried' }),
  f(3389, 211, 'pois chiche sec', '{dry,dried} chickpea'),
  f(3390, 173, 'pois chiche cuit', 'cooked chickpea'),
  f(7060, 164, 'pois chiche egoutte', 'drained chickpea', { also: 'boite conserve rince canned rinsed' }),
  f(3385, 213, 'haricot blanc sec', '{dry,dried} {white,navy} bean'),
  f(3376, 205, 'haricot noir sec', '{dry,dried} black bean'),
  f(6367, 194, 'haricot rouge sec', '{dry,dried} kidney bean', { also: 'red' }),
  // Nuts and seeds
  f(2534, 150, 'amande', 'almond', { also: `${NUTS} entiere whole` }),
  f(2534, 114, 'amande {baton,batonnet,allumette}', 'slivered almond', { also: NUTS }),
  f(2534, 101, 'amande {effilee,tranchee,tranche}', '{sliced,flaked} almond', { also: NUTS }),
  f(2590, 106, 'noix | noix grenoble | cerneau noix', 'walnut | walnut half', { also: `${NUTS} cerneau grenoble demie halves` }),
  f(2590, 124, 'noix {hachee,concassee} | morceau noix', 'chopped walnut | walnut piece', { also: `${NUTS} grenoble cerneau` }),
  f(2590, 85, 'noix {moulue,poudre} | noix grenoble moulue', 'ground walnut', { also: `${NUTS} grenoble` }),
  f(2582, 105, 'pacane | noix pecan | noix pacane', 'pecan | pecan half', { also: `${NUTS} demie entiere whole halves` }),
  f(2582, 115, 'pacane {hachee,concassee} | noix {pecan,pacane} {hachee,concassee}', 'chopped pecan', { also: NUTS }),
  f(2567, 143, 'noisette', 'hazelnut', { also: `${NUTS} entiere whole` }),
  f(2567, 122, 'noisette {hachee,concassee}', 'chopped hazelnut', { also: NUTS }),
  f(2567, 79, 'noisette {moulue,poudre}', 'ground hazelnut | hazelnut {flour,meal}', { also: NUTS }),
  f(2546, 145, 'noix cajou | cajou', 'cashew', { also: `${NUTS} nut entiere whole` }),
  f(2575, 142, 'noix macadamia', 'macadamia | macadamia nut', { also: NUTS }),
  f(2644, 130, 'pistache', 'pistachio', { also: `${NUTS} decortiquee shelled` }),
  f(3396, 154, 'arachide | cacahuete | cacahouete', 'peanut', { also: `${NUTS} seche dry` }),
  f(2586, 143, 'pignon | pignon pin', 'pine nut', { also: NUTS }),
  f(2521, 159, 'sesame | graine sesame', 'sesame seed', { also: `${NUTS} blanc noir white black` }),
  f(201, 145, 'graine pavot | pavot', 'poppy seed'),
  f(2511, 180, 'chia | graine chia', 'chia | chia seed'),
  f(4528, 178, 'graine lin', 'flax seed | flaxseed', { also: 'entiere dore whole golden' }),
  f(4528, 118, 'graine lin moulue | lin moulu', 'ground flax | ground flaxseed | ground flax seed'),
  f(2526, 148, 'graine tournesol', 'sunflower seed', { also: `${NUTS} decortiquee shelled hulled` }),
  f(2516, 146, 'graine {citrouille,courge}', 'pumpkin seed', { also: `${NUTS} decortiquee shelled hulled` }),
  // Dried fruit
  f(1745, 153, 'raisin {sec,sultana}', 'raisin | sultana', { also: 'blond dore golden seedless epepine sec' }),
  f(1542, 152, 'raisin corinthe', 'dried currant', { also: 'sec' }),
  f(5390, 128, 'canneberge {sechee,seche} | cranberry seche', 'dried cranberry', { also: 'sucree sweetened' }),
  f(7209, 169, 'bleuet {seche,sec}', 'dried blueberry'),
  f(1710, 155, 'datte hachee', 'chopped date', { also: 'denoyautee pitted seche dried' }),
  f(1742, 184, 'pruneau', 'prune', { also: 'denoyaute pitted' }),
  f(1507, 137, 'abricot {sec,seche}', 'dried apricot'),
  f(1549, 157, 'figue {seche,sechee}', 'dried fig'),
  // Grated and soft cheeses; in a piece, cheese stays by weight
  f(119, 119, `fromage ${GRATED} | cheddar ${GRATED}`, `${GRATED} cheese | ${GRATED} cheddar`, { also: `${CHEESE} fromage cheese` }),
  f(110, 118, `mozzarella ${GRATED}`, `${GRATED} mozzarella`, { also: `${CHEESE} fromage cheese` }),
  f(32, 114, `{gruyere,emmental,emmenthal,suisse,comte} ${GRATED}`, `${GRATED} {swiss,gruyere,emmental}`, {
    also: `${CHEESE} fromage cheese`,
  }),
  f(39, 106, `{parmesan,romano,pecorino,parmigiano} ${GRATED}`, `${GRATED} {parmesan,romano,pecorino}`, {
    also: 'fromage cheese reggiano freshly',
  }),
  f(108, 159, 'feta {emiettee,emiette}', 'crumbled feta', { also: 'fromage cheese' }),
  // Berries, and vegetables once cut (whole ones are bought by weight or by the piece)
  f(1749, 152, 'fraise', 'strawberry', { also: `${BERRY} entiere whole` }),
  f(1749, 175, 'fraise {tranchee,tranche}', 'sliced strawberry', { also: BERRY }),
  f(1705, 153, 'bleuet | myrtille', 'blueberry', { also: BERRY }),
  f(1747, 130, 'framboise', 'raspberry', { also: BERRY }),
  f(1515, 152, 'mure', 'blackberry', { also: BERRY }),
  f(1538, 100, 'canneberge', 'cranberry', { also: `${BERRY} entiere whole` }),
  f(1531, 163, 'cerise denoyautee', 'pitted cherry', { also: `${BERRY} douce sweet` }),
  f(2409, 153, '{petit,} pois', '{green,} pea', { also: 'vert ecosse surgele congele frozen' }),
  f(2388, 163, 'mais grain', 'corn kernel', { also: 'surgele congele frozen' }),
  f(2401, 169, 'oignon {hache,cube}', '{chopped,diced} onion', { also: `${SIZES} jaune rouge blanc yellow red white` }),
  f(2401, 122, 'oignon {emince,tranche}', 'sliced onion', { also: `${SIZES} jaune rouge blanc yellow red white` }),
  f(2144, 106, 'oignon vert hache', 'chopped {green onion,scallion}', { also: SIZES }),
  f(2380, 116, 'carotte rapee', '{grated,shredded} carrot', { also: SIZES }),
  f(2380, 135, 'carotte {hachee,cube}', '{chopped,diced} carrot', { also: SIZES }),
  f(2380, 129, 'carotte {tranchee,tranche,rondelle}', 'sliced carrot', { also: SIZES }),
  f(2386, 127, 'celeri {hache,cube}', '{chopped,diced} celery', { also: 'branche' }),
  f(2361, 74, 'chou {rape,emince}', 'shredded cabbage', { also: `${SIZES} vert rouge blanc green red` }),
  f(2361, 94, 'chou hache', 'chopped cabbage', { also: `${SIZES} vert rouge blanc green red` }),
  f(2413, 157, 'poivron {hache,cube}', '{chopped,diced} {bell pepper,sweet pepper}', {
    also: `${SIZES} vert rouge jaune orange green red yellow`,
  }),
  f(2413, 97, 'poivron {tranche,emince,laniere}', 'sliced {bell pepper,sweet pepper}', {
    also: `${SIZES} vert rouge jaune orange green red yellow`,
  }),
  f(2399, 74, 'champignon {tranche,emince}', 'sliced mushroom', { also: `${SIZES} blanc paris button white` }),
  f(2225, 131, 'courgette {hachee,cube}', '{chopped,diced} zucchini', { also: SIZES }),
  f(2225, 119, 'courgette {tranchee,tranche,rondelle}', 'sliced zucchini', { also: SIZES }),
  f(2460, 190, 'tomate {hachee,cube,concassee}', '{chopped,diced} tomato', {
    also: `${SIZES} rouge mure ripe red`,
    not: 'boite conserve canned',
  }),
  f(2460, 157, 'tomate cerise', 'cherry tomato'),
  f(2396, 94, 'poireau {hache,emince,tranche}', '{chopped,sliced} leek', { also: SIZES }),
  f(5285, 159, 'pomme terre cube', 'diced potato', { also: SIZES }),
  f(2240, 141, 'patate douce cube', '{diced,cube} sweet potato', { also: SIZES }),
  f(2374, 93, 'brocoli hache', 'chopped broccoli', { also: SIZES }),
  f(2405, 63, 'persil hache', 'chopped parsley', { also: 'plat frise italien flat leaf' }),
];

/** Words that say nothing of what a cup of it weighs. */
const LINKS = 'de d du des la le les l a au aux en un une et the of an and in at to with';
const NEUTRAL =
  'bio biologique organic frais fraiche fraichement fresh freshly fin fine extra tamise tamisee sifted froid froide cold chaud chaude hot tiede warm mou molle ramolli pommade soft softened fondu fondue melted temperature ambiante piece room coupe cut cube morceau petit tasse tassee packed firmly legerement lightly finement finely grossierement coarsely roughly environ about bon bonne good qualite quality maison homemade commerce pur pure';
/** Words that change what a cup of it weighs, wherever they are in the line. */
const CHANGES =
  'cuit cuite cooked puree sec seche sechee dried dry poudre powder powdered rape rapee grated shredded hache hachee chopped tranche tranchee emince eminces sliced moulu moulue ground concasse concassee crushed fouette fouettee whipped egoutte egouttee drained emiette emiettee crumbled liquide effile effilee entier entiere whole caramelise glace glacee conserve canned vegetal vegan gluten lactose';

/** A word in lowercase without accents, the same in the singular and the plural. */
export const stem = (w: string): string => (w.length > 3 ? w.replace(/ies$/, 'y').replace(/([^s])[sx]$/, '$1') : w).replace(/ee$/, 'e');
/** A text's words: lowercase, no accents, « œ » as oe, the same in the singular and the plural. */
const words = (s: string): string[] =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/g, 'oe')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map(stem);
const setOf = (s = ''): Set<string> => new Set(words(s));
const links = setOf(LINKS),
  neutral = setOf(NEUTRAL),
  changes = setOf(CHANGES);
/** A word (see stem) that does not make it another food: « fondu », « fresh ». */
export const isNeutral = (w: string): boolean => neutral.has(w);

interface Name {
  food: Food;
  /** The words that name it, and those it may come with. */
  is: string[];
  also: Set<string>;
  not: Set<string>;
}
type Names = { names: Name[]; known: Set<string> };
/** « {a,b} c »: « a c », « b c ». */
const choices = (s: string): string[] => {
  const m = s.match(/\{([^}]*)\}/);
  return m ? m[1].split(',').flatMap(x => choices(s.replace(m[0], x))) : [s];
};
const byLang = new Map<string, Names>();
function namesOf(lang: 'fr' | 'en'): Names {
  let n = byLang.get(lang);
  if (!n) {
    const names = FOODS.flatMap(food =>
      food[lang]
        .split('|')
        .flatMap(choices)
        .map((s): Name => ({ food, is: [...new Set(words(s).filter(w => !links.has(w)))], also: setOf(food.also), not: setOf(food.not) })),
    );
    // Any word that names a food counts wherever it is: « noix, hachées » are chopped walnuts.
    n = { names, known: new Set([...changes, ...names.flatMap(x => [...x.is, ...x.not])]) };
    byLang.set(lang, n);
  }
  return n;
}

/** The food these words name, all of them explained; the most specific one. Null when none, or when two do as well. */
function named(text: string, aside: string, { names, known }: Names): Food | null {
  const has = new Set([...words(text), ...words(aside).filter(w => known.has(w))].filter(w => !links.has(w)));
  const found = names
    .filter(n => n.is.every(w => has.has(w)) && [...has].every(w => !n.not.has(w) && (n.is.includes(w) || n.also.has(w) || neutral.has(w))))
    .sort((a, b) => b.is.length - a.is.length);
  const best = found.filter(n => n.is.length === found[0].is.length);
  return best.length && best.every(n => n.food === best[0].food) ? best[0].food : null;
}

/** The food an ingredient's name is, in the language it is written in, or null when that is not certain. */
export function foodOf(name: string, lang: Lang): Food | null {
  if (lang !== 'fr' && lang !== 'en') return null;
  const all = namesOf(lang);
  const text = name
    .replace(/[’‘]/g, "'")
    .replace(/pour tout(?:e)?s? usages?/gi, 'tout usage')
    // « 35 % », « 3,25% M.G. », « 70 % de cacao » says nothing here.
    .replace(
      /\d+(?:[.,]\d+)?(?:\s*(?:-|à|to)\s*\d+(?:[.,]\d+)?)?\s*%(?:\s*(?:m\.?\s?g\.?|m\.?\s?f\.?|(?:de\s+)?(?:cacao|cocoa|mati[èe]re grasse)))?/gi,
      ' ',
    );
  let aside = '';
  const main = text
    .replace(/\([^)]*\)/g, x => {
      aside += ' ' + x;
      return ' ';
    })
    // What it is for, and what comes on top, is not what it is.
    .replace(/(?:\s(?:pour|for|plus)\s|\+).*$/i, '');
  const foods = main.split(/\s(?:et\/ou|and\/or|ou|or)\s/i).map(part => {
    const [head, ...tail] = part.split(/[,;]/);
    // « beurre mou ou fondu »: the second word is no other food.
    if (words(part).every(w => neutral.has(w) || links.has(w))) return undefined;
    return named(head, `${tail.join(' ')} ${aside}`, all);
  });
  const [first, ...others] = foods.filter(x => x !== undefined);
  // « beurre ou margarine »: a choice of two that weigh the same, or nothing.
  return first && others.every(o => o && !o.ml === !first.ml && Math.abs(o.g - first.g) <= 0.1 * first.g) ? first : null;
}
