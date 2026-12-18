import { Reveal } from "../Reveal";
import BookTableForm from "./BookTableForm";

export default function ReserveSection() {
  return (
    <section id="reserve" className="scroll-mt-24 bg-charcoal py-24 text-ivory lg:py-28">
      <div className="container-editorial flex flex-col items-center gap-10 text-center">
        <div className="flex flex-col items-center gap-4">
          <Reveal>
            <div className="flex items-center gap-3">
              <span className="rule-orange" />
              <span className="text-[13px] font-semibold uppercase tracking-[0.25em] text-orange">
                Reservations
              </span>
              <span className="rule-orange" />
            </div>
          </Reveal>
          <Reveal delay={0.06}>
            <h2 className="font-display text-[32px] leading-tight sm:text-[46px] lg:text-[54px]">
              RESERVE YOUR TABLE
            </h2>
          </Reveal>
          <Reveal delay={0.12}>
            <p className="max-w-xl text-[16px] leading-relaxed text-ivory/70 sm:text-lg">
              Planning a meal with family, friends or guests? Request a table below and our team
              will confirm shortly.
            </p>
          </Reveal>
        </div>

        <Reveal delay={0.18} className="w-full">
          <BookTableForm />
        </Reveal>
      </div>
    </section>
  );
}
