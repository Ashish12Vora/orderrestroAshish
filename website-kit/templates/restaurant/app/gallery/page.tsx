import type { Metadata } from "next";
import PageHero from "@/components/PageHero";
import GalleryMasonry from "@/components/gallery/GalleryMasonry";

export const metadata: Metadata = {
  title: "Gallery",
  description:
    "A visual look at SAFFRON TABLE Hotel & Restaurant — the food, the space, the people and the experience in Riverside, Exampleshire.",
  alternates: { canonical: "/gallery" },
};

export default function GalleryPage() {
  return (
    <>
      <PageHero
        eyebrow="Gallery"
        title={
          <>
            A LOOK
            <br />
            INSIDE Saffron Table.
          </>
        }
        text="The food, the space, the people and the experience — a closer look at SAFFRON TABLE."
      />
      <section className="bg-ivory py-16 lg:py-20">
        <div className="container-editorial">
          <GalleryMasonry />
        </div>
      </section>
    </>
  );
}
