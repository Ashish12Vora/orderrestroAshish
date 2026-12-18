import { Instagram, Facebook } from '../icons';
import { facebook, instagram, siteName } from '../site';

/* Buttons only render for the networks that have a URL in site.js. */
export function SocialButtons({ className = '' }) {
  if (!instagram && !facebook) return null;
  return <div className={'actions ' + className}>
    {instagram && <a className="button ghost" href={instagram} rel="noopener"><Instagram />Instagram</a>}
    {facebook && <a className="button ghost" href={facebook} rel="noopener"><Facebook />Facebook</a>}
  </div>;
}
export function SocialIcons() {
  if (!instagram && !facebook) return null;
  return <div className="social-icons">
    {instagram && <a href={instagram} rel="noopener" aria-label={`${siteName} on Instagram`}><Instagram size={22} /></a>}
    {facebook && <a href={facebook} rel="noopener" aria-label={`${siteName} on Facebook`}><Facebook size={22} /></a>}
  </div>;
}
