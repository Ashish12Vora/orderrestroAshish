import { Reveal } from "./Reveal";

export default function PageHero({
  eyebrow,
  title,
  text,
}: {
  eyebrow: string;
  title: React.ReactNode;
  text?: string;
}) {
  return (
    <section className="relative overflow-hidden bg-charcoal pb-20 pt-40 text-ivory lg:pb-28 lg:pt-52">
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          backgroundImage:
            "radial-gradient(circle at 20% 20%, rgba(255,106,0,0.18), transparent 40%), radial-gradient(circle at 80% 60%, rgba(198,146,74,0.15), transparent 45%)",
        }}
      />
      <div className="container-editorial relative flex flex-col gap-6">
        <Reveal>
          <div className="flex items-center gap-3">
            <span className="rule-orange" />
            <span className="text-[13px] font-semibold uppercase tracking-[0.28em] text-orange">
              {eyebrow}
            </span>
          </div>
        </Reveal>
        <Reveal delay={0.08}>
          <h1 className="max-w-4xl font-display text-[44px] leading-[1.05] text-balance sm:text-[60px] lg:text-[84px]">
            {title}
          </h1>
        </Reveal>
        {text && (
          <Reveal delay={0.16}>
            <p className="max-w-xl text-[17px] leading-relaxed text-ivory/70 sm:text-lg">{text}</p>
          </Reveal>
        )}
      </div>
    </section>
  );
}
