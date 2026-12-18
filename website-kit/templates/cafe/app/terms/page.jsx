import JsonLd from '../jsonld';
import { breadcrumbSchema, legalName, pageMetadata, pageSchema, siteName, city, region, phoneDisplay, email } from '../site';

const desc = `Terms and conditions for visiting ${siteName}, ordering food and using this website.`;
export const metadata = pageMetadata('Terms & conditions', desc, '/terms');

/* TEMPLATE TEXT: have it reviewed for your own business and local law before going live. */
export default function Terms() {
  return <>
    <JsonLd data={[pageSchema('WebPage', 'Terms & conditions', '/terms', desc), breadcrumbSchema([['Home', '/'], ['Terms & conditions', '/terms']])]} />
    <section className="page-head"><div className="wrap"><p className="eyebrow light">{siteName} · {city}</p><h1>Terms &amp; conditions</h1></div></section>
    <section className="section"><div className="wrap legal">
      <h2>About these terms</h2>
      <p>This website belongs to {legalName} ("{siteName}", "we", "us"), a cafe in {city}, {region}.</p>
      <h2>Online orders</h2>
      <p>Orders placed here go straight to our kitchen. An order is confirmed when the cafe accepts it. Prices, availability and pickup times are set by the cafe and can change. You pay at the counter when you collect unless we tell you otherwise.</p>
      <h2>Photos and content</h2>
      <p>The text, logo, menu and photos on this site belong to {siteName} or are used with permission.</p>
      <h2>Contact</h2>
      <p>Questions: {phoneDisplay}{email ? `, ${email}` : ''}.</p>
    </div></section>
  </>;
}
