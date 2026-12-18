'use client';
import Image from 'next/image';
import { gallery } from '../photos';

/* Two rows of cafe photos drifting in opposite directions. Each row renders its photos twice so the loop is seamless;
   the second copy is hidden from assistive tech. Hover pauses it, and with
   reduced motion the rows become ordinary swipeable strips. */
function Row({ photos, reverse }) {
  return <div className={reverse ? 'marquee-row reverse' : 'marquee-row'}>
    <ul className="marquee-track">
      {[0, 1].map((copy) => photos.map((p) => (
        <li key={`${copy}-${p.src}`} className="marquee-item" aria-hidden={copy ? 'true' : undefined} style={{ aspectRatio: `${p.w} / ${p.h}` }}>
          <Image src={p.src} alt={copy ? '' : p.alt} width={p.w} height={p.h} sizes="(min-width: 900px) 340px, 60vw" quality={70}
            loading="lazy" draggable={false} />
        </li>
      )))}
    </ul>
  </div>;
}

export default function PhotoMarquee({ id, label = 'Photos from the cafe' }) {
  const half = Math.ceil(gallery.length / 2);
  return <div className="marquee" role="group" aria-label={label} id={id}>
    <Row photos={gallery.slice(0, half)} />
    <Row photos={gallery.slice(half)} reverse />
  </div>;
}
