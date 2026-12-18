export type GalleryImage = {
  src: string;
  alt: string;
  category: "The Food" | "The Space" | "The People" | "The Experience" | "The Details";
};

export const galleryImages: GalleryImage[] = [
  { src: "/images/spread-hero.webp", alt: "Curries, tandoori chicken, naan and rice spread on the table", category: "The Food" },
  { src: "/images/biryani-closeup.webp", alt: "Spiced rice topped with roasted chicken in a copper kadai", category: "The Food" },
  { src: "/images/tandoori-plate.webp", alt: "Tandoori chicken plated with onions, lemon and mint chutney", category: "The Food" },
  { src: "/images/naan-basket.webp", alt: "Freshly baked naan in a cane basket", category: "The Food" },
  { src: "/images/curry-kadai-wide.webp", alt: "Butter chicken curry served in a hammered copper kadai", category: "The Food" },
  { src: "/images/interior-curries.webp", alt: "Warm dining room at SAFFRON TABLE with pendant lighting", category: "The Space" },
  { src: "/images/staff-serving-family.webp", alt: "A guest family being served at their table", category: "The People" },
  { src: "/images/family-table.webp", alt: "A family sharing a meal and conversation at SAFFRON TABLE", category: "The People" },
  { src: "/images/staff-detail.webp", alt: "A member of the Saffron Table team bringing food to the table", category: "The People" },
  { src: "/images/family-table.webp", alt: "Shared moments over dinner at SAFFRON TABLE", category: "The Experience" },
  { src: "/images/staff-serving-family.webp", alt: "Attentive table service at SAFFRON TABLE", category: "The Experience" },
  { src: "/images/naan-basket.webp", alt: "Naan bread fresh from the tandoor, close up", category: "The Details" },
  { src: "/images/tandoori-plate.webp", alt: "Plating detail — tandoori chicken with lemon and onion", category: "The Details" },
];

export const galleryCategories: GalleryImage["category"][] = [
  "The Food",
  "The Space",
  "The People",
  "The Experience",
  "The Details",
];
