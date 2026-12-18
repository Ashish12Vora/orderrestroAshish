"use client";

import Image from "next/image";
import Link from "next/link";
import SectionHeading from "../SectionHeading";
import { Reveal } from "../Reveal";
import { badgeLabel, dishMeta, dishOrderHref, normDish, promoRails } from "@/lib/dishes";
import { useLiveMenu } from "@/lib/useLiveMenu";

export default function HomePromotions() {
  const live = useLiveMenu();
  // With the POS reachable, a rail only shows dishes that are on the live
  // menu (so removed dishes disappear) and uses the POS name and price.
  const liveByKey = new Map(
    (live ?? []).flatMap((c) => c.items.map((i) => [normDish(i.name), i] as const)),
  );
  const rails = promoRails
    .map((rail) => ({
      ...rail,
      dishes: live
        ? rail.dishes.flatMap((d) => {
            const item = liveByKey.get(normDish(d));
            return item ? [{ name: item.name.trim(), price: item.price }] : [];
          })
        : rail.dishes.map((d) => ({ name: d, price: null as number | null })),
    }))
    .filter((rail) => rail.dishes.length > 0);
  return (
    <section className="bg-ivory py-24 lg:py-32">
      <div className="container-editorial">
        <SectionHeading eyebrow="Hungry Now?" title="WHAT EVERYONE IS ORDERING.">
          Straight from the kitchen — the dishes our guests come back for. Pick one and order in a
          few taps.
        </SectionHeading>

        <div className="mt-16 flex flex-col gap-16 lg:gap-20">
          {rails.map((rail) => (
            <Reveal key={rail.key}>
              <div id={rail.key} className="scroll-mt-28">
                <div className="mb-6 flex items-end justify-between gap-4">
                  <div>
                    <p className="text-[12px] font-semibold uppercase tracking-[0.28em] text-orange">
                      {rail.kicker}
                    </p>
                    <h3 className="mt-1 font-display text-[28px] text-charcoal sm:text-[36px]">{rail.title}</h3>
                  </div>
                  <Link
                    href="/menu#order"
                    className="shrink-0 text-[13px] font-semibold uppercase tracking-[0.12em] text-orange underline-offset-4 hover:underline"
                  >
                    See all →
                  </Link>
                </div>

                <div className="grid gap-5 lg:grid-cols-12">
                  <div className="relative aspect-video overflow-hidden rounded-2xl bg-near-black lg:col-span-5">
                    <Image
                      src={rail.banner}
                      alt={rail.bannerAlt}
                      fill
                      sizes="(min-width: 1024px) 40vw, 100vw"
                      className="object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
                    <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4 sm:p-5">
                      <span className="font-display text-[22px] leading-tight text-ivory sm:text-[26px]">
                        {rail.title}
                      </span>
                      <Link
                        href={dishOrderHref(rail.dishes[0].name)}
                        className="shrink-0 rounded-full bg-orange px-5 py-2.5 text-[12px] font-semibold uppercase tracking-[0.12em] text-white transition-colors hover:bg-[#e55f00]"
                      >
                        {rail.cta}
                      </Link>
                    </div>
                  </div>

                  <ul className="grid grid-cols-3 gap-3 sm:gap-5 lg:col-span-7">
                    {rail.dishes.map(({ name, price }) => {
                      const meta = dishMeta(name);
                      return (
                        <li
                          key={name}
                          className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-[0_8px_24px_-16px_rgba(23,20,17,0.35)] ring-1 ring-charcoal/5"
                        >
                          <div className="relative aspect-square w-full">
                            {meta?.image && (
                              <Image
                                src={meta.image}
                                alt={name}
                                fill
                                sizes="(min-width: 1024px) 18vw, 30vw"
                                className="object-cover"
                              />
                            )}
                            {meta?.badges?.[0] && (
                              <span className="absolute left-2 top-2 rounded-full bg-orange px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-white shadow-md sm:px-2.5 sm:py-1 sm:text-[11px]">
                                {badgeLabel[meta.badges[0]]}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-1 flex-col gap-2 p-3 sm:p-4">
                            <p className="text-[14px] font-semibold leading-snug text-charcoal sm:text-[16px]">
                              {name}
                              {price != null && (
                                <span className="ml-2 font-normal text-muted">₹{price}</span>
                              )}
                            </p>
                            <p className="hidden text-[13px] leading-snug text-muted sm:line-clamp-2 sm:block">
                              {meta?.description}
                            </p>
                            <Link
                              href={dishOrderHref(name)}
                              className="mt-auto pt-1 text-[12px] font-bold uppercase tracking-[0.08em] text-orange underline-offset-4 hover:underline"
                            >
                              Order This
                            </Link>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
