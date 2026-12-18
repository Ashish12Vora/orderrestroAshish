import CTAButton from "./CTAButton";
import { Reveal } from "./Reveal";
import { business } from "@/lib/business";

export default function LocationSection() {
  return (
    <section className="relative overflow-hidden bg-near-black py-24 text-ivory lg:py-32">
      <div
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            "linear-gradient(rgba(247,242,234,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(247,242,234,0.05) 1px, transparent 1px)",
          backgroundSize: "56px 56px",
        }}
      />
      <div className="container-editorial relative grid gap-14 lg:grid-cols-12 lg:items-center">
        <div className="flex flex-col gap-6 lg:col-span-7">
          <div className="flex items-center gap-3">
            <span className="rule-orange" />
            <span className="text-[13px] font-semibold uppercase tracking-[0.28em] text-orange">
              Location
            </span>
          </div>
          <Reveal delay={0.05}>
            <h2 className="font-display text-[36px] leading-[1.08] sm:text-[50px] lg:text-[58px]">
              FIND YOUR WAY TO Saffron Table.
            </h2>
          </Reveal>
          <Reveal delay={0.12}>
            <p className="max-w-lg text-[17px] leading-relaxed text-ivory/70 sm:text-lg">
              Planning a visit? Find us on 12 Market Road in Riverside, Exampleton, Exampleshire 000000 — easy to reach from Exampleton, Millbrook and Hartley.
            </p>
          </Reveal>
          <Reveal delay={0.18}>
            <address className="flex flex-col gap-1 text-[17px] not-italic leading-relaxed text-ivory/85">
              {business.addressLines.map((line) => (
                <span key={line}>{line}</span>
              ))}
            </address>
          </Reveal>
          <Reveal delay={0.24}>
            <CTAButton href={business.mapsUrl} variant="primary" className="w-fit" external>
              Get Directions
            </CTAButton>
          </Reveal>
        </div>

        <Reveal className="lg:col-span-5">
          <a
            href={business.mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open SAFFRON TABLE location on Google Maps"
            className="group relative flex aspect-square w-full flex-col items-center justify-center gap-4 border border-ivory/15 bg-ivory/[0.03] px-8 text-center transition-colors hover:border-orange"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="h-14 w-14 text-orange transition-transform duration-500 group-hover:-translate-y-1"
              aria-hidden="true"
            >
              <path
                d="M12 22s7-7.58 7-12.5A7 7 0 0 0 5 9.5C5 14.42 12 22 12 22zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
            </svg>
            <span className="font-display text-xl text-ivory sm:text-2xl">{business.fullName}</span>
            <span className="max-w-[26ch] text-[14px] leading-relaxed text-ivory/55">
              {business.addressSingleLine}
            </span>
            <span className="text-[13px] font-semibold uppercase tracking-[0.18em] text-orange group-hover:underline">
              View on Google Maps
            </span>
            <span className="text-[12px] text-ivory/40">
              Opens turn-by-turn directions in the Google Maps app or browser.
            </span>
            <span className="absolute inset-6 border border-dashed border-ivory/10" />
          </a>
        </Reveal>
      </div>
    </section>
  );
}
