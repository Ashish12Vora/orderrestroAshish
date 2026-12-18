/**
 * THE ONE FILE TO EDIT FIRST.
 *
 * Everything the site says about the restaurant comes from here: name, contact,
 * address, hours, currency, cuisines. Components, SEO metadata and the schema.org
 * JSON-LD all read from this object, so there is nothing to hunt for elsewhere.
 *
 * The values below are an EXAMPLE restaurant ("Saffron Table"). Replace every one
 * of them with the owner's real details before going live. Never invent a phone
 * number, address, opening hour or review.
 */
export const business = {
  brandName: "SAFFRON TABLE",
  fullName: "Saffron Table Restaurant",
  tagline: "Good food. Great moments.",
  /** Short line used in the footer and meta description. */
  summary: "Good food, warm hospitality and memorable moments in Riverside, Exampleshire.",

  phone: "+91 98765 43210",
  phoneHref: "tel:+919876543210",
  email: "hello@example-restaurant.com",
  emailHref: "mailto:hello@example-restaurant.com",
  whatsappHref: "https://wa.me/919876543210?text=Hello%20Saffron%20Table",

  address: {
    street: "12 Market Road, Riverside",
    locality: "Exampleton",
    region: "Exampleshire",
    postalCode: "000000",
    country: "IN",
  },
  addressLines: ["12 Market Road, Riverside, Exampleton,", "Exampleshire 000000, India"],
  addressSingleLine: "12 Market Road, Riverside, Exampleton, Exampleshire 000000, India",
  /** Paste the real Google Maps share link of the restaurant. */
  mapsUrl: "https://www.google.com/maps/search/?api=1&query=12+Market+Road+Riverside+Exampleton",
  /** Latitude/longitude from Google Maps (right-click the pin). Remove the line if unknown. */
  geo: { lat: 0, lng: 0 },
  areaServed: ["Exampleton", "Riverside", "Millbrook", "Hartley"],

  website: process.env.SITE_URL ?? "https://www.example-restaurant.com",
  websiteDisplay: "www.example-restaurant.com",

  /** ISO weekday hours for schema.org; shown in the footer and location section. */
  hours: [
    { days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], opens: "11:00", closes: "23:00" },
  ],
  hoursLabel: "Open every day, 11 AM – 11 PM",

  cuisines: ["Indian", "Chinese", "Tandoor"],
  priceRange: "₹₹",
  currency: "INR",
  locale: "en-IN",

  /** Smallest online order (food value). Set the same figure in OrderRestro (delivery zone minimum). */
  minOnlineOrder: 200,
  /** Pincodes you deliver to, shown as a hint at checkout. OrderRestro enforces the real zones. */
  deliveryPincodes: "000000",
  /** Order types the site offers. OrderRestro supports TAKEAWAY and DELIVERY from a website. */
  orderTypes: ["DELIVERY", "TAKEAWAY"] as ("DELIVERY" | "TAKEAWAY")[],

  social: {
    instagram: "",
    facebook: "",
    googleBusinessProfile: "",
    googleReviewLink: "",
  },
} as const;

export const technology = {
  orderRestro: {
    name: "OrderRestro",
    url: "https://orderrestro.nodedr.com/",
  },
} as const;

export const cuisineTags = business.cuisines.map((c) => c.toUpperCase());

export const marqueeItems = [
  business.brandName,
  "INDIAN FOOD",
  "CHINESE FOOD",
  "TANDOOR",
  "VEGETARIAN",
  "NON-VEGETARIAN",
  business.address.locality.toUpperCase(),
  business.address.region.toUpperCase(),
] as const;

/** Format a price in the restaurant's currency. */
export function money(value: number): string {
  return new Intl.NumberFormat(business.locale, {
    style: "currency",
    currency: business.currency,
    maximumFractionDigits: 0,
  }).format(value);
}
