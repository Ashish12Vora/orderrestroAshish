import { posts, publishedAt } from '../blog/posts';
import { origin, siteName } from '../site';

export const dynamic = 'force-static';

const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const date = (d) => new Date(`${d}T09:00:00+00:00`).toUTCString();

export function GET() {
  const items = [...posts].sort((a, b) => (b.publishedAt || publishedAt).localeCompare(a.publishedAt || publishedAt));
  const updated = items.length ? (items[0].publishedAt || publishedAt) : publishedAt;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
<title>${esc(siteName)} Blog</title>
<link>${origin}/blog</link>
<description>Stories and practical guides from ${esc(siteName)}.</description>
<language>en-IN</language>
<copyright>© ${new Date().getFullYear()} ${esc(siteName)}</copyright>
<lastBuildDate>${date(updated)}</lastBuildDate>
<ttl>720</ttl>
<atom:link href="${origin}/feed.xml" rel="self" type="application/rss+xml" />
<image><url>${origin}/icon.png</url><title>${esc(siteName)}</title><link>${origin}</link></image>
${items.map((p) => `<item>
<title>${esc(p.title)}</title>
<link>${origin}/blog/${p.slug}</link>
<guid isPermaLink="true">${origin}/blog/${p.slug}</guid>
<pubDate>${date(p.publishedAt || publishedAt)}</pubDate>
${p.category ? `<category>${esc(p.category)}</category>\n` : ''}<description>${esc(p.description)}</description>
</item>`).join('\n')}
</channel>
</rss>
`;
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}
