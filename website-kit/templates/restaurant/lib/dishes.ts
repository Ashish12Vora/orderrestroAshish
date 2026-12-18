/**
 * Dish photography + marketing copy, keyed by normalised dish name so it
 * attaches to both the static fallback menu and the live Order Restro menu
 * (prices/ids come from the POS; photos and blurbs live here).
 *
 * Rule: one photo per dish — never reuse an image across menu items.
 * Dishes without an `image` simply show the plate placeholder until a photo
 * is added to /public/images/menu (1:1, ~520px, webp).
 *
 * `badges` are editorial and owner-controlled: edit them to match what is
 * really selling. `rating` is intentionally unset — add real ratings only
 * once they come from actual customer feedback.
 */
export type DishBadge = "bestseller" | "trending" | "recommended" | "popular";

export type DishMeta = {
  description: string;
  image?: string;
  badges?: DishBadge[];
  rating?: number;
};

export function normDish(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const img = (slug: string) => `/images/menu/${slug}.webp`;

const dishes: Record<string, DishMeta> = {
  "Butter Chicken": {
    description: "Tender chicken in a rich, creamy tomato-butter gravy.",
    image: img("butter-chicken"),
    badges: ["bestseller"],
  },
  "Chicken Tikka": {
    description: "Charred, spice-marinated chicken pieces from the tandoor.",
    image: img("chicken-tikka"),
    badges: ["bestseller"],
  },
  "Chicken BBQ": {
    description: "Smoky grilled chicken served with onions and lemon.",
    image: img("chicken-bbq"),
    badges: ["trending"],
  },
  "Chicken Masala": {
    description: "Chicken simmered in a thick, spiced onion-tomato masala.",
    image: img("chicken-masala"),
  },
  "Chicken Curry": {
    description: "Homestyle chicken curry on the bone with warm spices.",
    image: img("chicken-curry"),
  },
  "Kadai Chicken": {
    description: "Chicken tossed with peppers and freshly ground kadai spices.",
    image: img("kadai-chicken"),
    badges: ["popular"],
  },
  "Veg Fried Rice": {
    description: "Wok-tossed rice with fresh vegetables and spring onion.",
    image: img("veg-fried-rice"),
    badges: ["recommended"],
  },
  "Chicken Fried Rice": {
    description: "Wok-tossed rice with chicken, egg and spring onion.",
    image: img("chicken-fried-rice"),
    badges: ["popular"],
  },
  "Chicken Chowmin": {
    description: "Stir-fried noodles with chicken strips and crisp vegetables.",
    image: img("chicken-chowmin"),
    badges: ["trending"],
  },
  "Dal Makhani": {
    description: "Slow-cooked black lentils finished with cream and butter.",
    image: img("dal-makhani"),
    badges: ["bestseller"],
  },
  "Paneer Butter Masala": {
    description: "Soft paneer cubes in a velvety tomato-butter gravy.",
    image: img("paneer-butter-masala"),
    badges: ["recommended"],
  },
  Paratha: {
    description: "Flaky, layered flatbread — crisp outside, soft within.",
    image: img("paratha"),
  },
  "Mutton Masala": {
    description: "Slow-cooked goat mutton in a deep, robust masala.",
    image: img("mutton-masala"),
    badges: ["popular"],
  },
  "Fish Fry": {
    description: "Crisp, spice-rubbed fish fry served with onion and lemon.",
    image: img("fish-fry"),
    badges: ["trending"],
  },
  "Gulab Jamun": {
    description: "Soft milk dumplings soaked in warm sugar syrup.",
    image: img("gulab-jamun"),
    badges: ["recommended"],
  },
  "Fruit Custard": {
    description: "Chilled creamy custard with fruit and pomegranate.",
    image: img("fruit-custard"),
  },
  "Ice Cream": {
    description: "Creamy scoops finished with a chocolate drizzle.",
    image: img("ice-cream"),
  },
  "Mix Veg": {
    description: "Seasonal vegetables cooked in a mildly spiced masala.",
    image: img("mix-veg"),
  },
  // Dishes still waiting for their own photo:
  Roti: { description: "Soft whole-wheat tandoor-style roti." },
  "Butter Roti": { description: "Fresh roti brushed with butter." },
  "Kadai Paneer": { description: "Paneer with capsicum in a spicy kadai masala." },
  "Mushroom Butter Masala": {
    description: "Mushrooms in a creamy tomato-butter gravy.",
  },
  "Mutton Curry": { description: "Classic goat mutton curry, slow-cooked on the bone." },
  "Bengali Mutton": { description: "Bengali-style mutton in a mustard-oil kosha." },
  "Mutton Rara": { description: "Mutton and minced mutton in a rich, thick gravy." },
  "Kadai Mutton": { description: "Mutton cooked with peppers and kadai spices." },
  "Fish Curry": { description: "Fish in a tangy, homestyle curry." },
  "Fish Malai Curry": { description: "Fish in a mild, creamy coconut-malai gravy." },
  "Tawa Fry": { description: "Fish shallow-fried on the tawa with spices." },
};

const byKey = new Map(Object.entries(dishes).map(([name, meta]) => [normDish(name), meta]));

export function dishMeta(name: string): DishMeta | undefined {
  return byKey.get(normDish(name));
}

export const badgeLabel: Record<DishBadge, string> = {
  bestseller: "Bestseller",
  trending: "Trending",
  recommended: "Recommended",
  popular: "Popular",
};

export type PromoRail = {
  key: string;
  title: string;
  kicker: string;
  cta: string;
  banner: string;
  bannerAlt: string;
  dishes: string[];
};

export const promoRails: PromoRail[] = [
  {
    key: "bestsellers",
    title: "Bestsellers",
    kicker: "Hungry Now?",
    cta: "Try Our Bestseller",
    banner: "/images/promo/curry-spread.webp",
    bannerAlt: "Butter chicken in a copper kadai with naan, dal and rice",
    dishes: ["Butter Chicken", "Chicken Tikka", "Dal Makhani"],
  },
  {
    key: "recommended",
    title: "Recommended for You",
    kicker: "Chef's Picks",
    cta: "Order Now",
    banner: "/images/promo/paneer-veg.webp",
    bannerAlt: "Paneer butter masala and mixed vegetables in copper bowls",
    dishes: ["Paneer Butter Masala", "Veg Fried Rice", "Gulab Jamun"],
  },
  {
    key: "trending",
    title: "Hot & Trending",
    kicker: "Fresh Off the Flame",
    cta: "Order This",
    banner: "/images/promo/chicken-masala.webp",
    bannerAlt: "Chicken masala with drumsticks in a black kadai",
    dishes: ["Chicken BBQ", "Chicken Chowmin", "Fish Fry"],
  },
  {
    key: "popular",
    title: "Popular Right Now",
    kicker: "Table Favourites",
    cta: "Order Now",
    banner: "/images/promo/chinese.webp",
    bannerAlt: "Hakka noodles and chilli chicken, Indo-Chinese favourites",
    dishes: ["Chicken Fried Rice", "Kadai Chicken", "Mutton Masala"],
  },
];

export function dishOrderHref(name: string): string {
  return `/menu?dish=${encodeURIComponent(name)}#order`;
}

const categoryImages: [RegExp, string][] = [
  [/chicken/i, "butter-chicken"],
  [/chowmin|chow mein|noodle|maggi/i, "chicken-chowmin"],
  [/rice|biryani/i, "veg-fried-rice"],
  [/dal|tarka|tadka/i, "dal-makhani"],
  [/roti|paratha|naan|bread/i, "paratha"],
  [/paneer/i, "paneer-butter-masala"],
  [/mushroom|veg/i, "mix-veg"],
  [/mutton|goat/i, "mutton-masala"],
  [/fish|seafood/i, "fish-fry"],
  [/dessert|sweet/i, "gulab-jamun"],
  [/mocktail|cocktail|beverage|drink|juice/i, "beverages"],
];

/** Round category thumbnail; null falls back to a plate icon. */
export function categoryImage(name: string): string | null {
  const hit = categoryImages.find(([re]) => re.test(name));
  return hit ? img(hit[1]) : null;
}
