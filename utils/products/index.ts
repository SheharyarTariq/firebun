import type { ProductCategory } from "@/db/schema/catalog";

/** Shelves of the common product list, in the order the picker shows them. */
export const PRODUCT_CATEGORY_LABELS: Record<ProductCategory, string> = {
  frozen: "Frozen",
  meat: "Meat & chicken",
  dairy: "Cheese & dairy",
  bread: "Bread & buns",
  sauces: "Sauces",
  spices: "Spices",
  grocery: "Dry goods",
  vegetables: "Vegetables",
  oil: "Oil & ghee",
  drinks: "Drinks",
  packaging: "Packaging",
  other: "Other",
};

export const PRODUCT_CATEGORY_OPTIONS = (Object.keys(PRODUCT_CATEGORY_LABELS) as ProductCategory[]).map((value) => ({
  value,
  label: PRODUCT_CATEGORY_LABELS[value],
}));

/**
 * Words that give a shelf away, first match wins. Packaging leads because "PIZZA BOX" and
 * "SHAWARMA PAPER" are packaging whatever food they name.
 */
const CATEGORY_WORDS: [ProductCategory, RegExp][] = [
  ["packaging", /\b(box|boxes|bags?|paper|foil|cups?|glass|lids?|straws?|spoons?|forks?|tissues?|wrapper|container|shoppers?|tape|stickers?|oz)\b/],
  ["sauces", /\b(sauce|mayo|mayonnaise|ketchup|dressing|mustard|dip|chutney|syrup|garlic mayo)\b/],
  ["bread", /\b(buns?|bread|tortilla|paratha|pita|naan|dough)\b/],
  ["dairy", /\b(cheese|mozzarella|cheddar|milk|cream|butter|yogh?urt|dahi)\b/],
  ["frozen", /\b(fries|nuggets?|patty|patties|wings|kabab|kebab|frozen|ice cream|zinger|samosa|roll)\b/],
  ["meat", /\b(chicken|beef|mutton|meat|boneless|fillet|fish|eggs?|pepperoni|sausages?)\b/],
  ["oil", /\b(oil|ghee)\b/],
  ["drinks", /\b(pepsi|cola|coke|7up|sprite|fanta|dew|water|aquafina|nestle|juice|drink|tea|coffee)\b/],
  ["vegetables", /\b(onions?|tomato(es)?|lettuce|iceberg|cabbage|capsicum|cucumber|potato(es)?|carrots?|lemons?|vegetables?|olives?|jalapenos?|mushrooms?|garlic|ginger|chill?i)\b/],
  ["spices", /\b(salt|pepper|masala|powder|spice|oregano|cumin|turmeric|cardamom|paprika|msg|ajinomoto)\b/],
  ["grocery", /\b(flour|maida|sugar|rice|corn|crumbs|yeast|vinegar|baking|biscuits?|chocolate|oreo|starch|noodles|pasta|macaroni)\b/],
];

/** Where an item typed by a shop most likely belongs; the super admin can change it. */
export function guessProductCategory(name: string): ProductCategory {
  const text = name.toLowerCase();
  return CATEGORY_WORDS.find(([, words]) => words.test(text))?.[0] ?? "other";
}
