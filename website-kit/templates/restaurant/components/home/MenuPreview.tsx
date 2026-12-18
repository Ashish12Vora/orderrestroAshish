"use client";

import SectionHeading from "../SectionHeading";
import CTAButton from "../CTAButton";
import { Reveal } from "../Reveal";
import { menuCategories } from "@/lib/menu";
import { useLiveMenu } from "@/lib/useLiveMenu";

export default function MenuPreview() {
  const live = useLiveMenu();
  // Category chips follow the POS dashboard; the built-in list only shows if
  // the POS is unreachable.
  const chips = live ? live.map((c) => ({ slug: c.id, name: c.name })) : menuCategories;
  return (
    <section className="bg-charcoal py-24 text-ivory lg:py-32">
      <div className="container-editorial">
        <SectionHeading eyebrow="The Menu" title="EXPLORE THE MENU" tone="light">
          A generous menu built for different appetites, occasions and tastes.
        </SectionHeading>

        <Reveal delay={0.1}>
          <div className="mt-14 flex flex-wrap gap-x-3 gap-y-3 border-t border-ivory/10 pt-10">
            {chips.map((c) => (
              <span
                key={c.slug}
                className="border border-ivory/15 px-5 py-2.5 text-[13px] font-semibold uppercase tracking-[0.1em] text-ivory/75 transition-colors hover:border-orange hover:text-orange"
              >
                {c.name}
              </span>
            ))}
          </div>
        </Reveal>

        <Reveal delay={0.2}>
          <div className="mt-14">
            <CTAButton href="/menu" variant="primary">
              View Full Menu
            </CTAButton>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
