import Image from "next/image";
import Link from "next/link";
import OrderRestroCTA from "../OrderRestroCTA";
import { Reveal } from "../Reveal";
import { business, cuisineTags } from "@/lib/business";

export default function Hero() {
  return (
    <section className="relative flex min-h-[92svh] items-end overflow-hidden bg-near-black lg:min-h-[100svh]">
      <Image
        src="/images/spread-hero.webp"
        alt="A copper kadai of butter chicken, tandoori chicken, naan and fried rice on a table at SAFFRON TABLE"
        fill
        priority
        sizes="100vw"
        className="object-cover object-center"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/20" />
      <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/10 to-transparent" />

      <div className="container-editorial relative grid w-full gap-10 pb-24 pt-48 lg:grid-cols-12 lg:pb-28 lg:pt-56">
        <div className="flex flex-col gap-6 lg:col-span-8">
          <Reveal>
            <span className="text-[13px] font-semibold uppercase tracking-[0.32em] text-orange">
              {business.fullName}
            </span>
          </Reveal>

          <Reveal delay={0.1}>
            <h1 className="font-display text-[52px] leading-[0.98] text-ivory text-balance sm:text-[76px] lg:text-[104px]">
              GOOD FOOD.
              <br />
              GREAT
              <br />
              MOMENTS.
            </h1>
          </Reveal>

          <Reveal delay={0.2}>
            <p className="max-w-lg text-[17px] leading-relaxed text-ivory/75 sm:text-lg">
              Welcome to Saffron Table Restaurant — a warm and welcoming destination for
              satisfying food, relaxed dining and memorable moments in Riverside, Exampleshire.
            </p>
          </Reveal>

          <Reveal delay={0.3}>
            <div className="mt-2 flex flex-wrap gap-4">
              <OrderRestroCTA intent="order" variant="primary" />
              <OrderRestroCTA intent="book" variant="ghost-light" />
            </div>
          </Reveal>

          <Reveal delay={0.36}>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] font-semibold uppercase tracking-[0.12em] text-ivory/65">
              <Link href="/menu" className="underline-offset-4 transition-colors hover:text-orange hover:underline">
                Explore Menu
              </Link>
              <a
                href={business.mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline-offset-4 transition-colors hover:text-orange hover:underline"
              >
                Get Directions
              </a>
            </div>
          </Reveal>

          <Reveal delay={0.4}>
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-[12px] font-semibold uppercase tracking-[0.2em] text-ivory/55">
              {cuisineTags.map((tag, i) => (
                <span key={tag} className="flex items-center gap-3">
                  {tag}
                  {i < cuisineTags.length - 1 && <span className="text-orange">•</span>}
                </span>
              ))}
            </div>
          </Reveal>
        </div>
      </div>

      <div className="absolute bottom-8 left-1/2 hidden -translate-x-1/2 flex-col items-center gap-3 text-ivory/60 sm:flex">
        <span className="text-[11px] uppercase tracking-[0.3em]">Scroll to Explore</span>
        <span className="h-12 w-px overflow-hidden bg-ivory/20">
          <span className="block h-full w-full origin-top animate-[scaleY_2.4s_ease-in-out_infinite] bg-orange" />
        </span>
      </div>
    </section>
  );
}
