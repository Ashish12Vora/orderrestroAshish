import Image from "next/image";
import SectionHeading from "../SectionHeading";
import { Reveal } from "../Reveal";

const shots = [
  {
    src: "/images/from-the-kitchen-menu-spread-v2.webp",
    alt: "Indian and Indo-Chinese dishes spread across a table at SAFFRON TABLE",
    caption: "A table full of Saffron Table favourites",
    wrap: "lg:col-span-7",
    aspect: "aspect-[16/11]",
  },
  {
    src: "/images/tandoori-plate.webp",
    alt: "Tandoori chicken plated with naan, onions and mint chutney",
    caption: "Tandoori chicken & naan",
    wrap: "lg:col-span-5",
    aspect: "aspect-[3/4]",
  },
  {
    src: "/images/biryani-closeup.webp",
    alt: "Spiced rice topped with roasted chicken, served in a copper kadai",
    caption: "Spiced rice, roasted chicken",
    wrap: "lg:col-span-5",
    aspect: "aspect-[4/3]",
  },
  {
    src: "/images/naan-basket.webp",
    alt: "Freshly baked naan in a cane basket",
    caption: "Fresh from the tandoor",
    wrap: "lg:col-span-7",
    aspect: "aspect-[16/9]",
  },
];

export default function FoodPhotography() {
  return (
    <section className="bg-brown/[0.04] py-24 lg:py-32">
      <div className="container-editorial">
        <SectionHeading eyebrow="From Our Menu" title="A CLOSER LOOK AT THE TABLE.">
          A glimpse of the dishes guests share at Saffron Table — plated simply, served warm.
        </SectionHeading>
      </div>

      <div className="container-editorial mt-14 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-5">
        {shots.map((shot) => (
          <Reveal key={shot.src} className={shot.wrap}>
            <figure className="group relative h-full w-full overflow-hidden">
              <div className={`relative w-full ${shot.aspect}`}>
                <Image
                  src={shot.src}
                  alt={shot.alt}
                  fill
                  sizes="(min-width: 1024px) 55vw, 100vw"
                  className="object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
                <figcaption className="absolute bottom-4 left-4 translate-y-2 text-[13px] font-semibold uppercase tracking-[0.12em] text-white opacity-0 transition-all duration-500 group-hover:translate-y-0 group-hover:opacity-100">
                  {shot.caption}
                </figcaption>
              </div>
            </figure>
          </Reveal>
        ))}
      </div>

      <p className="container-editorial mt-8 text-[13px] text-muted">
        Menu items shown are for illustration. See the{" "}
        <a href="/menu" className="text-orange underline underline-offset-2">
          full menu
        </a>{" "}
        for confirmed dishes.
      </p>
    </section>
  );
}
