import { DM_Sans, Fraunces } from 'next/font/google';
import { businessSchema, origin, pageMetadata, siteName, websiteSchema, city, region, tagline } from './site';
import Header from './components/Header';
import Footer from './components/Footer';
import JsonLd from './jsonld';
import Motion from './components/Motion';
import './styles.css';

const fraunces = Fraunces({ subsets: ['latin'], variable: '--font-display', display: 'swap', axes: ['opsz'] });
const dmSans = DM_Sans({ subsets: ['latin'], variable: '--font-body', display: 'swap' });

export const metadata = {
  metadataBase: new URL(origin),
  ...pageMetadata(`Cafe in ${city}`, `${siteName} in ${city}, ${region}: ${tagline.toLowerCase()}. Order online for pickup.`, '/'),
  title: { default: `${siteName} | Cafe in ${city}`, template: '%s | ' + siteName },
  applicationName: siteName,
  keywords: [siteName, `cafe in ${city}`, `chai in ${city}`, `momos in ${city}`, `order food online ${city}`],
  authors: [{ name: siteName }], creator: siteName, formatDetection: { telephone: false },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1, 'max-video-preview': -1 } },
  icons: { icon: [{ url: '/icon.png', type: 'image/png', sizes: '512x512' }], apple: [{ url: '/apple-icon.png', sizes: '180x180' }] },
  category: 'restaurant',
};
/* Static string, no user input: marks the page as animated before first paint so hero text can start hidden. */
const MOTION_FLAG = "try{if(!matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.add('motion')}catch(e){}";
export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#3a2318' };

export default function Layout({ children }) {
  return (
    <html lang="en-IN" className={`${fraunces.variable} ${dmSans.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: MOTION_FLAG }} /></head>
      <body>
        <JsonLd data={[businessSchema(), websiteSchema()]} />
        <a className="skip" href="#main">Skip to content</a>
        <Header />
        <main id="main">{children}</main>
        <Footer />
        <Motion />
      </body>
    </html>
  );
}


