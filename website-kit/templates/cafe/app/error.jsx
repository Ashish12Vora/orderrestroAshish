'use client';
export default function Error({ reset }) {
  return <section className="wrap section"><p className="eyebrow">Something went wrong</p><h1>We spilled the chai.</h1>
    <p className="lead">The page hit a snag. Please try again.</p><div className="actions"><button type="button" className="button" onClick={reset}>Try again</button><a className="button outline" href="/">Back to home</a></div></section>;
}
