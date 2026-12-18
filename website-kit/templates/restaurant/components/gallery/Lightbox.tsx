"use client";

import Image from "next/image";
import { useEffect, useCallback } from "react";
import type { GalleryImage } from "@/lib/gallery";

export default function Lightbox({
  images,
  index,
  onClose,
  onNavigate,
}: {
  images: GalleryImage[];
  index: number;
  onClose: () => void;
  onNavigate: (i: number) => void;
}) {
  const goPrev = useCallback(
    () => onNavigate((index - 1 + images.length) % images.length),
    [index, images.length, onNavigate]
  );
  const goNext = useCallback(() => onNavigate((index + 1) % images.length), [index, images.length, onNavigate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") goPrev();
      if (e.key === "ArrowRight") goNext();
    };
    window.addEventListener("keydown", onKey);
    document.documentElement.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.documentElement.style.overflow = "";
    };
  }, [onClose, goPrev, goNext]);

  const current = images[index];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={current.alt}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/95 p-4 sm:p-10"
      onClick={onClose}
    >
      <button type="button"
        onClick={onClose}
        aria-label="Close"
        className="absolute right-5 top-5 text-3xl leading-none text-white/80 transition-colors hover:text-orange"
      >
        &times;
      </button>

      <button type="button"
        onClick={(e) => {
          e.stopPropagation();
          goPrev();
        }}
        aria-label="Previous image"
        className="absolute left-3 top-1/2 -translate-y-1/2 p-3 text-2xl text-white/70 transition-colors hover:text-orange sm:left-6"
      >
        ‹
      </button>

      <div
        className="relative h-[70vh] w-full max-w-4xl"
        onClick={(e) => e.stopPropagation()}
      >
        <Image src={current.src} alt={current.alt} fill sizes="90vw" className="object-contain" />
      </div>

      <button type="button"
        onClick={(e) => {
          e.stopPropagation();
          goNext();
        }}
        aria-label="Next image"
        className="absolute right-3 top-1/2 -translate-y-1/2 p-3 text-2xl text-white/70 transition-colors hover:text-orange sm:right-6"
      >
        ›
      </button>

      <p className="mt-4 text-center text-[13px] uppercase tracking-[0.14em] text-white/60">
        {current.category} — {index + 1} / {images.length}
      </p>
    </div>
  );
}
