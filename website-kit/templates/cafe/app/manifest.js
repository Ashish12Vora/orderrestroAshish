import { legalName, siteName, tagline } from './site';
export default function manifest() {
  return { name: legalName, short_name: siteName, description: tagline, start_url: '/', display: 'standalone', background_color: '#fff4df', theme_color: '#3a2318', lang: 'en', icons: [{ src: '/icon.png', sizes: '512x512', type: 'image/png' }] };
}
