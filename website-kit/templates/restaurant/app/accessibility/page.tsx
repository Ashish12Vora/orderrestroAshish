import type { Metadata } from "next";
import PageHero from "@/components/PageHero";
import { legal } from "@/lib/legal";
import { business } from "@/lib/business";

export const metadata: Metadata = {
  title: "Accessibility",
  description: "Accessibility statement for Saffron Table Restaurant website.",
  alternates: { canonical: "/accessibility" },
  robots: { index: true, follow: true },
};

export default function AccessibilityPage() {
  return (
    <>
      <PageHero eyebrow="Legal" title="ACCESSIBILITY" />
      <section className="bg-ivory py-20 lg:py-28">
        <div className="container-editorial max-w-3xl text-[16px] leading-relaxed text-muted">
          <p>
            {legal.entityName} wants this website to be usable by as many guests as possible,
            including people who use assistive technology.
          </p>

          <h2 className="mt-10 font-display text-2xl text-charcoal">What has been built in</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>Full keyboard navigation, with a visible focus outline on every interactive element.</li>
            <li>A skip-to-content link for keyboard and screen reader users.</li>
            <li>Text contrast that targets WCAG 2.1 AA (4.5:1 for body copy, 3:1 for large text).</li>
            <li>Scroll and reveal animation respects the operating system&rsquo;s reduced-motion preference.</li>
            <li>Meaningful alternative text on informative images; decorative images are marked as such.</li>
            <li>Menu search and category filters are operable by keyboard, with clear focus states.</li>
          </ul>

          <h2 className="mt-10 font-display text-2xl text-charcoal">Ongoing work</h2>
          <p className="mt-3">
            Accessibility is checked as pages are built and updated, rather than treated as a
            one-time audit.
          </p>

          <h2 className="mt-10 font-display text-2xl text-charcoal">Reporting an issue</h2>
          <p className="mt-3">
            If you run into a barrier using this site, please let us know what page you were on
            and what happened, by phone at {business.phone} or by email at{" "}
            <a href={business.emailHref} className="text-orange underline underline-offset-2">
              {business.email}
            </a>
            .
          </p>

          <p className="mt-10 text-[13px] text-muted/70">Effective {legal.effectiveDate}.</p>
        </div>
      </section>
    </>
  );
}
