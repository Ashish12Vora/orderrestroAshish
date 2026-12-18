import { mapEmbed, siteName } from '../site';

export default function MapEmbed({ className = '' }) {
  return <div className={`map-embed ${className}`.trim()}><iframe src={mapEmbed} title={`${siteName} on Google Maps`} width="600" height="450" loading="lazy" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" /></div>;
}
