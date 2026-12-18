import type { FAQItem } from "@/components/FAQAccordion";
import { business } from "./business";

/** Edit these to match the real restaurant. They also feed the FAQPage schema. */
export const faqItems: FAQItem[] = [
  { q: `Where is ${business.fullName}?`, a: `We are located at ${business.addressSingleLine}.` },
  { q: `How can I contact ${business.brandName}?`, a: `Call us on ${business.phone}, or use the contact form on our Contact page.` },
  { q: "How can I get directions?", a: "Use the Get Directions button anywhere on this website. It opens our exact location on Google Maps." },
  { q: "What food do you serve?", a: "A broad menu of Indian and Chinese dishes, vegetarian and non-vegetarian, with chicken, fish, rice, noodles, breads, starters and desserts." },
  { q: "Do you have vegetarian food?", a: "Yes. Vegetarian dishes are marked on the menu, including paneer, dal and vegetable preparations." },
  { q: "Can I order online?", a: "Yes. Open the Menu page, add dishes, and choose delivery or pickup. Your order reaches our kitchen immediately and we confirm it by phone if needed." },
  { q: "Can I book a table online?", a: "Yes. Use Book a Table on the Menu page. Parties above the online limit are asked to call us so we can arrange seating." },
  { q: "How much does delivery cost, and where do you deliver?", a: `Delivery fees and areas are set by the restaurant (${business.deliveryPincodes}). Enter your pincode at checkout to see the fee before you order.` },
  { q: "What payment methods do you accept?", a: "Pay at the counter or on delivery. Ask us about UPI and cards." },
];
