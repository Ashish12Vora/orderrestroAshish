import JsonLd from '../jsonld';
import { breadcrumbSchema, legalName, pageMetadata, pageSchema, siteName, city, region, phoneDisplay, email } from '../site';

const desc = `How ${siteName} works to make its website and cafe welcoming for everyone, and how to tell us about a barrier.`;
export const metadata = pageMetadata('Accessibility statement', desc, '/accessibility');

/* TEMPLATE TEXT: describe only what has really been checked. */
export default function Accessibility() {
  return <>
    <JsonLd data={[pageSchema('WebPage', 'Accessibility statement', '/accessibility', desc), breadcrumbSchema([['Home', '/'], ['Accessibility statement', '/accessibility']])]} />
    <section className="page-head"><div className="wrap"><p className="eyebrow light">{siteName} · {city}</p><h1>Accessibility statement</h1></div></section>
    <section className="section"><div className="wrap legal">
      <p>We want everyone to be able to use this website. Pages use semantic headings, labelled form fields, keyboard-friendly controls, readable contrast and reduced-motion support.</p>
      <p>If something does not work for you, tell us at {phoneDisplay}{email ? ` or ${email}` : ''} and we will fix it or help you another way.</p>
    </div></section>
  </>;
}
