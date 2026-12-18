import { faqs } from '../components/Faq';
import { menu, origin, maps, instagram, facebook, phoneDisplay, legalName, siteName, city, region } from '../site';
import { hoursSummary } from '../hours';

/* A plain-text summary for AI assistants and search engines. Everything here comes from site.js, hours.js and Faq.jsx. */
export const dynamic = 'force-static';
export function GET() {
  const lines = [
    `# ${legalName} (${siteName})`, '',
    `> A cafe in ${city}, ${region}. Chai, coffee, momos, noodles, rolls, kebabs and coolers, cooked fresh to order.`, '',
    '## Facts', `- Hours: ${hoursSummary}.`, `- Phone / WhatsApp: ${phoneDisplay}`, `- Google Maps: ${maps}`, ...[instagram && `- Instagram: ${instagram}`, facebook && `- Facebook: ${facebook}`].filter(Boolean), '',
    '## Pages', `- [Home](${origin}/)`, `- [Menu with prices and online ordering](${origin}/menu)`, `- [FAQ](${origin}/faq)`, `- [Contact and directions](${origin}/contact)`, `- [About](${origin}/about)`, `- [Gallery](${origin}/gallery)`, `- [Blog](${origin}/blog)`, '',
    '## Menu (INR)', ...menu.map(({ name, items }) => `- ${name}: ${items.map(([n, p]) => `${n} ${p}`).join(', ')}`), '',
    '## FAQ', ...faqs.flatMap(([q, a]) => [`### ${q}`, a, '']),
  ];
  return new Response(lines.join('\n'), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
