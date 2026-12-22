/**
 * The drawing on a product type's tile while no product of that type has a photo (pages/Categories.tsx).
 * Module: components/category. Chosen by words in the type's name, then in its subcategory's, so types an administrator
 * adds get one too; a basket when nothing fits.
 */
import {
  AppleIcon, BabyIcon, BananaIcon, BeanIcon, BeefIcon, CakeSliceIcon, CandyIcon, CarrotIcon, CherryIcon, CitrusIcon, CoffeeIcon,
  CookieIcon, CookingPotIcon, CroissantIcon, CupSodaIcon, DropletsIcon, DrumstickIcon, EggIcon, FishIcon, FlameIcon, GlassWaterIcon,
  GrapeIcon, HamIcon, IceCreamConeIcon, LeafIcon, LeafyGreenIcon, MilkIcon, NutIcon, PopcornIcon, SaladIcon, SandwichIcon,
  ShoppingBasketIcon, ShrimpIcon, SnowflakeIcon, SoupIcon, SproutIcon, WheatIcon, type LucideIcon,
} from "lucide-react";

// In order: the first that matches wins, so the more particular words come first.
const icons: [RegExp, LucideIcon][] = [
  [/baby|infant/i, BabyIcon], [/ice cream|dessert/i, IceCreamConeIcon], [/frozen (veg|ready)/i, SnowflakeIcon],
  [/shrimp|crab|shellfish/i, ShrimpIcon], [/fish|seafood/i, FishIcon], [/sausage|pork|canned meat/i, HamIcon],
  [/chicken|poultry|birds/i, DrumstickIcon], [/beef|goat|meat/i, BeefIcon], [/\begg(s)?\b(?! ?plant)(?!,)/i, EggIcon],
  [/noodle|pasta|soup|porridge|cereal\b/i, SoupIcon], [/milk|yoghurt|cream|cheese|butter\b/i, MilkIcon],
  [/tomato|cherr/i, CherryIcon], [/pepper|spice|season|\bsalt/i, FlameIcon], [/leaf|leaves|leafy|cabbage/i, LeafyGreenIcon],
  [/herb|ginger|mushroom/i, LeafIcon], [/carrot|root|yam|cassava|cocoyam|potato|onion/i, CarrotIcon],
  [/citrus|orange|lemon/i, CitrusIcon], [/banana|plantain/i, BananaIcon], [/grape|berr/i, GrapeIcon], [/coffee|cocoa|\btea\b/i, CoffeeIcon],
  [/groundnut|nuts\b/i, NutIcon], [/seed/i, SproutIcon], [/bean|lentil|pea(s)?\b/i, BeanIcon],
  [/soft drink|juice|malt|drink/i, CupSodaIcon], [/water\b/i, GlassWaterIcon], [/oil|margarine|shea/i, DropletsIcon],
  [/sauce|paste|ketchup|spread|fufu|gari|mix/i, CookingPotIcon], [/cake|past(ry|ries)/i, CakeSliceIcon], [/chocolate|cand|sugar/i, CandyIcon],
  [/biscuit|cookie/i, CookieIcon], [/chips|snack/i, PopcornIcon], [/buns|rolls/i, CroissantIcon], [/bread/i, SandwichIcon],
  [/rice|maize|millet|grain|flour|yeast|oats/i, WheatIcon], [/fruit|mango|apple|pear|avocado|pineapple/i, AppleIcon], [/vegetable|okro/i, SaladIcon],
];

const find = (name: string) => icons.find(([words]) => words.test(name))?.[1];
export const typeIcon = (type: string, subcategory: string): LucideIcon => find(type) ?? find(subcategory) ?? ShoppingBasketIcon;
