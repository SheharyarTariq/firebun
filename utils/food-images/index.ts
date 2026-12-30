/**
 * The ready-made pictures a shop can put on its menu items. They ship with the app in
 * `public/assets/food/<key>.webp` (168px, about 5 KB each; licence beside them), so they need
 * no storage service and the installed app keeps them on the phone.
 *
 * `menu_items.image_url` stores the path. Phones cache these files for good, so a changed
 * picture needs a new key, and a key that is in use must never be removed.
 */

export const FOOD_IMAGE_GROUPS = ["Meals", "Sides", "Drinks", "Fruit", "Sweet"] as const;
export type FoodImageGroup = (typeof FOOD_IMAGE_GROUPS)[number];

export interface FoodImage {
  key: string;
  label: string;
  group: FoodImageGroup;
  /** Words in an item's name that suggest this picture; the picker's search reads them too. */
  words: string[];
}

const image = (group: FoodImageGroup, key: string, label: string, ...words: string[]): FoodImage => ({
  key,
  label,
  group,
  words,
});

export const FOOD_IMAGES: FoodImage[] = [
  image("Meals", "burger", "Burger", "burger", "hamburger", "bun", "slider", "zinger"),
  image("Meals", "pizza", "Pizza", "pizza", "calzone"),
  image("Meals", "wrap", "Wrap", "wrap", "roll", "tortilla", "burrito"),
  image("Meals", "shawarma", "Shawarma", "shawarma", "shwarma", "doner", "gyro", "pita"),
  image("Meals", "sandwich", "Sandwich", "sandwich", "club", "panini", "toast"),
  image("Meals", "hot-dog", "Hot dog", "hotdog", "dog", "sausage"),
  image("Meals", "taco", "Taco", "taco", "quesadilla", "nachos"),
  image("Meals", "chicken", "Chicken", "chicken", "wing", "broast", "drumstick", "leg", "piece", "tikka", "boti"),
  image("Meals", "meat", "Meat", "meat", "kebab", "kabab", "mutton", "bbq", "ribs"),
  image("Meals", "steak", "Steak", "steak", "beef"),
  image("Meals", "fish", "Fish", "fish"),
  image("Meals", "shrimp", "Prawn", "prawn", "shrimp"),
  image("Meals", "pasta", "Pasta", "pasta", "spaghetti", "macaroni", "lasagna", "lasania", "lazania", "alfredo"),
  image("Meals", "noodles", "Noodles", "noodle", "chowmein", "ramen"),
  image("Meals", "biryani", "Biryani", "biryani", "pulao", "karahi", "handi"),
  image("Meals", "rice", "Rice & curry", "curry", "qorma", "korma", "daal", "manchurian"),
  image("Meals", "plain-rice", "Rice", "rice"),
  image("Meals", "soup", "Soup", "soup", "haleem", "nihari"),
  image("Meals", "egg", "Egg", "egg", "omelette", "omelet"),
  image("Meals", "deal", "Deal", "deal", "offer", "combo"),

  image("Sides", "fries", "Fries", "fries", "chips", "wedges"),
  image("Sides", "nuggets", "Nuggets", "nugget", "bites", "pops", "popper", "tender", "strips"),
  image("Sides", "salad", "Salad", "salad", "coleslaw", "vegetable"),
  image("Sides", "dip", "Dip", "dip", "sauce", "mayo", "ketchup", "raita", "chutney"),
  image("Sides", "cheese", "Cheese", "cheese", "topping"),
  image("Sides", "chilli", "Chilli", "chilli", "chili", "jalapeno"),
  image("Sides", "paratha", "Paratha", "paratha", "naan", "roti", "chapati"),
  image("Sides", "bread", "Bread", "bread"),
  image("Sides", "dumpling", "Samosa", "samosa", "dumpling", "momo", "patties"),
  image("Sides", "corn", "Corn", "corn"),
  image("Sides", "popcorn", "Popcorn", "popcorn"),

  image("Drinks", "soft-drink", "Cold drink", "drink", "cola", "coke", "pepsi", "sprite", "fanta", "7up", "dew", "soda", "water"),
  image("Drinks", "shake", "Shake", "shake", "milkshake", "smoothie", "frappe"),
  image("Drinks", "juice", "Juice", "juice", "margarita", "mocktail", "falsa"),
  image("Drinks", "milk", "Milk", "milk", "lassi", "doodh"),
  image("Drinks", "tea", "Tea", "tea", "chai", "kehwa"),
  image("Drinks", "coffee", "Coffee", "coffee", "latte", "cappuccino", "espresso"),

  image("Fruit", "mango", "Mango", "mango"),
  image("Fruit", "banana", "Banana", "banana"),
  image("Fruit", "apple", "Apple", "apple"),
  image("Fruit", "strawberry", "Strawberry", "strawberry"),
  image("Fruit", "orange", "Orange", "orange", "kinnow", "malta"),
  image("Fruit", "pineapple", "Pineapple", "pineapple"),
  image("Fruit", "peach", "Peach", "peach"),
  image("Fruit", "blueberry", "Blueberry", "blueberry", "berry"),
  image("Fruit", "grapes", "Grapes", "grape"),
  image("Fruit", "watermelon", "Watermelon", "watermelon"),
  image("Fruit", "cherry", "Cherry", "cherry"),
  image("Fruit", "lemon", "Lemon", "lemon", "lemonade"),
  image("Fruit", "lime", "Lime", "lime", "mint"),
  image("Fruit", "carrot", "Carrot", "carrot"),

  image("Sweet", "ice-cream", "Ice cream", "icecream", "sundae", "kulfi", "scoop"),
  image("Sweet", "soft-serve", "Cone", "cone"),
  image("Sweet", "cake", "Cake", "cake", "pastry", "cheesecake"),
  image("Sweet", "chocolate", "Chocolate", "chocolate", "brownie"),
  image("Sweet", "cookie", "Cookie", "cookie", "biscuit"),
  image("Sweet", "doughnut", "Doughnut", "doughnut", "donut"),
  image("Sweet", "cupcake", "Cupcake", "cupcake", "muffin"),
  image("Sweet", "pancakes", "Pancakes", "pancake"),
  image("Sweet", "waffle", "Waffle", "waffle"),
];

export const foodImagePath = (key: string) => `/assets/food/${key}.webp`;

const BY_PATH = new Map(FOOD_IMAGES.map((i) => [foodImagePath(i.key), i]));
const BY_WORD = new Map(FOOD_IMAGES.flatMap((i) => i.words.map((w) => [w, i] as const)));

/** Everything `image_url` may be set to: the browser never gets to store an address of its own. */
export const FOOD_IMAGE_PATHS = [...BY_PATH.keys()];

export const foodImageLabel = (path: string | null) => (path ? BY_PATH.get(path)?.label : undefined);

/** Say little about what it looks like, so any more telling word in the name wins over them. */
const VAGUE = new Set(["juice", "shake", "milkshake", "smoothie", "drink", "deal", "offer", "combo", "piece", "bun", "mint"]);

/**
 * The picture for a piece of text. The last word that names a food decides, because that is
 * the dish: PIZZA FRIES are fries, a ZINGER CHEESE ROLL is a roll.
 */
function matchText(text: string): FoodImage | undefined {
  const words = text.toLowerCase().replace(/ice[\s-]+cream/g, "icecream").split(/[^a-z0-9]+/);
  let vague: FoodImage | undefined;
  for (const word of words.reverse()) {
    const known = [word, word.replace(/s$/, ""), word.replace(/es$/, ""), word.replace(/ies$/, "y")].find((w) => BY_WORD.has(w));
    if (!known) continue;
    if (!VAGUE.has(known)) return BY_WORD.get(known);
    vague ??= BY_WORD.get(known);
  }
  return vague;
}

interface SuggestInput {
  name: string;
  kind: "single" | "deal";
  description?: string | null;
  categoryName?: string;
}

/** The picture an item most likely wants, or null when nothing in its name says. */
export function suggestFoodImage({ name, kind, description, categoryName }: SuggestInput): string | null {
  let match = matchText(name);
  if (kind === "deal") {
    // "DEAL 3" says nothing; the first thing in "1 Small Pizza, 1 Regular Fries" does.
    const main = (description ?? "").split(/[,+&\n]/).map(matchText).find(Boolean);
    if (!match || match.key === "deal") match = main ?? BY_WORD.get("deal");
  }
  match ??= matchText(categoryName ?? "");
  return match ? foodImagePath(match.key) : null;
}
