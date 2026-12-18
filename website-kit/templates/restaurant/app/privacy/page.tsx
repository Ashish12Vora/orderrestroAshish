import type { Metadata } from "next";
import PageHero from "@/components/PageHero";
import { business } from "@/lib/business";
import { legal } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Privacy Policy for Saffron Table Restaurant.",
  alternates: { canonical: "/privacy" },
  robots: { index: true, follow: true },
};

export default function PrivacyPage() {
  return (
    <>
      <PageHero eyebrow="Legal" title="PRIVACY POLICY" />
      <section className="bg-ivory py-20 lg:py-28">
        <div className="container-editorial max-w-3xl text-[16px] leading-relaxed text-muted">
          <p>
            This Privacy Policy explains how {business.fullName} (&ldquo;Saffron Table&rdquo;,
            &ldquo;we&rdquo;, &ldquo;us&rdquo;) handles information when you visit{" "}
            {business.websiteDisplay} or contact us through this website.
          </p>

          <h2 className="mt-10 font-display text-2xl text-charcoal">Information We Collect</h2>
          <p className="mt-3">
            When you use the Contact form on this website, we ask for your name, phone number,
            email address (optional) and message so we can respond to your enquiry. Submitting
            the form opens WhatsApp with your details pre-filled, sent directly to our team&rsquo;s
            phone number — we do not store this information on a server or database.
          </p>

          <h2 className="mt-10 font-display text-2xl text-charcoal">How We Use Information</h2>
          <p className="mt-3">
            Any information you share is used only to respond to your enquiry — for example, to
            confirm a booking request, answer a question about the menu, or discuss a stay
            enquiry. We do not sell or share your information with third parties for marketing
            purposes.
          </p>

          <h2 className="mt-10 font-display text-2xl text-charcoal">Cookies &amp; Analytics</h2>
          <p className="mt-3">
            This website does not use advertising cookies. If analytics tools are added in the
            future to understand website usage, this policy will be updated accordingly.
          </p>

          <h2 className="mt-10 font-display text-2xl text-charcoal">Third-Party Links</h2>
          <p className="mt-3">
            This website links to third-party services including Google Maps and WhatsApp. Your
            use of those services is governed by their own privacy policies.
          </p>

          <h2 className="mt-10 font-display text-2xl text-charcoal">Online Ordering and Table Booking</h2>
          <p className="mt-3">
            Online orders and table bookings are processed by OrderRestro, the restaurant management
            system we run ourselves. The name, phone number, delivery address and order details you
            submit are used only to prepare, deliver and confirm your order or booking. TEMPLATE
            NOTE: replace this policy with text reviewed for your own business and local law.
          </p>

          <h2 className="mt-10 font-display text-2xl text-charcoal">Contact</h2>
          <p className="mt-3">
            Questions about this policy can be directed to us at {business.phone}, by email at{" "}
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
