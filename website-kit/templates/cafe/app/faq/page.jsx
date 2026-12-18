import JsonLd from '../jsonld';
import Link from 'next/link';
import Faq, { faqs } from '../components/Faq';
import { breadcrumbSchema, maps, pageMetadata, pageSchema, siteName, city } from '../site';

export const metadata = pageMetadata(`FAQ: hours, location, menu and ordering`, `Answers about ${siteName} in ${city}: opening hours, location, menu prices, vegetarian food, online ordering and parties.`, '/faq');
export default function FaqPage() {
  return <><JsonLd data={[pageSchema('FAQPage', `${siteName} FAQ`, '/faq', `Answers about ${siteName}.`), breadcrumbSchema([['Home', '/'], ['FAQ', '/faq']]), { '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }]} />
    <section className="section"><div className="wrap">
      <p className="eyebrow">Good to know</p><h1>Questions about {siteName}</h1>
      <p>Quick answers about timings, location, food and ordering.</p>
      <Faq open />
      <p><a className="text-link" href={maps} rel="noopener">Open in Google Maps →</a> · <Link className="text-link" href="/contact">Contact us →</Link></p>
    </div></section></>;
}
