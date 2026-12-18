import Image from "next/image";
import SectionHeading from "../SectionHeading";
import { Reveal } from "../Reveal";
import { cuisineStories } from "@/lib/menu";

const images = ["/images/from-the-kitchen-menu-spread-v2.webp", "/images/interior-curries.webp", "/images/biryani-closeup.webp"];

export default function CuisineIntro() {
  return (
    <section className="bg-ivory py-24 lg:py-32">
      <div className="container-editorial">
        <SectionHeading eyebrow="From the Kitchen" title="A MENU WITH SOMETHING FOR EVERY TABLE.">
          From familiar Indian comfort food to Chinese favourites, from vegetarian classics to
          rich chicken, mutton and fish preparations, our menu is built around variety.
        </SectionHeading>
      </div>

      <div className="container-editorial mt-16 flex flex-col gap-20 lg:mt-24 lg:gap-28">
        {cuisineStories.map((story, i) => {
          const reverse = i % 2 === 1;
          const num = String(i + 1).padStart(2, "0");
          const showImage = i % 3 !== 2 || i === 0;
          const img = images[i % images.length];
          return (
            <div
              key={story.key}
              className={`grid items-center gap-8 lg:grid-cols-12 lg:gap-10 ${
                reverse ? "lg:[&>*:first-child]:order-2" : ""
              }`}
            >
              {showImage ? (
                <Reveal className={reverse ? "lg:col-span-5" : "lg:col-span-7"}>
                  <div className="relative aspect-[4/3] w-full overflow-hidden">
                    <Image
                      src={img}
                      alt={`${story.title.toLowerCase()} dishes at SAFFRON TABLE`}
                      fill
                      sizes="(min-width: 1024px) 55vw, 100vw"
                      className="object-cover transition-transform duration-700 hover:scale-105"
                    />
                  </div>
                </Reveal>
              ) : (
                <Reveal className={reverse ? "lg:col-span-5" : "lg:col-span-7"}>
                  <span className="font-display text-[160px] leading-none text-charcoal/[0.06] sm:text-[220px]">
                    {num}
                  </span>
                </Reveal>
              )}

              <Reveal
                delay={0.1}
                className={`flex flex-col gap-4 ${reverse ? "lg:col-span-7" : "lg:col-span-5"}`}
              >
                <span className="font-display text-sm text-orange">{num} /</span>
                <h3 className="font-display text-[32px] leading-tight text-charcoal sm:text-[40px]">
                  {story.title}
                </h3>
                <p className="max-w-md text-[16px] leading-relaxed text-muted sm:text-[17px]">
                  {story.text}
                </p>
                <span className="rule-thin mt-2 w-16 border-t border-charcoal/20" />
              </Reveal>
            </div>
          );
        })}
      </div>
    </section>
  );
}
