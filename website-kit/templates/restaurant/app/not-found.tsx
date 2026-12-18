import type { Metadata } from "next";
import CTAButton from "@/components/CTAButton";
import { Reveal } from "@/components/Reveal";

export const metadata: Metadata = {
  title: "Page Not Found",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <section className="relative flex min-h-[80vh] flex-col items-center justify-center overflow-hidden bg-charcoal px-6 py-32 text-center text-ivory">
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          backgroundImage:
            "radial-gradient(circle at 25% 30%, rgba(255,106,0,0.18), transparent 40%), radial-gradient(circle at 75% 70%, rgba(198,146,74,0.15), transparent 45%)",
        }}
      />
      <div className="relative flex flex-col items-center gap-6">
        <Reveal>
          <span className="font-display text-[110px] leading-none text-orange sm:text-[160px]">
            404
          </span>
        </Reveal>
        <Reveal delay={0.08}>
          <h1 className="max-w-xl font-display text-[32px] leading-tight text-balance sm:text-[46px]">
            LOOKS LIKE THIS TABLE ISN&rsquo;T HERE.
          </h1>
        </Reveal>
        <Reveal delay={0.16}>
          <p className="max-w-md text-[16px] leading-relaxed text-ivory/65">
            The page you&rsquo;re looking for may have moved. Let&rsquo;s get you back to Saffron Table.
          </p>
        </Reveal>
        <Reveal delay={0.24}>
          <div className="mt-4 flex flex-wrap justify-center gap-4">
            <CTAButton href="/" variant="primary">
              Go Home
            </CTAButton>
            <CTAButton href="/menu" variant="ghost-light">
              View Menu
            </CTAButton>
            <CTAButton href="/contact" variant="ghost-light">
              Contact Us
            </CTAButton>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
