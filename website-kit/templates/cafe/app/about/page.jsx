import Link from 'next/link';
import JsonLd from '../jsonld';
import Photo from '../components/Photo';
import { Directions, Menu as MenuIcon } from '../icons';
import { breadcrumbSchema, pageMetadata, pageSchema, siteName, city, region, tagline } from '../site';

const desc = `Meet ${siteName}, a casual cafe in ${city}, ${region}: ${tagline.toLowerCase()}.`;
export const metadata = pageMetadata('About', desc, '/about');

/* Replace this copy with the owner's real story: who they are, why they opened, what they cook. Keep it true. */
export default function About() {
  return <><JsonLd data={[pageSchema('AboutPage', 'About', '/about', desc), breadcrumbSchema([['Home', '/'], ['About', '/about']])]} />
    <section className="page-head"><div className="wrap"><p className="eyebrow light">About</p><h1>{tagline}</h1></div></section>
    <section className="section"><div className="wrap about-grid">
      <div className="prose">
        <p>{siteName} is a casual cafe in {city}. It is a place to sit with friends over chai, momos, a roll or a cold drink, and to stay for the conversation. (Sample text: replace with your own story.)</p>
        <p>Everything on the menu is cooked fresh when you order. Tell your guests what you cook, where the ingredients come from and what makes the place yours.</p>
        <div className="actions"><Link className="button primary" href="/contact"><Directions />Plan your visit</Link><Link className="button ghost dark" href="/menu"><MenuIcon />See the menu</Link></div>
      </div>
      <Photo slot="rooftop" sizes="(min-width: 900px) 50vw, 100vw" />
    </div>
    <div className="wrap about-pair">
      <Photo slot="nook" sizes="(min-width: 700px) 50vw, 100vw" />
      <Photo slot="interior" sizes="(min-width: 700px) 50vw, 100vw" />
    </div>
    </section></>;
}
