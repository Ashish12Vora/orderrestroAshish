import Link from 'next/link';
import JsonLd from '../jsonld';
import { breadcrumbSchema, pageMetadata, pageSchema, siteName, city } from '../site';
import { posts } from './posts';

export const metadata = pageMetadata(`${siteName} Blog`, `Stories and practical guides from ${siteName} in ${city}: what to order, how to plan a celebration and news from the kitchen.`, '/blog');

export default function Blog() {
  return <>
    <JsonLd data={[pageSchema('CollectionPage', 'Blog', '/blog', `Notes on food and drinks from ${siteName}.`), breadcrumbSchema([['Home', '/'], ['Blog', '/blog']])]} />
    <section className="page-head"><div className="wrap">
      <h1>{siteName} Blog</h1>
      <p className="lede">What to order, how to plan a celebration, and news from our kitchen in {city}.</p>
      <p><a className="text-link" href="/feed.xml">Subscribe with RSS</a></p>
    </div></section>
    <section className="section"><div className="wrap blog-list">
      {posts.map((post) => <article key={post.slug} className="blog-card">
        <p className="article-meta">{post.category}</p>
        <h2><Link href={`/blog/${post.slug}`}>{post.title}</Link></h2>
        <p>{post.description}</p>
      </article>)}
    </div></section>
  </>;
}
