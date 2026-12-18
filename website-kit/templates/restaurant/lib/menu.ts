export type MenuItem = {
  name: string;
  description?: string;
  halfPrice: number | null;
  fullPrice: number | null;
  price: number | null;
  vegetarian: boolean;
  available: boolean;
};

export type MenuCategory = {
  slug: string;
  name: string;
  items: MenuItem[];
};

function item(
  name: string,
  vegetarian: boolean,
  description?: string
): MenuItem {
  return {
    name,
    description,
    halfPrice: null,
    fullPrice: null,
    price: null,
    vegetarian,
    available: true,
  };
}

// Menu structure follows the restaurant's category list. Categories are
// kept CMS-ready: dish names shown here are the ones confirmed by the
// business. Categories without confirmed dishes yet are still listed
// (with their nav slug/name) so items and prices can be added later
// without changing the page structure — see /menu "coming soon" state.
export const menuCategories: MenuCategory[] = [
  { slug: "beverages", name: "Beverages", items: [] },
  { slug: "maggi", name: "Maggi", items: [] },
  { slug: "pasta", name: "Pasta", items: [] },
  {
    slug: "chicken",
    name: "Chicken",
    items: [
      item("Butter Chicken", false),
      item("Chicken Tikka", false),
      item("Chicken BBQ", false),
      item("Chicken Masala", false),
      item("Chicken Curry", false),
      item("Kadai Chicken", false),
    ],
  },
  { slug: "soup", name: "Soup", items: [] },
  {
    slug: "rice",
    name: "Rice",
    items: [item("Veg Fried Rice", true), item("Chicken Fried Rice", false)],
  },
  {
    slug: "chowmin",
    name: "Chowmin",
    items: [item("Chicken Chowmin", false)],
  },
  { slug: "chilly", name: "Chilly", items: [] },
  {
    slug: "dal-tarka",
    name: "Dal / Tarka",
    items: [item("Dal Makhani", true)],
  },
  {
    slug: "roti-paratha",
    name: "Roti / Paratha",
    items: [item("Roti", true), item("Butter Roti", true), item("Paratha", true)],
  },
  {
    slug: "paneer",
    name: "Paneer",
    items: [item("Paneer Butter Masala", true), item("Kadai Paneer", true)],
  },
  {
    slug: "mushroom",
    name: "Mushroom",
    items: [item("Mushroom Butter Masala", true)],
  },
  { slug: "egg", name: "Egg", items: [] },
  { slug: "shanghai", name: "Shanghai", items: [] },
  { slug: "vegetarian", name: "Vegetarian", items: [] },
  {
    slug: "goat-mutton",
    name: "Goat Mutton",
    items: [
      item("Mutton Curry", false),
      item("Bengali Mutton", false),
      item("Mutton Rara", false),
      item("Mutton Masala", false),
      item("Kadai Mutton", false),
    ],
  },
  {
    slug: "fish",
    name: "Fish",
    items: [
      item("Fish Curry", false),
      item("Fish Malai Curry", false),
      item("Fish Fry", false),
      item("Tawa Fry", false),
    ],
  },
  { slug: "starters", name: "Starters", items: [] },
  {
    slug: "desserts",
    name: "Desserts",
    items: [
      item("Gulab Jamun", true),
      item("Ice Cream", true),
      item("Fruit Custard", true),
    ],
  },
];

export const cuisineStories = [
  {
    key: "indian",
    title: "INDIAN",
    text: "Comforting curries, rice preparations, dals and familiar favourites made for satisfying everyday meals.",
  },
  {
    key: "chinese",
    title: "CHINESE",
    text: "Chowmin, fried rice, chilli preparations, Manchurian and Shanghai-style dishes for those craving bold flavours.",
  },
  {
    key: "tandoor",
    title: "TANDOOR & BREADS",
    text: "Roti, butter roti, paratha and other breads to complete a hearty meal.",
  },
  {
    key: "vegetarian",
    title: "VEGETARIAN",
    text: "Paneer, mushroom, mixed vegetables, dal and classic vegetarian preparations.",
  },
  {
    key: "chicken",
    title: "CHICKEN",
    text: "Chicken curry, chicken masala, butter chicken, kadai chicken, chicken tikka and more.",
  },
  {
    key: "mutton",
    title: "MUTTON",
    text: "Mutton curry, Bengali mutton, mutton rara, mutton masala, kadai mutton and other hearty preparations.",
  },
  {
    key: "fish",
    title: "FISH",
    text: "Fish curry, fish malai curry, fish fry, tawa fry and regional-style fish preparations.",
  },
  {
    key: "desserts",
    title: "DESSERTS & BEVERAGES",
    text: "Refreshing beverages and simple sweet finishes including ice cream, gulab jamun and fruit custard.",
  },
];

export const menuHighlights = [
  "Butter Chicken",
  "Chicken Tikka",
  "Chicken BBQ",
  "Paneer Butter Masala",
  "Kadai Paneer",
  "Mushroom Butter Masala",
  "Veg Fried Rice",
  "Chicken Fried Rice",
  "Chicken Chowmin",
  "Fish Malai Curry",
  "Mutton Masala",
  "Dal Makhani",
  "Roti / Paratha",
  "Gulab Jamun",
];
