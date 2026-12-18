import { Star } from '../icons';
import { googleRating, maps, reviews } from '../site';

const Stars = ({ n = 5 }) => <span className="stars" aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <Star key={i} size={18} className={i < Math.round(n) ? 'on' : ''} />)}</span>;

export default function Reviews() {
  if (!reviews.length) return null; // shows only once real reviews are added in site.js
  const [lead, ...rest] = reviews;
  return <section className="section reviews" id="reviews" aria-labelledby="reviews-title">
    <div className="wrap reviews-grid">
      <div className="reviews-summary">
        <p className="eyebrow">Google reviews</p>
        <h2 id="reviews-title">What guests say</h2>
        {googleRating && <p className="rating"><b>{googleRating.value}</b><span><Stars n={googleRating.value} /><small>{googleRating.count} Google reviews</small></span></p>}
        <a className="text-link" href={maps} rel="noopener">Read them on Google Maps <span aria-hidden="true">→</span></a>
      </div>
      <div className="reviews-list">
        <figure className="review review-lead">
          <blockquote><p>{lead.text}</p></blockquote>
          <figcaption><b>{lead.name}</b> · {lead.when}</figcaption>
        </figure>
        <div className="review-rest">{rest.map((r) => <figure key={r.name} className="review">
          <blockquote><p>{r.text}</p></blockquote>
          <figcaption><b>{r.name}</b>{r.tag ? ` · ${r.tag}` : ''} · {r.when}</figcaption>
        </figure>)}</div>
      </div>
    </div>
  </section>;
}
