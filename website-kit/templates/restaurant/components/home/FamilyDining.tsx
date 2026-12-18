import Image from "next/image";
import { Reveal } from "../Reveal";

export default function FamilyDining() {
  return (
    <section className="bg-brown/[0.04] py-24 lg:py-32">
      <div className="container-editorial grid gap-12 lg:grid-cols-12 lg:gap-10">
        <div className="order-2 flex flex-col justify-center gap-6 lg:order-1 lg:col-span-5">
          <div className="flex items-center gap-3">
            <span className="rule-orange" />
            <span className="text-[13px] font-semibold uppercase tracking-[0.28em] text-orange">
              Together at the Table
            </span>
          </div>
          <Reveal delay={0.05}>
            <h2 className="font-display text-[36px] leading-[1.08] text-charcoal sm:text-[50px] lg:text-[54px]">
              MADE FOR SHARED MOMENTS.
            </h2>
          </Reveal>
          <div className="flex flex-col gap-4 text-[17px] leading-relaxed text-muted">
            <Reveal delay={0.12}>
              <p>Some meals are quick. Others become memories.</p>
            </Reveal>
            <Reveal delay={0.18}>
              <p>
                A table full of family. Friends catching up. A long conversation over dinner. A
                favourite dish shared between people.
              </p>
            </Reveal>
            <Reveal delay={0.24}>
              <p>Saffron Table is a place where food and company can come together naturally.</p>
            </Reveal>
          </div>
        </div>

        <Reveal className="order-1 lg:order-2 lg:col-span-7">
          <div className="relative aspect-[16/11] w-full overflow-hidden">
            <Image
              src="/images/family-table.webp"
              alt="A family sharing a meal together at SAFFRON TABLE"
              fill
              sizes="(min-width: 1024px) 58vw, 100vw"
              className="object-cover"
            />
          </div>
        </Reveal>
      </div>
    </section>
  );
}
