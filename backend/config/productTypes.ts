/**
 * GreenFarm's built-in subcategories and product types: what a product is, and so how it is usually sold.
 *
 * Purpose: a category such as Dairy & Eggs is too broad to say how something is sold (eggs by the tray, milk by the
 * bottle). A product type is the actual product, and carries the selling units to recommend, the kinds of size that make
 * sense, what a pack of it holds, and the words that recognise it in a product's name.
 * Module: catalogue configuration. Dependencies: config/sellingUnits.ts. No database access.
 * Interactions: services/productTypes.ts lays administrators' changes (ProductType records, Category.subcategories) over
 * this list by code, like selling units, so a new database needs no set-up. The forms receive the result from
 * GET /api/product-types; no mapping is written in the frontend.
 *
 * Rules:
 * - `units` are recommendations, in order. Sellers may use any other active unit.
 * - `sizes` are enforced by the server (services/productTypes.ts checkOptionsForType): eggs are never sold by the litre.
 * - Codes are permanent, because products store them. Names may change.
 * - Every subcategory also has a "Something else" type that accepts everything, so no product is ever blocked.
 * - Categories (config/mainCategories.ts) without subcategories, such as one an administrator adds, need no type.
 */
import { measurements, type MeasurementUnit } from './sellingUnits.js';

export const SIZE_KINDS = ['weight', 'volume', 'count'] as const;
export type SizeKind = (typeof SIZE_KINDS)[number];
export const SIZE_NAMES = ['small', 'medium', 'large'] as const;
/** For containers with no standard size. Never turned into a weight. */
export type SizeName = (typeof SIZE_NAMES)[number];

/** A ready-made option the form can offer ("25kg bag", "Tray of 30 eggs"). Never has a price or stock. */
export interface OptionPreset {
  sellingUnit: string;
  packageQuantity?: number; measurementUnit?: MeasurementUnit; approximate?: boolean;
  itemCount?: number; itemUnit?: string; sizeName?: SizeName;
}
export interface SubcategoryFields {
  /** Permanent identifier. */
  code: string;
  name: string;
  /** The category's slug. */
  category: string;
  isActive: boolean;
  sortOrder: number;
}
export interface ProductTypeFields {
  /** Permanent identifier, stored on products. */
  code: string;
  name: string;
  /** The subcategory's code. */
  subcategory: string;
  /** Recommended selling units, best first. */
  units: string[];
  sizes: SizeKind[];
  /** What a pack of it usually holds: a selling unit code ("bottle") or the thing itself in the singular ("egg"). */
  item: string;
  /** Lower-case words and phrases that recognise it in a product's name. */
  words: string[];
  presets: OptionPreset[];
  isActive: boolean;
  sortOrder: number;
}

type TypeRow = readonly [code: string, name: string, units: string, sizes: string, item: string, words: string, presets: string];
/**
 * Subcategory: [code, name, category slug, types]. Type: [code, name, units, size kinds, item, words, examples].
 * An example is a unit and its size: "bag 5kg", "basket small", "carton 12*bottle 500ml" (12 bottles of 500ml each),
 * "sack ~50kg" (about). "1kg" alone is sold by that measurement, "6pc" by the piece.
 */
const rows: readonly (readonly [code: string, name: string, category: string, types: readonly TypeRow[]])[] = [
  ['vegetables-herbs', 'Vegetables & Herbs', 'vegetables-herbs', [
    ['tomatoes', 'Tomatoes', 'kilogram basket crate bowl olonka', 'weight', 'pack',
      'tomato, tomatoes, fresh tomatoes',
      '1kg, basket small, basket large, crate 10kg'],
    ['onions', 'Onions', 'kilogram bag sack basket bowl olonka', 'weight', 'bag',
      'onion, shallot',
      '1kg, sack 25kg, basket small'],
    ['peppers', 'Peppers', 'kilogram basket bowl olonka bag', 'weight', 'pack',
      'pepper, chilli, kpakpo shito, habanero, bell pepper, green pepper',
      '500g, bowl, basket small'],
    ['garden-eggs-okro', 'Garden eggs, okro & aubergine', 'kilogram basket bowl piece olonka', 'weight count', 'piece',
      'garden egg, garden eggs, okro, okra, aubergine, eggplant',
      '1kg, basket small'],
    ['leafy-vegetables', 'Leafy vegetables', 'bunch bundle kilogram gram bag', 'weight count', 'bunch',
      'kontomire, spinach, ayoyo, bokoboko, alefu, lettuce, gboma, nkontomire',
      'bunch, bundle 5*bunch, 500g'],
    ['cabbage', 'Cabbage & cauliflower', 'piece kilogram bag sack', 'weight count', 'piece',
      'cabbage, cauliflower, broccoli',
      '1pc, sack 20*piece'],
    ['root-salad-vegetables', 'Root & salad vegetables', 'kilogram gram bunch pack bag', 'weight count', 'piece',
      'carrot, cucumber, beetroot, radish, courgette, green beans',
      '500g, 1kg, pack 6*piece'],
    ['fresh-herbs', 'Fresh herbs', 'bunch gram pack', 'weight count', 'bunch',
      'parsley, mint, basil leaves, coriander, rosemary, prekese, dandelion, herb',
      'bunch, 50g'],
    ['ginger-garlic', 'Ginger & garlic', 'kilogram gram bowl olonka bag', 'weight', 'pack',
      'ginger, garlic, turmeric root',
      '250g, olonka'],
    ['mushrooms', 'Mushrooms', 'gram kilogram pack', 'weight', 'pack',
      'mushroom',
      'pack 250g'],
  ]],
  ['fresh-fruits', 'Fresh Fruits', 'fresh-fruits', [
    ['mangoes', 'Mangoes', 'piece kilogram basket crate', 'weight count', 'mango',
      'mango, mangoes',
      '1pc, 1kg, crate 24*mango'],
    ['citrus', 'Oranges & citrus', 'piece kilogram basket sack bag', 'weight count', 'piece',
      'orange, tangerine, lemon, lime, grapefruit',
      '1kg, bag 20*piece'],
    ['bananas', 'Bananas', 'bunch finger kilogram crate', 'weight count', 'finger',
      'banana',
      'bunch, 1kg, bunch 12*finger'],
    ['large-fruits', 'Pineapples, watermelons & pawpaw', 'piece kilogram crate basket', 'weight count', 'piece',
      'pineapple, watermelon, melon, pawpaw, papaya, coconut, soursop',
      '1pc, 1pc large, crate 12*piece'],
    ['apples-pears', 'Apples & pears', 'piece kilogram pack carton crate', 'weight count', 'piece',
      'apple, pear',
      '1pc, pack 6*piece, 1kg'],
    ['avocados', 'Avocados', 'piece kilogram basket crate', 'weight count', 'piece',
      'avocado, avocado pear',
      '1pc, basket small'],
    ['grapes-berries', 'Grapes & berries', 'gram kilogram pack', 'weight', 'pack',
      'grape, strawberry, strawberries, blueberry, blueberries, berry, berries',
      '500g, pack 250g'],
  ]],
  ['tubers-roots-plantain', 'Tubers, Roots & Plantain', 'tubers-roots-plantain', [
    ['yam', 'Yam', 'tuber bundle kilogram piece', 'weight count', 'tuber',
      'yam, pona, water yam, puna',
      'tuber, bundle 3*tuber, bundle 5*tuber, 5kg'],
    ['cassava', 'Cassava', 'kilogram basket sack piece tuber', 'weight count', 'tuber',
      'cassava',
      '1kg, basket large, sack ~50kg'],
    ['cocoyam', 'Cocoyam', 'kilogram basket sack piece', 'weight count', 'piece',
      'cocoyam, taro',
      '1kg, basket small'],
    ['potatoes', 'Potatoes & sweet potatoes', 'kilogram bag sack basket bowl olonka', 'weight', 'bag',
      'potato, potatoes, sweet potato, sweet potatoes, irish potato',
      '500g, bag 5kg, sack 25kg'],
    ['plantain', 'Plantain', 'bunch finger piece bundle kilogram', 'weight count', 'finger',
      'plantain, apem, apantu',
      'bunch, bundle 5*finger, 15pc'],
  ]],
  ['rice-grains', 'Rice & Grains', 'grains-cereals-legumes', [
    ['rice', 'Rice', 'kilogram bag sack bowl olonka cup', 'weight', 'bag',
      'rice, basmati, jasmine rice, perfumed rice, brown rice, local rice',
      '1kg, bag 5kg, bag 25kg, sack 50kg, olonka'],
    ['maize', 'Maize', 'kilogram bag sack bowl olonka cup', 'weight', 'bag',
      'maize, corn, sweet corn',
      'olonka, sack 50kg'],
    ['millet-sorghum', 'Millet, sorghum & fonio', 'kilogram bag sack bowl olonka cup', 'weight', 'bag',
      'millet, sorghum, guinea corn, fonio',
      '1kg, olonka'],
    ['other-grains', 'Other grains', 'gram kilogram bag pack', 'weight', 'bag',
      'quinoa, barley, wheat, bulgur, couscous, wheat grain',
      '500g, 1kg'],
  ]],
  ['beans-legumes', 'Beans & Legumes', 'grains-cereals-legumes', [
    ['beans', 'Beans & cowpeas', 'kilogram gram bag sack bowl olonka cup', 'weight', 'bag',
      'beans, bean, cowpea, black eyed beans, kidney beans, bambara, bambara beans',
      '1kg, olonka, bag 25kg'],
    ['lentils-soybeans', 'Lentils, peas & soybeans', 'gram kilogram bag bowl olonka', 'weight', 'bag',
      'lentil, chickpea, split peas, soybean, soya, soya beans',
      '500g, 1kg'],
  ]],
  ['nuts-seeds-dried-fruits', 'Nuts, Seeds & Dried Fruits', 'grains-cereals-legumes', [
    ['groundnuts', 'Groundnuts', 'kilogram gram bag sack bowl olonka cup', 'weight', 'bag',
      'groundnut, peanut',
      '500g, olonka, bag 25kg'],
    ['tree-nuts', 'Tree nuts', 'gram kilogram pack jar bag', 'weight', 'pack',
      'cashew, almond, walnut, tiger nut, tiger nuts, coconut chips',
      'pack 250g'],
    ['seeds', 'Seeds', 'gram kilogram pack bag olonka', 'weight', 'pack',
      'sesame, melon seed, agushi, egusi, chia, sunflower seed, pumpkin seed, flaxseed',
      '500g, olonka'],
    ['dried-fruits', 'Dried fruits', 'gram kilogram pack jar', 'weight', 'pack',
      'raisin, dates, dried mango, dried fruit, dried pineapple, prunes',
      'pack 200g'],
  ]],
  ['meat-poultry', 'Meat & Poultry', 'meat-poultry', [
    ['whole-birds', 'Whole birds', 'piece kilogram carton', 'weight count', 'bird',
      'whole chicken, live chicken, old layer, turkey, guinea fowl, duck',
      '1pc, carton 10*bird'],
    ['poultry-parts', 'Chicken & poultry parts', 'kilogram pack carton gram', 'weight count', 'piece',
      'chicken, chicken wings, drumstick, gizzard, chicken thighs, chicken breast',
      '1kg, pack 2kg, carton 10kg'],
    ['beef', 'Beef', 'kilogram gram pack', 'weight', 'pack',
      'beef, cow meat, wele, oxtail, minced meat',
      '1kg, pack 500g'],
    ['goat-sheep', 'Goat & sheep', 'kilogram gram piece pack', 'weight count', 'piece',
      'goat, goat meat, mutton, lamb, sheep',
      '1kg'],
    ['pork', 'Pork', 'kilogram gram pack', 'weight', 'pack',
      'pork, bacon, ham',
      '1kg, pack 250g'],
    ['sausages', 'Sausages & processed meat', 'pack gram kilogram carton', 'weight count', 'sausage',
      'sausage, hot dog, frankfurter, salami',
      'pack 10*sausage, pack 400g'],
  ]],
  ['fish-seafood', 'Fish & Seafood', 'fish-seafood', [
    ['fresh-fish', 'Fresh & frozen fish', 'kilogram piece basket carton crate', 'weight count', 'fish',
      'tilapia, fish, tuna, mackerel, salmon, red fish, cassava fish, herring, catfish, barracuda',
      '1kg, 1pc, carton 20kg'],
    ['dried-fish', 'Smoked & dried fish', 'piece kilogram gram basket pack', 'weight count', 'fish',
      'smoked fish, dried fish, koobi, momoni, kobi, smoked salmon, smoked tuna, dried herring, keta school boys, anchovies',
      '250g, basket small, pack 5*fish'],
    ['shellfish', 'Shrimps, crabs & shellfish', 'kilogram gram pack basket piece', 'weight count', 'piece',
      'shrimp, prawn, crab, lobster, octopus, squid, snail, oysters',
      '500g, basket 12*piece'],
  ]],
  ['dairy-eggs', 'Dairy & Eggs', 'dairy-eggs', [
    ['eggs', 'Eggs', 'piece tray carton pack dozen crate', 'count', 'egg',
      'egg, eggs, quail eggs',
      '1pc, pack 6*egg, tray 15*egg, tray 30*egg'],
    // By weight too: evaporated milk is sold in tins of 160g.
    ['liquid-milk', 'Liquid milk', 'bottle tin sachet pack carton litre millilitre', 'volume weight count', 'bottle',
      'milk, fresh milk, evaporated milk, soya milk, almond milk',
      'bottle 500ml, bottle 1l, tin 160g, carton 12*bottle 1l'],
    ['powdered-milk', 'Powdered & condensed milk', 'tin sachet pack bag', 'weight count', 'sachet',
      'milk powder, powdered milk, condensed milk',
      'tin 400g, pack 10*sachet 20g'],
    ['yoghurt', 'Yoghurt', 'bottle tub sachet litre millilitre pack', 'volume weight count', 'bottle',
      'yoghurt, yogurt',
      'bottle 500ml, pack 6*bottle 150ml'],
    ['cheese', 'Cheese', 'gram kilogram pack piece', 'weight count', 'piece',
      'cheese, paneer, wagashi',
      '200g, 1kg'],
    ['butter-cream', 'Butter & cream', 'gram tub pack', 'weight volume', 'pack',
      'butter, cream',
      '250g, tub 500g'],
  ]],
  ['cooking-oils-fats', 'Cooking Oils & Fats', 'cooking-ingredients', [
    ['cooking-oil', 'Cooking oil', 'bottle gallon container litre millilitre', 'volume count', 'bottle',
      'oil, vegetable oil, sunflower oil, coconut oil, olive oil, groundnut oil, frytol',
      'bottle 500ml, bottle 1l, container 5l, container 25l'],
    ['palm-oil', 'Palm oil', 'bottle gallon container litre', 'volume', 'bottle',
      'palm oil, zomi, palm kernel oil',
      'bottle 1l, container 25l'],
    ['margarine', 'Margarine & shea butter', 'tub tin gram kilogram', 'weight', 'tub',
      'margarine, shea butter, shortening, lard',
      'tub 250g, tub 1kg'],
  ]],
  ['spices-seasonings', 'Spices & Seasonings', 'cooking-ingredients', [
    ['seasoning-cubes', 'Seasoning cubes', 'pack box sachet piece', 'weight count', 'cube',
      'seasoning cube, stock cube, maggi cube, cube, onga',
      'pack 50*cube, pack 100g'],
    ['powdered-spices', 'Powdered spices', 'gram sachet jar pack', 'weight', 'sachet',
      'curry, curry powder, thyme, nutmeg, seasoning, pepper powder, ginger powder, spice, cinnamon, garlic powder',
      '100g, sachet 50g, jar 100g'],
    ['salt', 'Salt', 'gram kilogram sachet bag', 'weight', 'sachet',
      'salt',
      'sachet 500g, bag 25kg'],
    ['whole-spices', 'Whole & local spices', 'gram pack bowl olonka', 'weight', 'pack',
      'dawadawa, hwentia, cloves, dried herb, dried herbs, bay leaves, aniseed, calabash nutmeg',
      '50g, bowl'],
  ]],
  ['sauces-condiments', 'Sauces & Condiments', 'cooking-ingredients', [
    ['tomato-paste', 'Tomato paste & purée', 'tin sachet jar pack carton', 'weight count', 'tin',
      'tomato paste, tomato puree, tomato mix',
      'tin 210g, pack 10*sachet 70g'],
    ['shito', 'Shito & pepper sauce', 'jar bottle gram', 'weight volume', 'jar',
      'shito, pepper sauce, chilli sauce, hot sauce',
      'jar 350g'],
    ['ketchup-dressings', 'Ketchup, mayonnaise & dressings', 'bottle jar sachet', 'weight volume count', 'bottle',
      'ketchup, mayonnaise, salad cream, mustard, dressing, vinegar, soy sauce, sauce',
      'bottle 500ml, bottle 340g'],
    ['spreads-honey', 'Spreads & honey', 'jar bottle tub', 'weight volume', 'jar',
      'peanut butter, groundnut paste, honey, jam, chocolate spread',
      'jar 500g, bottle 1l'],
  ]],
  ['flours-baking-ingredients', 'Flours & Baking Ingredients', 'cooking-ingredients', [
    ['flour', 'Flour', 'kilogram bag sack pack', 'weight', 'bag',
      'flour, wheat flour, corn flour, rice flour, plantain flour, self raising flour',
      '1kg, bag 5kg, sack 50kg'],
    ['sugar', 'Sugar', 'kilogram gram bag sack pack', 'weight', 'bag',
      'sugar, icing sugar, brown sugar',
      '1kg, sack 50kg'],
    ['yeast-baking-powder', 'Yeast & baking powder', 'sachet gram tin pack', 'weight count', 'sachet',
      'yeast, baking powder, baking soda, custard, vanilla essence',
      'sachet 10g, tin 100g'],
  ]],
  ['frozen-foods', 'Frozen Foods', 'packaged-foods-provisions', [
    ['frozen-ready-foods', 'Frozen ready foods', 'pack kilogram gram bag carton', 'weight count', 'piece',
      'fish fingers, frozen snacks, frozen chips, spring roll, spring rolls, frozen pizza, samosa',
      'pack 1kg, pack 20*piece'],
    ['frozen-vegetables', 'Frozen vegetables', 'gram kilogram pack bag', 'weight', 'pack',
      'frozen vegetables, frozen peas, mixed vegetables',
      'pack 500g, bag 1kg'],
  ]],
  ['pasta-noodles', 'Pasta & Noodles', 'packaged-foods-provisions', [
    ['pasta', 'Pasta', 'gram pack carton', 'weight count', 'pack',
      'spaghetti, macaroni, pasta, penne',
      'pack 400g, carton 20*pack 400g'],
    ['noodles', 'Instant noodles', 'pack carton box gram', 'weight count', 'pack',
      'noodles, noodle, indomie',
      'pack 70g, carton 40*pack 70g'],
  ]],
  ['breakfast-foods', 'Breakfast Foods', 'packaged-foods-provisions', [
    ['oats-porridge', 'Oats & porridge', 'gram kilogram tin pack sachet', 'weight', 'pack',
      'oats, oat, tom brown, weanimix, koko, porridge, wheat porridge',
      'tin 500g, pack 1kg'],
    ['breakfast-cereal', 'Breakfast cereal', 'box gram pack sachet', 'weight count', 'box',
      'cornflakes, corn flakes, granola, cereal, muesli, weetabix',
      'box 500g'],
  ]],
  ['canned-preserved-foods', 'Canned & Preserved Foods', 'packaged-foods-provisions', [
    ['canned-fish', 'Canned fish', 'tin can pack carton', 'weight count', 'tin',
      'canned tuna, sardine, canned mackerel, tinned fish, canned fish, titus',
      'tin 155g, carton 50*tin 125g'],
    ['canned-meat', 'Canned meat', 'tin can carton', 'weight count', 'tin',
      'corned beef, luncheon meat, canned meat',
      'tin 340g'],
    ['canned-vegetables', 'Canned vegetables, beans & soup', 'can tin pack carton sachet', 'weight count', 'can',
      'baked beans, canned beans, canned corn, canned tomatoes, soup, canned vegetables',
      'can 400g, sachet 70g'],
  ]],
  ['ghanaian-foodstuffs', 'Ghanaian Foodstuffs', 'packaged-foods-provisions', [
    ['gari', 'Gari', 'kilogram bag sack bowl olonka cup', 'weight', 'bag',
      'gari',
      '1kg, olonka, sack 50kg'],
    ['fufu-banku', 'Fufu, kokonte & banku mixes', 'kilogram gram pack bag bowl olonka', 'weight', 'pack',
      'fufu, fufu flour, kokonte, kokonte flour, banku, banku mix, cassava dough, corn dough, hausa koko',
      'pack 1kg, olonka'],
    ['soup-bases', 'Prepared soup bases', 'tin jar pack kilogram', 'weight volume', 'tin',
      'palm nut, palm nut concentrate, abenkwan, palm cream, groundnut soup',
      'tin 800g'],
    ['dried-leaves', 'Dried leaves & local mixes', 'gram pack bowl', 'weight', 'pack',
      'zowe, kulikuli, dried okro, dried cassava leaves',
      'pack 100g'],
  ]],
  ['baby-food-nutrition', 'Baby Food & Nutrition', 'packaged-foods-provisions', [
    ['infant-formula', 'Infant formula & cereal', 'tin box sachet pack gram', 'weight count', 'tin',
      'infant formula, baby formula, cerelac, infant cereal, baby cereal, lactogen',
      'tin 400g'],
    ['baby-purees', 'Baby purées & drinks', 'jar pack millilitre gram', 'weight volume count', 'jar',
      'puree, baby food, baby juice',
      'jar 120g, pack 6*jar 90g'],
  ]],
  ['water-beverages', 'Water & Beverages', 'beverages', [
    ['water', 'Water', 'bottle sachet pack bag carton', 'volume count', 'bottle',
      'water, mineral water, sachet water, pure water',
      'bottle 500ml, pack 12*bottle 500ml, bag 30*sachet 500ml'],
    ['soft-drinks', 'Soft drinks & malt', 'bottle can pack crate carton', 'volume count', 'bottle',
      'soft drink, coca cola, coke, fanta, sprite, 7 up, pepsi, malt, soda, energy drink, tonic',
      'bottle 1.5l, pack 24*can 330ml'],
    ['juice', 'Juice & local drinks', 'bottle carton pack box litre', 'volume count', 'bottle',
      'juice, sobolo, asaana, smoothie, coconut water, brukina, fruit drink',
      'carton 1l, bottle 500ml'],
  ]],
  ['tea-coffee-cocoa', 'Tea, Coffee & Cocoa', 'beverages', [
    ['tea', 'Tea', 'box pack gram', 'weight count', 'tea bag',
      'tea, tea bag, tea bags, lipton, green tea, moringa tea',
      'box 25*tea-bag'],
    ['coffee', 'Coffee', 'jar tin sachet gram pack', 'weight count', 'sachet',
      'coffee, nescafe',
      'jar 100g, pack 20*sachet'],
    ['cocoa-mixes', 'Cocoa & drink mixes', 'tin sachet jar pack gram', 'weight count', 'sachet',
      'cocoa, cocoa powder, milo, bournvita, drinking chocolate, drink mix',
      'tin 400g, pack 20*sachet 20g'],
  ]],
  ['bread-bakery', 'Bread & Bakery', 'bakery-snacks', [
    ['bread', 'Bread', 'loaf gram pack', 'weight count', 'loaf',
      'bread, tea bread, sugar bread, butter bread, baguette',
      'loaf, loaf 400g'],
    ['cakes-pastries', 'Cakes & pastries', 'piece box pack tray gram', 'weight count', 'piece',
      'cake, croissant, doughnut, donut, meat pie, pie, pastry, pastries, muffin, cupcake, bofrot',
      '1pc, box 6*piece'],
    ['buns-rolls', 'Buns & rolls', 'pack piece tray', 'weight count', 'piece',
      'bun, rolls, burger bun',
      'pack 6*piece'],
  ]],
  ['biscuits-snacks', 'Biscuits & Snacks', 'bakery-snacks', [
    ['biscuits', 'Biscuits & cookies', 'pack box carton sachet gram', 'weight count', 'pack',
      'biscuit, cookie, cookies, cracker, shortbread, digestive',
      'pack 200g, box 24*pack 50g'],
    ['chips-snacks', 'Chips & savoury snacks', 'pack sachet gram carton', 'weight count', 'pack',
      'chips, plantain chips, potato chips, popcorn, crisps, nkatie burger',
      'pack 50g, carton 24*pack 50g'],
  ]],
  ['sweets-desserts', 'Sweets & Desserts', 'bakery-snacks', [
    ['chocolates-candies', 'Chocolates & candies', 'piece gram pack box jar', 'weight count', 'piece',
      'chocolate, candy, candies, toffee, sweets, chewing gum',
      '100g, box 24*piece'],
    ['ice-cream', 'Ice cream & desserts', 'tub litre millilitre piece pack', 'volume weight count', 'piece',
      'ice cream, jelly, pudding, fan ice',
      'tub 1l, tub 500ml'],
  ]],
];

/** The units that are a measurement, by how an example writes them. */
const measured: Record<string, { sellingUnit: string; measurementUnit: MeasurementUnit }> = {
  kg: { sellingUnit: 'kilogram', measurementUnit: 'kg' }, g: { sellingUnit: 'gram', measurementUnit: 'g' },
  l: { sellingUnit: 'litre', measurementUnit: 'l' }, ml: { sellingUnit: 'millilitre', measurementUnit: 'ml' },
  pc: { sellingUnit: 'piece', measurementUnit: 'pieces' },
};
const amount = /^(~?)(\d+(?:\.\d+)?)(kg|g|ml|l|pc)$/;

/** Reads one example of the list above. @throws for a typing mistake in this file, when the server starts. */
function preset(text: string): OptionPreset {
  const result: OptionPreset = { sellingUnit: '' };
  for (const part of text.split(' ')) {
    const size = amount.exec(part), pack = /^(\d+)\*([a-z-]+)$/.exec(part);
    if (size) {
      const unit = measured[size[3]!]!;
      result.sellingUnit ||= unit.sellingUnit;
      result.packageQuantity = Number(size[2]);
      result.measurementUnit = unit.measurementUnit;
      if (size[1]) result.approximate = true;
    } else if (pack) {
      result.itemCount = Number(pack[1]);
      result.itemUnit = pack[2]!.replaceAll('-', ' ');
    } else if (SIZE_NAMES.some((name) => name === part)) result.sizeName = part as SizeName;
    else if (!result.sellingUnit) result.sellingUnit = part;
    else throw new Error(`Unreadable example "${text}" in config/productTypes.ts`);
  }
  return result;
}

/** The code of a subcategory's "Something else" type. */
export const otherTypeCode = (subcategory: string) => `${subcategory}-other`;
/** The type for anything a subcategory's list doesn't name: every unit and size, and nothing recommended. */
export const otherType = (subcategory: string): ProductTypeFields => ({
  code: otherTypeCode(subcategory), name: 'Something else', subcategory, units: [], sizes: [...SIZE_KINDS], item: 'piece', words: [], presets: [], isActive: true, sortOrder: 100_000,
});

export const defaultSubcategories: readonly SubcategoryFields[] = rows.map(([code, name, category], index) =>
  ({ code, name, category, isActive: true, sortOrder: (index + 1) * 10 }));

export const defaultProductTypes: readonly ProductTypeFields[] = rows.flatMap(([subcategory, , , types]) => [
  ...types.map(([code, name, units, sizes, item, words, presets], index): ProductTypeFields => ({
    code, name, subcategory, units: units.split(' '), sizes: SIZE_KINDS.filter((kind) => sizes.split(' ').includes(kind)), item,
    words: words.split(', '), presets: presets.split(', ').map(preset), isActive: true, sortOrder: (index + 1) * 10,
  })),
  otherType(subcategory),
]);

/** What a measurement counts: 500 ml is a volume. */
export const sizeKindOf = (unit: MeasurementUnit): SizeKind => measurements[unit].kind;
