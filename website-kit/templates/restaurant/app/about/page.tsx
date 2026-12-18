import type { Metadata } from "next";
import Image from "next/image";
import PageHero from "@/components/PageHero";
import SectionHeading from "@/components/SectionHeading";
import { Reveal } from "@/components/Reveal";
import CTAButton from "@/components/CTAButton";
import { business } from "@/lib/business";

export const metadata: Metadata = {
  title: "About Us",
  description:
    "Saffron Table Restaurant is a hospitality destination in Riverside, Exampleshire, serving Indian, Chinese, vegetarian and non-vegetarian food, with online ordering and table booking.",
  alternates: { canonical: "/about" },
};

const diningOptions = [
  {
    num: "01",
    title: "RESTAURANT DINING",
    text: "A broad menu, comfortable surroundings and a relaxed atmosphere for everyday dining.",
  },
  {
    num: "02",
    title: "FAMILY DINING",
    text: "An easy place to gather around a table and enjoy different dishes together.",
  },
  {
    num: "03",
    title: "GROUP DINING",
    text: "With vegetarian and non-vegetarian choices across multiple categories, groups can explore a varied menu.",
  },
  {
    num: "04",
    title: "ONLINE ORDERS",
    text: "Order online for home delivery within our service area, or collect your order from the restaurant.",
  },
];

const values = [
  { num: "01", title: "HOSPITALITY", text: "Every guest deserves to feel welcome." },
  {
    num: "02",
    title: "VARIETY",
    text: "Different people come to the table with different tastes. Our menu reflects that.",
  },
  { num: "03", title: "COMFORT", text: "A good meal should be enjoyed in a comfortable environment." },
  {
    num: "04",
    title: "CARE",
    text: "From food presentation to service, small details shape the experience.",
  },
  {
    num: "05",
    title: "CONSISTENCY",
    text: "We aim to provide a dependable experience for guests returning to Saffron Table.",
  },
  {
    num: "06",
    title: "COMMUNITY",
    text: "Saffron Table is part of the local dining experience in Riverside and the surrounding area.",
  },
];

const timeline = [
  { step: "ARRIVE", text: "Step into a warm and welcoming dining environment." },
  { step: "CHOOSE", text: "Explore a broad menu covering familiar favourites and different cuisines." },
  { step: "SHARE", text: "Enjoy the table with family, friends or guests." },
  { step: "RELAX", text: "Take your time and enjoy the experience." },
];

export default function AboutPage() {
  return (
    <>
      <PageHero
        eyebrow="About Saffron Table"
        title={
          <>
            A WARM PLACE
            <br />
            TO EAT, MEET
            <br />
            &amp; UNWIND.
          </>
        }
      />

      <section className="bg-ivory py-24 lg:py-32">
        <div className="container-editorial grid gap-12 lg:grid-cols-12 lg:gap-10">
          <Reveal className="lg:col-span-5">
            <div className="relative aspect-[4/5] w-full overflow-hidden">
              <Image
                src="/images/interior-curries.webp"
                alt="Restaurant interior and curries served at SAFFRON TABLE in Riverside, Exampleshire"
                fill
                sizes="(min-width: 1024px) 42vw, 100vw"
                className="object-cover"
              />
            </div>
          </Reveal>
          <div className="flex flex-col justify-center gap-5 text-[17px] leading-relaxed text-muted sm:text-lg lg:col-span-7">
            <Reveal>
              <p>
                Saffron Table Restaurant is a hospitality destination in Riverside, Exampleshire,
                bringing together a broad food menu and a welcoming dining environment.
              </p>
            </Reveal>
            <Reveal delay={0.08}>
              <p>
                The restaurant offers a varied selection of Indian and Chinese dishes, along with
                vegetarian and non-vegetarian preparations, chicken, mutton, fish, rice, noodles,
                breads, soups, starters, desserts and beverages. Guests can
                order online for delivery or pickup, or book a table, straight from our menu.
              </p>
            </Reveal>
            <Reveal delay={0.16}>
              <p>
                Our goal is straightforward: make it easy for guests to find food they enjoy and
                a comfortable place to enjoy it.
              </p>
            </Reveal>
          </div>
        </div>
      </section>

      <section className="bg-charcoal py-24 text-ivory lg:py-32">
        <div className="container-editorial max-w-4xl">
          <SectionHeading
            eyebrow="Our Philosophy"
            title="FOOD IS ONLY ONE PART OF THE EXPERIENCE."
            tone="light"
          />
          <div className="mt-10 flex flex-col gap-4 text-[17px] leading-relaxed text-ivory/70 sm:text-lg">
            <Reveal delay={0.1}>
              <p>A restaurant is also about the atmosphere around the food.</p>
            </Reveal>
            <Reveal delay={0.16}>
              <p>
                It is the welcome at the door. The first plate arriving at the table. The
                conversation between friends. The comfort of sitting down after a long day. The
                feeling of being able to stay for one more cup of tea.
              </p>
            </Reveal>
            <Reveal delay={0.22}>
              <p>That is the kind of experience we want Saffron Table to provide.</p>
            </Reveal>
          </div>
        </div>
      </section>

      <section className="bg-ivory py-24 lg:py-32">
        <div className="container-editorial">
          <SectionHeading eyebrow="Values" title="WHAT GUIDES Saffron Table." />
          <div className="mt-14 grid grid-cols-1 gap-x-10 gap-y-14 sm:grid-cols-2 lg:grid-cols-3">
            {values.map((v) => (
              <Reveal key={v.num}>
                <div className="flex flex-col gap-3 border-t border-charcoal/15 pt-6">
                  <span className="font-display text-sm text-orange">{v.num}</span>
                  <h3 className="font-display text-2xl text-charcoal">{v.title}</h3>
                  <p className="text-[16px] leading-relaxed text-muted">{v.text}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-charcoal py-24 text-ivory lg:py-32">
        <div className="container-editorial">
          <SectionHeading
            eyebrow="Ways To Dine"
            title="HOSPITALITY, BUILT AROUND YOUR EXPERIENCE."
            tone="light"
          />
          <div className="mt-14 flex flex-col divide-y divide-ivory/10">
            {diningOptions.map((s) => (
              <Reveal key={s.num}>
                <div className="grid gap-4 py-10 lg:grid-cols-12 lg:items-center lg:gap-8">
                  <span className="font-display text-4xl text-orange lg:col-span-2">{s.num}</span>
                  <h3 className="font-display text-2xl text-ivory sm:text-3xl lg:col-span-4">
                    {s.title}
                  </h3>
                  <p className="text-[16px] leading-relaxed text-ivory/70 lg:col-span-6 lg:text-[17px]">
                    {s.text}
                  </p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-brown/[0.05] py-24 lg:py-32">
        <div className="container-editorial">
          <SectionHeading eyebrow="The Experience" title="ARRIVE. CHOOSE. SHARE. RELAX." />
          <div className="mt-16 grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-4">
            {timeline.map((t, i) => (
              <Reveal key={t.step} delay={i * 0.08}>
                <div className="flex flex-col gap-4">
                  <span className="font-display text-6xl text-charcoal/10">{String(i + 1).padStart(2, "0")}</span>
                  <h3 className="font-display text-xl text-charcoal">{t.step}</h3>
                  <p className="text-[15px] leading-relaxed text-muted">{t.text}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-ivory py-20 text-center">
        <div className="container-editorial flex flex-col items-center gap-6">
          <h2 className="font-display text-[32px] text-charcoal sm:text-[42px]">
            Come and see for yourself.
          </h2>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <CTAButton href="/menu">Explore Menu &amp; Order Online</CTAButton>
            <CTAButton href="/menu#reserve" variant="secondary">
              Book a Table
            </CTAButton>
          </div>
          <p className="text-[15px] leading-relaxed text-muted">
            Visit us on 12 Market Road, Riverside, Exampleton, Exampleshire 000000.
          </p>
          <p className="mt-4 text-[15px] leading-relaxed text-muted">
            For enquiries, call us directly:{" "}
            <a href={business.phoneHref} className="font-semibold text-orange hover:underline">
              {business.phone}
            </a>
          </p>
        </div>
      </section>
    </>
  );
}
