import CTAButton from "../CTAButton";
import { Reveal } from "../Reveal";
import { business } from "@/lib/business";

export default function FinalCTA() {
  return (
    <section className="bg-ivory py-28 lg:py-36">
      <div className="container-editorial flex flex-col items-center gap-8 text-center">
        <Reveal>
          <h2 className="font-display text-[44px] leading-[1.02] text-charcoal sm:text-[64px] lg:text-[88px]">
            YOUR TABLE
            <br />
            AWAITS.
          </h2>
        </Reveal>
        <Reveal delay={0.1}>
          <p className="max-w-xl text-[17px] leading-relaxed text-muted sm:text-lg">
            Come for the food. Stay for the atmosphere. Leave with a good memory.
          </p>
        </Reveal>
        <Reveal delay={0.2}>
          <div className="flex flex-wrap justify-center gap-4">
            <CTAButton href="/menu" variant="primary">
              Explore Menu
            </CTAButton>
            <CTAButton href={business.phoneHref} variant="secondary">
              Call Us
            </CTAButton>
            <CTAButton href={business.mapsUrl} variant="secondary" external>
              Get Directions
            </CTAButton>
          </div>
        </Reveal>
        <Reveal delay={0.3}>
          <a href={business.phoneHref} className="text-lg font-semibold text-charcoal hover:text-orange">
            {business.phone}
          </a>
        </Reveal>
      </div>
    </section>
  );
}
