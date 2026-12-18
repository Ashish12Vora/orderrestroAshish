import { teaPrice, phoneDisplay, siteName, city, region } from '../site';
import { hoursSummary, hoursNote } from '../hours';

/* Edit to match the real cafe: only answers the owner has confirmed. These also feed the FAQPage schema on /faq. */
export const faqs = [
  [`What is ${siteName}?`, `${siteName} is a cafe in ${city}, ${region}. It serves chai, coffee, momos, noodles, rolls, kebabs and coolers, cooked fresh when you order.`],
  [`Where is ${siteName}?`, `${siteName} is in ${city}, ${region}. Open the Google Maps link on this site for turn-by-turn directions.`],
  [`When is ${siteName} open?`, `${hoursSummary}. ${hoursNote}`],
  ['What is on the menu and how much does it cost?', `Tea starts at ₹${teaPrice}. There are also momos, noodles, rolls, kebabs and coolers. See the full menu with prices on the Menu page.`],
  ['Is there vegetarian food?', 'Yes. Vegetarian dishes are on every section of the menu. Ask the team if you want to check an ingredient.'],
  ['Can I order online for pickup?', 'Yes. Open the Menu page, add items and place your order. The kitchen sees it straight away and you pay at the counter when you collect.'],
  ['Can I host a birthday or party?', 'Yes. Message us on WhatsApp with your date and group size and we will confirm.'],
  ['Do I need a reservation?', 'Walk-ins are welcome during opening hours. For a celebration or a larger group, send a message first.'],
  [`How can I contact ${siteName}?`, `Call or WhatsApp ${phoneDisplay}.`],
];
export default function Faq({ open = false }) {
  return <div className="faq">{faqs.map(([q, a]) => <details key={q} open={open || undefined}><summary>{q}</summary><p>{a}</p></details>)}</div>;
}
