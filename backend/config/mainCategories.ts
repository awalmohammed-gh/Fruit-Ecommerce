/**
 * GreenFarm's main categories: the departments every listing belongs to, GreenFarm's own and every seller's.
 * Module: catalogue configuration. Dependencies: none (pure data and functions).
 * Interactions: services/categoryAdoption.ts creates these categories and moves listings from the older set into
 * them (run by scripts/adoptMainCategories.ts); the frontend keeps the same slugs, in the same order, in
 * frontend/src/utils/categoryPhotos.ts for its menus, home page and redirects from the older category addresses.
 * Security: categories are global and platform-managed (categories:manage); nothing here reads a request or a vendor.
 *
 * Slugs never change once a category exists (products refer to them), so these are fixed here rather than derived.
 */

export interface MainCategory {
  slug: string;
  name: string;
  description: string;
}

/** The main categories, in the order the storefront shows them. */
export const mainCategories: readonly MainCategory[] = [
  {
    slug: "vegetables-herbs",
    name: "Vegetables & Herbs",
    description:
      "Leafy greens, tomatoes, peppers, onions, garden eggs and fresh herbs.",
  },
  {
    slug: "fresh-fruits",
    name: "Fresh Fruits",
    description:
      "Mangoes, pineapples, oranges, bananas, pawpaw and other fruit at peak ripeness.",
  },
  {
    slug: "tubers-roots-plantain",
    name: "Tubers, Roots & Plantain",
    description:
      "Yam, cassava, cocoyam, potatoes, sweet potatoes and plantain.",
  },
  {
    slug: "grains-cereals-legumes",
    name: "Grains, Cereals & Legumes",
    description: "Rice, maize, millet, oats, beans, lentils and other grains.",
  },
  {
    slug: "meat-poultry",
    name: "Meat & Poultry",
    description: "Chicken, beef, goat, lamb, pork and turkey.",
  },
  {
    slug: "fish-seafood",
    name: "Fish & Seafood",
    description:
      "Fresh, smoked and dried fish, shrimp, crab and other seafood.",
  },
  {
    slug: "dairy-eggs",
    name: "Dairy & Eggs",
    description: "Milk, yoghurt, cheese, butter and eggs.",
  },
  {
    slug: "cooking-ingredients",
    name: "Cooking Ingredients",
    description:
      "Oils, flour, sugar, salt, spices, seasoning and tomato paste.",
  },
  {
    slug: "packaged-foods-provisions",
    name: "Packaged Foods & Provisions",
    description:
      "Noodles, canned food, cereals, soups and everyday provisions.",
  },
  {
    slug: "beverages",
    name: "Beverages",
    description: "Soft drinks, juices, water, tea, coffee and malt drinks.",
  },
  {
    slug: "bakery-snacks",
    name: "Bakery & Snacks",
    description: "Bread, pastries, biscuits, chips and other snacks.",
  },
];

export const mainCategorySlugs: ReadonlySet<string> = new Set(
  mainCategories.map((category) => category.slug),
);

// Words that place a listing from a split category. Whole words only, matched in the listing's name.
const words = (list: string) => new RegExp(`\\b(${list})s?\\b`, "i");
const fruit = words(
  "apple|banana|mango|mangoe|orange|grape|pineapple|pawpaw|papaya|watermelon|melon|lemon|lime|avocado|pear|berry|berries|strawberr(?:y|ie)|coconut|guava|tangerine|cherr(?:y|ie)|plum|peach|kiwi|passion fruit|fruit",
);
const tuber = words(
  "potato|potatoe|yam|cassava|cocoyam|plantain|taro|ginger root",
);
const seafood = words(
  "fish|tilapia|salmon|tuna|shrimp|prawn|crab|lobster|sardine|mackerel|herring|anchov(?:y|ie)|octopus|squid|seafood|catfish|kobi|momoni|koobi",
);
const drink = words(
  "drink|juice|soda|water|cola|coke|malt|tea|coffee|sprite|fanta|7 up",
);
const cooking = words(
  "flour|oil|salt|sugar|spice|seasoning|pepper powder|stock cube|cube|curry|tomato paste|paste|sauce|vinegar|baking powder|yeast|shito",
);
const grain = words(
  "rice|quinoa|barley|oat|millet|maize|corn|sorghum|bean|lentil|pea|chickpea|groundnut|peanut|soya|soybean|wheat|couscous|bulgur",
);

/**
 * Where a listing from the older category set belongs now.
 * @param category the listing's current category slug.
 * @param name the listing's name, used only to place listings from categories that split in two or more.
 * @returns the main category's slug; the same slug when it is already a main category; null when GreenFarm has no
 *   main category for it (personal care, baby care, frozen foods): such listings are reported and left as they are.
 */
export function mainCategoryFor(category: string, name: string): string | null {
  if (mainCategorySlugs.has(category)) return category;
  switch (category) {
    case "fruits-vegetables":
      return fruit.test(name)
        ? "fresh-fruits"
        : tuber.test(name)
          ? "tubers-roots-plantain"
          : "vegetables-herbs";
    case "pantry-staples":
      // Cooking ingredients first: "Wheat Flour" is flour, not a grain.
      return cooking.test(name)
        ? "cooking-ingredients"
        : grain.test(name)
          ? "grains-cereals-legumes"
          : "packaged-foods-provisions";
    case "meat-seafood":
      return seafood.test(name) ? "fish-seafood" : "meat-poultry";
    case "bakery":
      return "bakery-snacks";
    case "snacks":
    case "snacks-drinks":
      return drink.test(name) ? "beverages" : "bakery-snacks";
    case "drinks":
      return "beverages";
    default:
      return null;
  }
}
