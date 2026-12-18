import Image from 'next/image';
import JsonLd from '../jsonld';
import PhotoMarquee from '../components/PhotoMarquee';
import { gallery } from '../photos';
import { breadcrumbSchema, pageMetadata, pageSchema, siteName } from '../site';

const desc = `Photos of the food and space at ${siteName}.`;
export const metadata = pageMetadata('Gallery', desc, '/gallery');
export default function Gallery() {
  return <><JsonLd data={[pageSchema('ImageGallery', 'Gallery', '/gallery', desc), breadcrumbSchema([['Home', '/'], ['Gallery', '/gallery']])]} />
    <section className="page-head"><div className="wrap"><h1>Gallery</h1><p className="lede">Food, drinks and the room, as they look on an ordinary day.</p></div></section>
    <section className="section moments-page" id="photos"><div className="wrap"><h2>Scrolling gallery</h2></div><PhotoMarquee label={`Scrolling photos from ${siteName}`} /></section>
    <section className="section all-photos" id="all-photos"><div className="wrap"><h2>Every photo</h2>
      <ul className="photo-wall">{gallery.map((p) => <li key={p.src}><Image src={p.src} alt={p.alt} width={p.w} height={p.h} sizes="(min-width: 900px) 33vw, (min-width: 600px) 50vw, 100vw" quality={72} loading="lazy" /></li>)}</ul></div></section></>;
}
