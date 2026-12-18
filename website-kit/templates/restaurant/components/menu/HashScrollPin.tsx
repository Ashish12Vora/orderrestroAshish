"use client";

import { useEffect } from "react";

/**
 * The menu list changes height after load (live menu replaces the static
 * one, ?dish= filters it), which pushes the initial #hash scroll off target.
 * Keep the hash target pinned to the top until the layout settles or the
 * user scrolls themselves.
 */
export default function HashScrollPin() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) return;

    const pin = () => {
      const el = document.getElementById(id);
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY - parseFloat(getComputedStyle(el).scrollMarginTop || "0");
      if (Math.abs(window.scrollY - top) > 2) window.scrollTo({ top, behavior: "instant" });
    };

    const stop = () => {
      clearInterval(timer);
      clearTimeout(limit);
      ["wheel", "touchmove", "keydown", "mousedown"].forEach((e) => window.removeEventListener(e, stop));
    };
    const timer = setInterval(pin, 100);
    const limit = setTimeout(stop, 3000);
    ["wheel", "touchmove", "keydown", "mousedown"].forEach((e) =>
      window.addEventListener(e, stop, { passive: true }),
    );
    pin();
    return stop;
  }, []);

  return null;
}
