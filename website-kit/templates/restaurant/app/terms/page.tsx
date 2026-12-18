import type { Metadata } from "next";
import PageHero from "@/components/PageHero";
import { business } from "@/lib/business";
import { legal } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Terms & Conditions",
  description: "Terms & Conditions for Saffron Table Restaurant.",
  alternates: { canonical: "/terms" },
  robots: { index: true, follow: true },
};

export default function TermsPage() {
  return (
    <>
      <PageHero eyebrow="Legal" title="TERMS & CONDITIONS" />
      <section className="bg-ivory py-20 lg:py-28">
        <div className="container-editorial max-w-3xl text-[16px] leading-relaxed text-muted">
          <p>
            These Terms &amp; Conditions govern your use of {business.websiteDisplay} (the
            &ldquo;Website&rdquo;), operated by {business.fullName}. By using this Website, you
            agree to these terms.
          </p>

          <h2 className="mt-10 font-display text-2xl text-charcoal">Website Content</h2>
          <p className="mt-3">
            Menu items, prices and availability shown on this Website are for informational
            purposes and may change without notice. Where prices are not shown, please contact
            the restaurant directly for current pricing and availability.
          </p>

          <h2 className="mt-10 font-display text-2xl text-charcoal">Online Ordering and Booking</h2>
          <p className="mt-3">
            Orders and table requests placed on this Website are sent to the restaurant&rsquo;s
            kitchen and host stand through OrderRestro. They are confirmed once the restaurant
            accepts them. Prices, delivery fees and availability are set by the restaurant and may
            change. TEMPLATE NOTE: replace these terms with text reviewed for your own business.
          </p>


          <h2 className="mt-10 font-display text-2xl text-charcoal">Intellectual Property</h2>
          <p className="mt-3">
            Saffron Table name, logo and brand assets belong to {business.fullName}. Photography and
            content on this Website may not be reproduced without permission.
          </p>

          <h2 className="mt-10 font-display text-2xl text-charcoal">Limitation of Liability</h2>
          <p className="mt-3">
            While we aim to keep information on this Website accurate and up to date, we make no
            warranties about its completeness or accuracy and are not liable for any loss arising
            from reliance on it.
          </p>

          <h2 className="mt-10 font-display text-2xl text-charcoal">Contact</h2>
          <p className="mt-3">
            Questions about these terms can be directed to us at {business.phone}, by email at{" "}
            <a href={business.emailHref} className="text-orange underline underline-offset-2">
              {business.email}
            </a>
            , or via the{" "}
            <a href="/contact" className="text-orange underline underline-offset-2">
              Contact page
            </a>
            .
          </p>

          <p className="mt-10 text-[13px] text-muted/70">Effective {legal.effectiveDate}.</p>
        </div>
      </section>
    </>
  );
}
