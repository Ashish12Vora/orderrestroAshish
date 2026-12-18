import Link from 'next/link';
import { SocialIcons } from './Social';
import { hoursRows, hoursNote } from '../hours';
import { business, navigation, maps, mapsLabel, siteName, legalName, phoneDisplay, telLink, whatsappLink, city, region, tagline } from '../site';
import { Phone, WhatsApp } from '../icons';

const legal = [['Privacy policy', '/privacy'], ['Terms & conditions', '/terms'], ['Accessibility', '/accessibility'], ['RSS feed', '/feed.xml']];

export default function Footer() {
  return <footer><div className="wrap foot-grid">
    <div className="foot-brand">
      <Link href="/" aria-label={siteName + ', home'}><img src="/icon.png" alt="" width="96" height="96" /></Link>
      <p className="foot-name">{legalName}</p>
      <p className="foot-about">{tagline}. Everything is cooked fresh when you order.</p>
      <p>{[business.streetAddress, business.landmark, city, region].filter(Boolean).join(', ')}</p>
      <p><a className="foot-link" href={maps} rel="noopener">{mapsLabel}</a></p>
      <p className="foot-contact"><a href={telLink}><Phone size={16} />{phoneDisplay}</a><a href={whatsappLink()} rel="noopener" target="_blank"><WhatsApp size={16} />WhatsApp</a></p>
      <SocialIcons />
    </div>
    <nav aria-label="Explore"><h2>Explore</h2><ul>{navigation.map(([l, h]) => <li key={h}><Link href={h}>{l}</Link></li>)}<li><Link href="/faq">FAQ</Link></li></ul></nav>
    <div><h2>Hours</h2>{hoursRows().map((r) => <p key={r.label}>{r.label}, {r.hours}</p>)}<p className="foot-note">{hoursNote}</p></div>
    <nav aria-label="Legal"><h2>Legal &amp; feeds</h2><ul>{legal.map(([l, h]) => <li key={h}>{h.endsWith('.xml') ? <a href={h}>{l}</a> : <Link href={h}>{l}</Link>}</li>)}</ul></nav>
  </div>
  <div className="foot-bottom"><div className="wrap credit">
    <p>© {new Date().getFullYear()} {legalName}.</p>
    <p className="credit-links">{legal.map(([l, h]) => h.endsWith('.xml') ? <a key={h} href={h}>RSS</a> : <Link key={h} href={h}>{l.split(' ')[0]}</Link>)}<Link href="/faq">FAQ</Link></p>
    <p className="credit-love">Online ordering by <a href="https://orderrestro.nodedr.com/" rel="noopener">OrderRestro</a></p>
  </div></div></footer>;
}
