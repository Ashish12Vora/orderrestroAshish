import { business } from "@/lib/business";
import { faqItems } from "@/lib/faq";

const DAY: Record<string, string> = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };

/** schema.org graph: Restaurant + Organization + WebSite + FAQPage, all driven by lib/business.ts. */
export default function JsonLd() {
  const site = business.website.replace(/\/$/, "");
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Restaurant",
        "@id": `${site}/#restaurant`,
        name: business.fullName,
        alternateName: business.brandName,
        description: business.summary,
        telephone: business.phone,
        email: business.email,
        url: site,
        image: `${site}/images/spread-hero.webp`,
        priceRange: business.priceRange,
        servesCuisine: business.cuisines,
        currenciesAccepted: business.currency,
        hasMenu: `${site}/menu`,
        acceptsReservations: true,
        address: {
          "@type": "PostalAddress",
          streetAddress: business.address.street,
          addressLocality: business.address.locality,
          addressRegion: business.address.region,
          postalCode: business.address.postalCode,
          addressCountry: business.address.country,
        },
        ...(business.geo.lat || business.geo.lng
          ? { geo: { "@type": "GeoCoordinates", latitude: business.geo.lat, longitude: business.geo.lng } }
          : {}),
        hasMap: business.mapsUrl,
        areaServed: business.areaServed,
        openingHoursSpecification: business.hours.map((h) => ({
          "@type": "OpeningHoursSpecification",
          dayOfWeek: h.days.map((d) => DAY[d]),
          opens: h.opens,
          closes: h.closes,
        })),
        sameAs: Object.values(business.social).filter(Boolean),
      },
      { "@type": "Organization", "@id": `${site}/#organization`, name: business.fullName, url: site, telephone: business.phone },
      { "@type": "WebSite", "@id": `${site}/#website`, name: business.fullName, url: site, publisher: { "@id": `${site}/#organization` } },
      {
        "@type": "FAQPage",
        mainEntity: faqItems.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
