import type { Metadata } from "next";
import MenuExplorer from "@/components/menu/MenuExplorer";
import HashScrollPin from "@/components/menu/HashScrollPin";
import ReserveSection from "@/components/menu/ReserveSection";

export const metadata: Metadata = {
  title: "Menu",
  description:
    "Explore the Saffron Table menu — Indian favourites, vegetarian classics, Chinese dishes, chicken, mutton, fish, rice, noodles, breads, starters and desserts.",
  alternates: { canonical: "/menu" },
};

export default function MenuPage() {
  return (
    <>
      <HashScrollPin />
      <header className="bg-charcoal pb-5 pt-[96px] text-ivory sm:pb-8 lg:pb-10 lg:pt-[120px]">
        <div className="container-editorial flex flex-col gap-1 sm:gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.28em] text-orange sm:text-[13px]">
            Menu
          </span>
          <h1 className="font-display text-[26px] leading-tight sm:text-[40px] lg:text-[52px]">
            Something for every appetite.
          </h1>
          <p className="hidden max-w-2xl text-[15px] leading-relaxed text-ivory/70 sm:block">
            Indian favourites, vegetarian classics, Chinese, chicken, mutton, fish, rice, noodles, breads and desserts.
          </p>
        </div>
      </header>

      <section id="order" className="scroll-mt-24 bg-ivory py-5 sm:py-10 lg:py-14">
        <div className="container-editorial">
          <MenuExplorer />
          <p className="mt-4 max-w-2xl border-t border-charcoal/10 pt-6 text-[14px] leading-relaxed text-muted">
            Prices and availability may change. Please contact the restaurant for current
            pricing and availability. Search, browse by category, or add dishes to your order
            below.
          </p>
        </div>
      </section>

      <ReserveSection />
    </>
  );
}
