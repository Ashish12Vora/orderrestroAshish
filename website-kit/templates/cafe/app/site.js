import { days, schedule } from './hours';

/* ============================================================================================
   THE ONE FILE TO EDIT FIRST.
   Name, contact, address, menu and schema.org data all come from here (plus hours.js and photos.js).
   The values below are an EXAMPLE cafe ("Marigold Cafe"). Replace every one with the owner's real
   details before going live. Never invent a phone number, address, opening hour, price or review.
   ============================================================================================ */
export const siteName = 'Marigold Cafe';
export const legalName = 'Marigold Cafe & Kitchen';
export const city = 'Exampleton';
export const region = 'Exampleshire';
export const tagline = 'Chai, snacks and slow evenings';
export const instagram = '';   // full URLs, or '' to hide the button
export const facebook = '';
export const maps = 'https://www.google.com/maps/search/?api=1&query=Marigold+Cafe+Exampleton';
export const reviewLink = '';  // Google "write a review" link from the Business Profile
export const mapEmbed = 'https://www.google.com/maps?q=Exampleton&output=embed';
export const navigation = [
  ['Home', '/'], ['Menu', '/menu'], ['About', '/about'], ['Gallery', '/gallery'], ['Blog', '/blog'], ['Contact', '/contact'],
];

/* Real Google reviews, quoted with permission: { name, when, text, tag? }. Leave empty until you have real ones: the section hides itself. */
export const googleRating = null;   // e.g. { value: 4.6, count: 120 }
export const reviews = [];

/* Prices in INR. Each section: [item name, price]. The live menu on /menu comes from OrderRestro; this printed copy feeds the homepage, structured data and the fallback. */
export const menu = [
  { id: 'tea-coffee', name: 'Tea & Coffee', items: [['Masala Chai', 20], ['Filter Coffee', 45], ['Lemon Tea', 25], ['Ginger Tea', 25], ['Cold Coffee', 80]] },
  { id: 'starters', name: 'Starters', items: [['Veg Momo', 60], ['Chicken Momo', 90], ['Chili Momo', 110], ['Crispy Corn', 100], ['Chicken Wings (4 pcs)', 140]] },
  { id: 'coolers', name: 'Coolers', items: [['Mint Mojito', 90], ['Blue Lagoon', 99], ['Virgin Mojito', 90], ['Green Apple Fizz', 99]] },
  { id: 'noodles', name: 'Noodles', items: [['Veg Chowmein', 90], ['Egg Chowmein', 110], ['Chicken Chowmein', 130]] },
  { id: 'rolls', name: 'Rolls', items: [['Egg Roll', 60], ['Chicken Roll', 90], ['Paneer Roll', 90]] },
  { id: 'kebabs', name: 'Kebabs', items: [['Seekh Kebab', 120], ['Chicken Tikka', 150]] },
];
/* Homepage highlights read from the menu above, so prices can never drift. */
const find = (name) => { for (const c of menu) { const i = c.items.find(([n]) => n === name); if (i) return { name: i[0], price: i[1], section: c.id }; } throw new Error('Menu item missing: ' + name); };
export const highlights = ['Veg Momo', 'Chicken Momo', 'Veg Chowmein', 'Mint Mojito'].map(find);
export const teaPrice = find('Masala Chai').price;

/* Business facts. Only verified values are emitted to structured data. Leave '' / null until confirmed. */
export const business = { telephone: '+919876543210', whatsapp: '919876543210', geo: null, mapConfirmed: false, priceRange: '₹20–₹150', postalCode: '000000', streetAddress: '12 Market Road', landmark: '' };
export const phoneDisplay = '+91 98765 43210';
export const email = 'hello@example-cafe.com';
export const telLink = 'tel:' + business.telephone;
export const whatsappMessage = 'Hi Marigold Cafe! I’d like to plan a visit. Could you tell me about today’s timings and what’s available?';
export const whatsappLink = (text = whatsappMessage) => `https://wa.me/${business.whatsapp}?text=${encodeURIComponent(text)}`;
export const directionsLabel = business.mapConfirmed ? 'Get directions' : 'Find us';
export const mapsLabel = business.mapConfirmed ? 'Get directions' : 'Open in Google Maps';
export const celebrate = whatsappLink('Hi Marigold Cafe! I’d like to ask about a celebration.');

export const origin = new URL(process.env.SITE_URL || 'https://www.example-cafe.com').origin;
const abs = (path) => new URL(path, origin).href;

export function pageMetadata(title, description, path) {
  const name = title + ' | ' + siteName;
  const image = { url: abs('/photos/spread-hero.webp'), width: 1536, height: 1024, alt: siteName };
  return {
    title, description,
    alternates: { canonical: abs(path), types: { 'application/rss+xml': abs('/feed.xml') } },
    openGraph: { title: name, description, siteName, type: 'website', url: abs(path), locale: 'en_IN', images: [image] },
    twitter: { card: 'summary_large_image', title: name, description, images: [image.url] },
  };
}

export function businessSchema() {
  return {
    '@type': ['CafeOrCoffeeShop', 'Restaurant'], '@id': abs('/#cafe'),
    name: legalName, alternateName: [siteName],
    description: `A cafe in ${city}, ${region}, serving chai, coffee, momos, noodles, rolls, kebabs and coolers.`,
    url: origin, hasMenu: abs('/menu'), logo: abs('/icon.png'), image: [abs('/photos/spread-hero.webp')],
    servesCuisine: ['Chai', 'Coffee', 'Momos', 'Noodles', 'Rolls', 'Kebabs'], currenciesAccepted: 'INR', acceptsReservations: false,
    address: { '@type': 'PostalAddress', ...(business.streetAddress && { streetAddress: business.streetAddress }), addressLocality: city, addressRegion: region, ...(business.postalCode && { postalCode: business.postalCode }), addressCountry: 'IN' },
    areaServed: { '@type': 'City', name: city },
    hasMap: maps, sameAs: [instagram, facebook].filter(Boolean),
    ...(business.telephone && { telephone: business.telephone, contactPoint: { '@type': 'ContactPoint', telephone: business.telephone, contactType: 'customer service', areaServed: 'IN', availableLanguage: ['English', 'Hindi'] } }),
    ...(business.priceRange && { priceRange: business.priceRange }),
    ...(business.geo && { geo: { '@type': 'GeoCoordinates', latitude: business.geo.lat, longitude: business.geo.lng } }),
    openingHoursSpecification: days.map((d) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: 'https://schema.org/' + d, opens: schedule[d][0], closes: schedule[d][1] })),
  };
}
/* Page-level schema: a typed WebPage node tied to the site and the cafe. */
export const pageSchema = (type, name, path, description) => ({ '@type': type, '@id': abs(path) + '#webpage', url: abs(path), name, description, inLanguage: 'en-IN', isPartOf: { '@id': abs('/#website') }, about: { '@id': abs('/#cafe') }, primaryImageOfPage: { '@type': 'ImageObject', url: abs('/photos/spread-hero.webp') } });
export const websiteSchema = () => ({ '@type': 'WebSite', '@id': abs('/#website'), url: origin, name: siteName, inLanguage: 'en-IN', publisher: { '@id': abs('/#cafe') } });
export function breadcrumbSchema(items) {
  return { '@type': 'BreadcrumbList', itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(path) })) };
}
export function menuSchema() {
  return { '@type': 'Menu', '@id': abs('/menu#menu'), name: `${siteName} menu`, description: 'Chai, coffee, momos, noodles, rolls, kebabs and coolers with prices in rupees.', url: abs('/menu'), inLanguage: 'en-IN', provider: { '@id': abs('/#cafe') },
    hasMenuSection: menu.map(({ id, name, items }) => ({ '@type': 'MenuSection', name, url: abs('/menu#' + id), hasMenuItem: items.map(([n, price]) => ({ '@type': 'MenuItem', name: n, offers: { '@type': 'Offer', price: String(price), priceCurrency: 'INR', availability: 'https://schema.org/InStock' } })) })) };
}
