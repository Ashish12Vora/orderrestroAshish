import Image from 'next/image';
import { photos } from '../photos';
export default function Photo({ slot, sizes = '100vw', priority = false, className = '' }) {
  const photo = photos[slot];
  if (!photo) return null;

  return <figure className={className}>
    <div className="photo" style={{ '--photo-ratio': `${photo.w} / ${photo.h}` }}>
      <Image src={photo.src} alt={photo.alt} fill sizes={sizes} preload={priority} fetchPriority={priority ? 'high' : undefined} quality={75} style={{ objectFit: 'cover', objectPosition: photo.pos }} />
    </div>
  </figure>;
}
