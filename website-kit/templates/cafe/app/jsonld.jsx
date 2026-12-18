export default function JsonLd({ data }) {
  const graph = { '@context': 'https://schema.org', '@graph': [].concat(data) };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(graph).replace(/</g, '\\u003c') }} />;
}
