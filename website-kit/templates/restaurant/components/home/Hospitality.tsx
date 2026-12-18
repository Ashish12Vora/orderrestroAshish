import Image from "next/image";
import { Reveal, RevealStagger, RevealItem } from "../Reveal";

const words = ["WELCOME", "SERVE", "DELIGHT"];

export default function Hospitality() {
  return (
    <section className="bg-ivory py-24 lg:py-32">
      <div className="container-editorial grid gap-12 lg:grid-cols-12 lg:gap-10">
        <Reveal className="lg:col-span-6">
          <div className="relative aspect-[4/5] w-full overflow-hidden">
            <Image
              src="/images/staff-detail.webp"
              alt="A member of the Saffron Table team serving rice and naan at the table"
              fill
              sizes="(min-width: 1024px) 45vw, 100vw"
              className="object-cover"
            />
          </div>
        </Reveal>

        <div className="flex flex-col justify-center gap-8 lg:col-span-6">
          <div className="flex items-center gap-3">
            <span className="rule-orange" />
            <span className="text-[13px] font-semibold uppercase tracking-[0.28em] text-orange">
              Hospitality
            </span>
          </div>
          <Reveal delay={0.05}>
            <h2 className="font-display text-[36px] leading-[1.08] text-charcoal sm:text-[50px] lg:text-[58px]">
              HOSPITALITY THAT FEELS WELCOMING.
            </h2>
          </Reveal>
          <div className="flex flex-col gap-4 text-[17px] leading-relaxed text-muted">
            <Reveal delay={0.12}>
              <p>
                Good hospitality is about the details — a welcoming greeting, a comfortable
                table, attentive service and a meal that arrives ready to be enjoyed.
              </p>
            </Reveal>
            <Reveal delay={0.18}>
              <p>
                At Saffron Table, we want guests to feel comfortable whether they are visiting for a
                quick meal, a family gathering or a relaxed evening with friends.
              </p>
            </Reveal>
          </div>

          <RevealStagger className="mt-4 flex flex-wrap gap-8">
            {words.map((w) => (
              <RevealItem key={w}>
                <span className="font-display text-3xl text-charcoal/85 sm:text-4xl">{w}</span>
              </RevealItem>
            ))}
          </RevealStagger>
        </div>
      </div>
    </section>
  );
}
