"use client";

import Image from "next/image";
import { useMemo, useState } from "react";
import { galleryCategories, galleryImages } from "@/lib/gallery";
import Lightbox from "./Lightbox";

export default function GalleryMasonry() {
  const [filter, setFilter] = useState<string>("All");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const filtered = useMemo(
    () => galleryImages.filter((img) => filter === "All" || img.category === filter),
    [filter]
  );

  return (
    <div>
      <div
        className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="tablist"
        aria-label="Gallery categories"
      >
        {["All", ...galleryCategories].map((c) => (
          <button type="button"
            key={c}
            role="tab"
            aria-selected={filter === c}
            onClick={() => setFilter(c)}
            className={`shrink-0 border px-4 py-2 text-[13px] font-semibold uppercase tracking-[0.1em] transition-colors ${
              filter === c
                ? "border-orange bg-orange text-white"
                : "border-charcoal/15 text-charcoal/70 hover:border-orange hover:text-orange"
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="mt-10 columns-1 gap-4 sm:columns-2 lg:columns-3 [&>*]:mb-4 [&>*]:break-inside-avoid">
        {filtered.map((img, i) => (
          <button type="button"
            key={`${img.src}-${i}`}
            onClick={() => setLightboxIndex(i)}
            className="group relative block w-full overflow-hidden bg-charcoal/5 text-left"
            aria-label={`Open image: ${img.alt}`}
          >
            <Image
              src={img.src}
              alt={img.alt}
              width={800}
              height={i % 3 === 0 ? 1000 : 600}
              sizes="(min-width: 1024px) 32vw, (min-width: 640px) 48vw, 100vw"
              className="w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
            />
            <div className="absolute inset-0 flex items-end bg-black/0 p-4 opacity-0 transition-all duration-400 group-hover:bg-black/35 group-hover:opacity-100">
              <span className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white">
                {img.category}
              </span>
            </div>
          </button>
        ))}
      </div>

      {lightboxIndex !== null && (
        <Lightbox
          images={filtered}
          index={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onNavigate={setLightboxIndex}
        />
      )}
    </div>
  );
}
