import Link from 'next/link';
import { phoneDisplay, telLink, siteName } from './site';

export const metadata = { title: 'Page not found', description: `This page could not be found at ${siteName}.`, robots: { index: false, follow: true } };
export default function NotFound() {
  return <section className="error-scene"><div className="wrap error-card"><div className="error-copy"><p className="error-number">404 · {siteName.toUpperCase()}</p><h1>This table is empty.</h1><p>The page you’re looking for isn’t here, but there’s always a place for you at ours.</p><div className="actions"><Link className="button primary" href="/">Back to home</Link><Link className="button ghost" href="/menu">See the menu</Link><a className="button ghost" href={telLink}>Call {phoneDisplay}</a></div></div></div></section>;
}
