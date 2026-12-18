import JsonLd from '../jsonld';
import Photo from '../components/Photo';
import Faq from '../components/Faq';
import CopyAddress from '../components/CopyAddress';
import { SocialButtons } from '../components/Social';
import { Clock, Directions, Pin, Phone, WhatsApp } from '../icons';
import MapEmbed from '../components/MapEmbed';
import { breadcrumbSchema, business, maps, mapsLabel, pageMetadata, pageSchema, phoneDisplay, telLink, whatsappLink, siteName, city, region, email } from '../site';
import { hoursNote, hoursRows, hoursShort } from '../hours';

const desc = `Find ${siteName} in ${city}, ${region}. Open daily ${hoursShort}. Call or message the cafe.`;
export const metadata = pageMetadata('Contact & directions', desc, '/contact');
export default function Contact() {
  const address = [business.streetAddress, business.landmark, city, region].filter(Boolean).join(', ');
  return <><JsonLd data={[pageSchema('ContactPage', 'Contact & directions', '/contact', desc), breadcrumbSchema([['Home', '/'], ['Contact & directions', '/contact']])]} />
    <section className="page-head"><div className="wrap"><p className="eyebrow light">Visit {siteName}</p><h1>Find us in {city}</h1><p className="lede">{address}</p></div></section>
    <section className="section"><div className="wrap visit-grid">
      <div>
        <h2 className="h3"><Clock />Opening hours</h2>
        <table className="hours"><tbody>{hoursRows().map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td>{r.hours}</td></tr>)}</tbody></table>
        <p className="note">{hoursNote}</p>
        <h2 className="h3"><Pin />Location</h2>
        <p>{address}</p>
        <MapEmbed />
        <div className="actions"><a className="button primary" href={maps} rel="noopener"><Directions />{mapsLabel}</a>{business.streetAddress && <CopyAddress text={address} />}</div>
        <h2 className="h3">Message us</h2>
        <p>Ask about holiday hours, menu availability or a celebration.</p>
        <SocialButtons />
        <div className="actions after"><a className="button primary" href={whatsappLink()} rel="noopener" target="_blank"><WhatsApp size={18} />WhatsApp us</a><a className="button ghost dark" href={telLink}><Phone size={18} />Call {phoneDisplay}</a>{email && <a className="button ghost dark" href={`mailto:${email}`}>Email us</a>}</div>
      </div>
      <Photo slot="entrance" sizes="(min-width: 900px) 45vw, 100vw" className="entrance-photo" />
    </div>
    <div className="wrap"><h2 className="faq-title">Good to know</h2><Faq /></div></section></>;
}
