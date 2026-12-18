"use client";

import { useEffect, useState } from "react";
import { fetchLiveMenu, type LiveMenuCategory } from "./orderRestro";

/**
 * The restaurant's current menu from the POS dashboard.
 * `undefined` while loading, `null` if the POS could not be reached (callers
 * then keep their built-in fallback content).
 */
export function useLiveMenu(): LiveMenuCategory[] | null | undefined {
  const [menu, setMenu] = useState<LiveMenuCategory[] | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    fetchLiveMenu().then((live) => {
      if (!cancelled) setMenu(live && live.length > 0 ? live : null);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return menu;
}
