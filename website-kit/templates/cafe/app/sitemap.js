import { posts, publishedAt } from './blog/posts';
import { navigation, origin } from './site';

const built = new Date();

export default function sitemap() {
  return [
    ...navigation.map(([, path]) => ({ url: new URL(path, origin).href, lastModified: built, changeFrequency: path === '/' || path === '/gallery' ? 'weekly' : 'monthly', priority: path === '/' ? 1 : path === '/menu' || path === '/contact' ? 0.9 : 0.7 })),
    ...['/faq', '/privacy', '/terms', '/accessibility'].map((path) => ({ url: new URL(path, origin).href, lastModified: built, changeFrequency: 'yearly', priority: 0.3 })),
    ...posts.map(({ slug }) => ({ url: new URL(`/blog/${slug}`, origin).href, lastModified: publishedAt })),
  ];
}

