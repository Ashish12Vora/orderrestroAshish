import { Fragment } from 'react';
import Link from 'next/link';
import JsonLd from '../jsonld';
import MenuConveyor from '../components/MenuConveyor';
import Photo from '../components/Photo';
import { CartPanel, OrderBar, OrderProvider, Qty } from '../components/OrderKit';
import { liveMenu } from '../lib/orderrestro.mjs';
import { breadcrumbSchema, celebrate, menu as staticSections, menuSchema, pageMetadata, pageSchema, siteName, city } from '../site';

const categoryImages = { 'tea-coffee': '/photos/menu-tea-coffee.webp', starters: '/photos/momos-platter.webp', coolers: '/photos/chai-glass.webp', noodles: '/photos/spread-hero.webp', rolls: '/photos/menu-rolls.webp', kebabs: '/photos/menu-kebabs.webp' };

const desc = `${siteName} menu with prices: chai, coffee, momos, noodles, rolls, kebabs and coolers. Order online for pickup. ${city}.`;
export const metadata = pageMetadata('Menu & prices', desc, '/menu');

export const dynamic = 'force-dynamic';
export default async function Menu() {
  const live = await liveMenu();
  const items = live ? Object.fromEntries(staticSections.flatMap((s) => s.items.map(([n]) => [n, live.get(n)])).filter(([, v]) => v)) : null;
  const sections = staticSections.map((s) => ({ ...s, items: s.items.map(([n, p]) => { const lv = live?.get(n); const names = lv?.allergenInformation?.enabled ? lv.allergenInformation.results.filter((r) => r.state === 'PRESENT' || r.state === 'MAY_CONTAIN').map((r) => r.name) : (lv?.allergens ?? []); return [n, lv?.price ?? p, lv?.paused, lv?.description ?? null, names.length ? `Contains: ${names.join(', ')}` : null]; }) }));
  const Shell = items ? OrderProvider : Fragment;
  return <Shell {...(items ? { items } : {})}><JsonLd data={[pageSchema('WebPage', 'Menu & prices', '/menu', desc), menuSchema(), breadcrumbSchema([['Home', '/'], ['Menu', '/menu']])]} />
    <section className="page-head"><div className="wrap"><p className="eyebrow light">{siteName} · {city}</p><h1>Menu &amp; prices</h1>
      <p className="lede">All prices are in rupees (₹); availability can change, so message us if you’re planning a big order.</p>
      <nav className="chips" aria-label="Menu categories">{sections.map((s) => <a key={s.id} href={'#' + s.id}>{s.name}</a>)}<a href="#parties">Parties</a></nav>
    </div></section>
    <section className="section"><div className="wrap"><MenuConveyor /></div><div className="wrap menu-grid">
      {sections.map((s) => <section className="menu-block" id={s.id} key={s.id}><img className="menu-category-image" src={categoryImages[s.id]} alt="" loading="lazy" /><h2>{s.name}</h2>
        <ul className="priced">{s.items.map(([n, p, paused, desc, allergen]) => <li key={n}><span>{n}{desc && <small className="menu-desc"> — {desc}</small>}{allergen && <small className="menu-allergens"> {allergen}</small>}{paused && <small> (unavailable now)</small>}</span><span className="dots" aria-hidden="true" /><b><span className="sr">Rupees </span>₹{p}</b><Qty name={n} /></li>)}</ul></section>)}
    </div>
    {items && <div className="wrap order-wrap"><CartPanel /></div>}
    <div className="wrap feature-stack">
      <section className="feature" id="parties"><div className="feature-photo"><Photo slot="celebrate" sizes="(min-width: 850px) 40vw, 100vw" /></div>
        <div className="feature-copy"><p className="eyebrow">Birthdays, get-togethers &amp; more</p><h2>Planning a party?</h2>
          <p className="feature-lead">Tell us the date and how many people are coming.</p>
          <p>We cook everything fresh to order. (Sample text: describe your real party options and prices here, or remove this section.)</p>
          <a className="button primary dark-text" href={celebrate} rel="noopener">Ask on WhatsApp</a></div></section>
    </div>
    <div className="wrap actions after"><Link className="button ghost dark" href="/contact">Plan your visit</Link></div>
    {items && <OrderBar />}
    </section></Shell>;
}
