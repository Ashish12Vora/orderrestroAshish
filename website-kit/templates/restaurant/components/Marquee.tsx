import { marqueeItems } from "@/lib/business";

export default function Marquee() {
  const items = [...marqueeItems, ...marqueeItems];
  return (
    <div className="overflow-hidden border-y border-charcoal/10 bg-ivory py-6">
      <div className="flex w-max animate-marquee gap-8 motion-reduce:animate-none">
        {[0, 1].map((dup) => (
          <div key={dup} className="flex shrink-0 items-center gap-8">
            {items.map((label, i) => (
              <span key={`${dup}-${i}`} className="flex items-center gap-8">
                <span className="font-display text-2xl uppercase tracking-wide text-charcoal/80 sm:text-3xl">
                  {label}
                </span>
                <span className="text-xl text-orange">•</span>
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
