import CTAButton from "../CTAButton";
import { Reveal } from "../Reveal";

export default function BrandIntro() {
  return (
    <section className="bg-ivory py-24 lg:py-36">
      <div className="container-editorial grid gap-12 lg:grid-cols-12 lg:gap-8">
        <div className="lg:col-span-4">
          <Reveal>
            <div className="flex items-center gap-3">
              <span className="rule-orange" />
              <span className="text-[13px] font-semibold uppercase tracking-[0.28em] text-orange">
                Welcome to Saffron Table
              </span>
            </div>
          </Reveal>
        </div>

        <div className="flex flex-col gap-8 lg:col-span-8">
          <Reveal delay={0.05}>
            <h2 className="font-display text-[38px] leading-[1.05] text-balance text-charcoal sm:text-[52px] lg:text-[64px]">
              A PLACE FOR GOOD FOOD AND GOOD COMPANY.
            </h2>
          </Reveal>

          <div className="flex flex-col gap-5 text-[17px] leading-relaxed text-muted sm:text-lg lg:max-w-2xl">
            <Reveal delay={0.12}>
              <p>
                At Saffron Table Restaurant, we believe a meal should feel like a moment
                worth slowing down for.
              </p>
            </Reveal>
            <Reveal delay={0.2}>
              <p>
                Our menu brings together a broad selection of Indian and Chinese favourites,
                comforting vegetarian preparations, chicken, mutton and fish dishes, rice and
                noodles, breads, soups, starters, desserts and refreshing beverages.
              </p>
            </Reveal>
            <Reveal delay={0.28}>
              <p>
                Whether you&rsquo;re meeting friends, enjoying a family meal, stopping by for
                something satisfying or simply taking a break, Saffron Table is designed to give you a
                comfortable place to sit, eat and enjoy.
              </p>
            </Reveal>
          </div>

          <Reveal delay={0.34}>
            <CTAButton href="/about" variant="secondary" className="w-fit">
              Discover Our Story
            </CTAButton>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
