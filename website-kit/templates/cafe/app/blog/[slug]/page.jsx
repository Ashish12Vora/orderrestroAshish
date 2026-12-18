import Link from 'next/link';
import { notFound } from 'next/navigation';
import JsonLd from '../../jsonld';
import { breadcrumbSchema, origin, pageMetadata, siteName } from '../../site';
import { posts, publishedAt } from '../posts';

export function generateStaticParams() {
  return posts.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const post = posts.find((entry) => entry.slug === slug);
  if (!post) notFound();
  const metadata = pageMetadata(post.title, post.description, `/blog/${slug}`);
  return { ...metadata, openGraph: { ...metadata.openGraph, type: 'article', publishedTime: post.publishedAt || publishedAt, section: post.category } };
}

export default async function Article({ params }) {
  const { slug } = await params;
  const post = posts.find((entry) => entry.slug === slug);
  if (!post) notFound();
  const path = `/blog/${slug}`;
  const related = posts.filter((entry) => entry.slug !== slug && entry.category === post.category).slice(0, 3);
  const relatedPosts = related.length ? related : posts.filter((entry) => entry.slug !== slug).slice(0, 3);
  const articleSchema = {
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.description,
    mainEntityOfPage: new URL(path, origin).href,
    datePublished: post.publishedAt || publishedAt,
    inLanguage: 'en-IN',
    author: { '@type': 'Organization', name: siteName, url: origin },
    publisher: { '@id': new URL('/#cafe', origin).href },
  };

  return <article>
    <JsonLd data={[articleSchema, breadcrumbSchema([['Home', '/'], ['Blog', '/blog'], [post.title, path]])]} />
    <section className="page-head"><div className="wrap">
      <Link href="/blog" className="text-link">← {siteName} Blog</Link>
      <p className="article-meta">By {siteName} · <time dateTime={post.publishedAt || publishedAt}>{new Date(post.publishedAt || publishedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</time></p>
      <h1>{post.title}</h1>
      <p className="lede">{post.description}</p>
    </div></section>
    <div className="wrap section article-body">
      {post.sections.map(([heading, paragraphs]) => <section key={heading}>
        <h2>{heading}</h2>
        {paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
      </section>)}
      <div className="article-links">
        <ul>{post.links.map(([label, href]) => <li key={href}><Link href={href}>{label}</Link></li>)}</ul>
        <h2>More from {siteName}</h2><ul>{relatedPosts.map((entry) => <li key={entry.slug}><Link href={'/blog/' + entry.slug}>{entry.title}</Link></li>)}</ul>
        <p>See the <Link href="/menu">menu and prices</Link> or explore our <Link href="/gallery">photos</Link>.</p>
        <div className="actions"><Link className="button primary" href="/contact">Plan a visit</Link><Link className="button ghost dark" href="/blog">Browse all articles</Link></div>
      </div>
    </div>
  </article>;
}

