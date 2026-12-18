import Link from 'next/link';
import JsonLd from './jsonld';
import Photo from './components/Photo';
import Edge from './components/Edge';
import PhotoMarquee from './components/PhotoMarquee';
import Faq, { faqs } from './components/Faq';
import OpenNow from './components/OpenNow';
import CopyAddress from './components/CopyAddress';
import Reviews from './components/Reviews';
import MenuConveyor from './components/MenuConveyor';
import { amenities } from './amenities';
import { SocialButtons } from './components/Social';
import { Clock, Pin, Menu as MenuIcon, Directions, Chat, Phone } from './icons';
import MapEmbed from './components/MapEmbed';
import { breadcrumbSchema, business, celebrate, directionsLabel, maps, mapsLabel, pageSchema, teaPrice, siteName, city, region, tagline } from './site';
import { hoursNote, hoursRows, hoursShort } from './hours';

const PAPER = '#fbf3e4', NAVY = '#3a2318';
const NIGHT = '#24150e';
const SAGE = '#e3ead7';
const INDIGO = '#3b2418';
const VISIT_PAPER = '#eee0ca';

export default function Home() {
  const address = [business.streetAddress, business.landmark, city, region].filter(Boolean).join(', ');
  const desc = `${siteName} in ${city}, ${region}: ${tagline.toLowerCase()}.`;
  return <>
    <JsonLd data={[pageSchema('WebPage', `Cafe in ${city}`, '/', desc), breadcrumbSchema([['Home', '/']]), { '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }]} />

    <section className="hero">
      <div className="wrap hero-grid">
        <div className="hero-copy">
          <p className="hero-location" data-in><Pin size={16} /> {city} · {region}</p>
          <h1 data-in>Chai, snacks<br /> and <em>slow evenings.</em></h1>
          <p className="lede" data-in>Come in for a cup of chai, a plate of momos and time to catch up. Or order online and pick it up hot.</p>
          <div className="actions" data-in>
            <Link className="button primary" href="/menu#order"><MenuIcon />Order online</Link>
            <Link className="button hero-contact" href="/menu">View menu</Link>
            <Link className="button hero-contact" href="/contact"><Phone size={18} />Contact us</Link>
            <Link className="hero-directions" href="/contact"><Directions />Plan a visit</Link>
          </div>
        </div>
        <div className="hero-image-wrap"><Photo slot="hero" priority sizes="(min-width: 1250px) 640px, (min-width: 851px) 53vw, 100vw" className="hero-photo" /><p className="hero-image-caption">A little time, well spent. <span>{siteName} · {city}</span></p></div>
      </div>
      <Edge fill={VISIT_PAPER} featured />
    </section>

    <section className="strip" aria-label="Hours and location">
      <div className="wrap strip-row">
        <p><Clock /><span><b>Every day, {hoursShort}</b><small>Local time · <OpenNow /></small></span></p>
        <p><Pin /><span><b>{city}</b><small>{region}</small></span></p>
        <p><MenuIcon /><span><b>Online ordering available</b><small><Link href="/menu#order">Order for pickup</Link></small></span></p>
        <a className="text-link" href={maps} rel="noopener"><Directions />{mapsLabel}</a>
      </div>
    </section>

    <section className="moments" id="moments" aria-labelledby="moments-title">
      <div className="wrap moments-head">
        <div><p className="eyebrow">Inside {siteName}</p><h2 id="moments-title">Fresh from the kitchen, every day</h2></div>
        <Link className="text-link" href="/gallery">All photos <span aria-hidden="true">→</span></Link>
      </div>
      <PhotoMarquee />
      <Edge fill={PAPER} />
    </section>

    <section className="section food" id="food">
      <div className="wrap food-intro">
        <Photo slot="dish" sizes="(min-width: 850px) 35vw, 100vw" className="dish-photo" />
        <div className="food-intro-copy"><p className="eyebrow">From our menu</p><h2>A little something for every table.</h2><p className="lede">From steaming momos and comforting chai to rolls, noodles and cold drinks, find something good to share. Tea starts at ₹{teaPrice}.</p></div>
      </div>
      <div className="wrap"><MenuConveyor /></div>
      <Edge fill={NAVY} />
    </section>

    <section className="roof" id="space">
      <div className="wrap">
        <div className="roof-head">
          <div><p className="eyebrow light">The space</p><h2>Settle in</h2></div>
          <p>A few words about the room, the seating and the light. Replace this with the real place and use real photos.</p>
        </div>
        <div className="roof-grid">
          <Photo slot="rooftop" sizes="(min-width: 1200px) 1120px, 100vw" className="roof-main" />
          {['nook', 'interior', 'stairs', 'mural'].map((slot) => (
            <Photo key={slot} slot={slot} sizes="(min-width: 900px) 22vw, 50vw" />
          ))}
        </div>
        <div className="actions roof-actions">
          <a className="button primary" href={celebrate} rel="noopener"><Chat />Ask about a celebration</a>
          <Link className="button ghost" href="/gallery">More photos</Link>
        </div>
      </div>
      <Edge fill={SAGE} />
    </section>

    <section className="calm" id="celebrations" aria-labelledby="calm-title">
      <div className="wrap calm-grid">
        <div className="calm-copy">
          <p className="eyebrow calm-eyebrow">Celebrations</p>
          <h2 id="calm-title">An easy place<br />for your happy days</h2>
          <p className="lede">Birthdays, small get-togethers or just a long evening with friends. Tell us the date and group size and we will plan it with you.</p>
          <ul className="amenities">{amenities.map(([title, text, Icon]) => <li key={title}><span className="amenity-icon"><Icon /></span><span><b>{title}</b>{text}</span></li>)}</ul>
          <div className="actions"><Link className="button primary calm-btn" href="/contact"><Chat />Plan a celebration</Link></div>
        </div>
        <div className="calm-photos">
          <Photo slot="cake" sizes="(min-width: 900px) 26vw, 60vw" className="calm-tall" />
          <Photo slot="celebrate" sizes="(min-width: 900px) 30vw, 80vw" className="calm-wide" />
        </div>
      </div>
      <Edge fill={PAPER} />
    </section>

    <section className="section journal-preview">
      <div className="wrap">
        <h2>From the {siteName} blog</h2>
        <p className="lede">What to order, how to plan a celebration, and news from our kitchen.</p>
        <Link className="text-link" href="/blog">Read the blog <span aria-hidden="true">→</span></Link>
      </div>
    </section>

    <Reviews />

    <section className="section visit" id="visit">
      <div className="wrap visit-grid">
        <div>
          <p className="eyebrow">Plan your visit</p><h2>Come on in</h2>
          <h3>Hours</h3>
          <table className="hours"><tbody>{hoursRows().map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td>{r.hours}</td></tr>)}</tbody></table>
          <p className="note">{hoursNote}</p>
          <h3>Find us</h3>
          <p>{address}</p>
          <MapEmbed />
          <div className="actions">
            <a className="button primary" href={maps} rel="noopener"><Directions />{mapsLabel}</a>
            {business.streetAddress && <CopyAddress text={address} />}
          </div>
          <SocialButtons className="after" />
        </div>
        <Photo slot="entrance" sizes="(min-width: 900px) 45vw, 100vw" className="entrance-photo" />
      </div>
      <div className="wrap"><h3 className="faq-title">Good to know</h3><Faq /></div>
    </section>
  </>;
}
