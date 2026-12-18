import { origin } from './site';

export default function robots() {
  return { rules: { userAgent: '*', allow: '/' }, sitemap: origin + '/sitemap.xml', host: origin };
}
