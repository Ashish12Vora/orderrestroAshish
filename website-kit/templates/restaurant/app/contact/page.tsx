import type { Metadata } from "next";
import { Suspense } from "react";
import PageHero from "@/components/PageHero";
import CTAButton from "@/components/CTAButton";
import ContactForm from "@/components/ContactForm";
import LocationSection from "@/components/LocationSection";
import FAQAccordion from "@/components/FAQAccordion";
import SectionHeading from "@/components/SectionHeading";
import { Reveal } from "@/components/Reveal";
import { business } from "@/lib/business";
import { faqItems } from "@/lib/faq";

export const metadata: Metadata = {
  title: "Contact",
  description:
    "Contact Saffron Table Restaurant in Riverside, Exampleshire — call, get directions or send an enquiry.",
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return (
    <>
      <PageHero
        eyebrow="Come Say Hello"
        title={
          <>
            WE&rsquo;D LOVE
            <br />
            TO WELCOME YOU.
          </>
        }
        text="Whether you want to ask about the menu, find your way to the restaurant, enquire about a stay or simply speak with the team, we're here to help."
      />

      <section className="bg-ivory py-20 lg:py-28">
        <div className="container-editorial grid gap-16 lg:grid-cols-12">
          <div className="flex flex-col gap-10 lg:col-span-5">
            <Reveal>
              <div>
                <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-muted">Phone</p>
                <a href={business.phoneHref} className="mt-2 block font-display text-3xl text-charcoal hover:text-orange">
                  {business.phone}
                </a>
              </div>
            </Reveal>
            <Reveal delay={0.06}>
              <div>
                <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-muted">Address</p>
                <address className="mt-2 flex flex-col gap-0.5 text-[18px] not-italic leading-relaxed text-charcoal">
                  {business.addressLines.map((line) => (
                    <span key={line}>{line}</span>
                  ))}
                </address>
              </div>
            </Reveal>
            <Reveal delay={0.12}>
              <div className="flex flex-wrap gap-4">
                <CTAButton href={business.phoneHref} variant="primary">
                  Call Now
                </CTAButton>
                <CTAButton href={business.mapsUrl} variant="secondary" external>
                  Get Directions
                </CTAButton>
                <CTAButton href={business.whatsappHref} variant="secondary" external>
                  WhatsApp Us
                </CTAButton>
              </div>
            </Reveal>
          </div>

          <div className="lg:col-span-7">
            <Reveal>
              <Suspense fallback={null}>
                <ContactForm />
              </Suspense>
            </Reveal>
          </div>
        </div>
      </section>

      <LocationSection />

      <section className="bg-ivory py-24 lg:py-32">
        <div className="container-editorial max-w-3xl">
          <SectionHeading eyebrow="FAQ" title="QUESTIONS, ANSWERED." />
          <div className="mt-12">
            <FAQAccordion items={faqItems} />
          </div>
        </div>
      </section>
    </>
  );
}
