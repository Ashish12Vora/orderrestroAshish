import JsonLd from '../jsonld';
import { breadcrumbSchema, legalName, pageMetadata, pageSchema, siteName, city, region, phoneDisplay, email } from '../site';

const desc = `What ${siteName} collects through its website, why, and how to ask us to delete it.`;
export const metadata = pageMetadata('Privacy policy', desc, '/privacy');

/* TEMPLATE TEXT: have it reviewed for your own business and local law before going live. */
export default function Privacy() {
  return <>
    <JsonLd data={[pageSchema('WebPage', 'Privacy policy', '/privacy', desc), breadcrumbSchema([['Home', '/'], ['Privacy policy', '/privacy']])]} />
    <section className="page-head"><div className="wrap"><p className="eyebrow light">{siteName} · {city}</p><h1>Privacy policy</h1>
      <p className="lede">We collect very little. This page says exactly what, and what we do with it.</p></div></section>
    <section className="section"><div className="wrap legal">
      <h2>Who is responsible</h2>
      <p>{legalName}, {city}, {region}, runs this website.</p>
      <h2>What we collect</h2>
      <ul>
        <li><b>Online orders.</b> Your name, mobile number and the items you order, sent to the cafe's OrderRestro system so the kitchen can prepare your order. We use them only to make and hand over your order.</li>
        <li><b>Server logs.</b> Our host may record your IP address and the pages you open for security and to keep the site running.</li>
      </ul>
      <h2>Who sees it</h2>
      <p>The cafe's staff. We do not sell your information. Google Maps is embedded on some pages and has its own privacy policy.</p>
      <h2>Your choices</h2>
      <p>To see or delete the details of an order, contact us at {phoneDisplay}{email ? ` or ${email}` : ''}.</p>
    </div></section>
  </>;
}
