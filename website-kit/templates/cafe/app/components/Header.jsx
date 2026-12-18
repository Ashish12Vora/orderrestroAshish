import Link from 'next/link';
import NavLinks from './NavLinks';
import MobileNav from './MobileNav';
import { navigation, siteName, city } from '../site';

export default function Header() {
  return <header className="site-header"><div className="wrap header-row">
    <Link href="/" className="brand" aria-label={`${siteName} · ${city}, home`}><img src="/icon.png" alt="" width="44" height="44" /><span>{siteName.split(' ')[0]}<small>Cafe · {city}</small></span></Link>
    <nav className="desktop-nav" aria-label="Main navigation"><NavLinks items={navigation} /></nav>
    <MobileNav items={navigation} />
  </div></header>;
}
