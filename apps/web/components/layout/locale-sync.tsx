"use client";

import { useEffect } from "react";
import { setDefaultLocale } from "@/lib/format";
import { LOCALE_TAGS, useI18n } from "@/lib/i18n/context";

/**
 * Points the money formatter at the current UI language on screens that have
 * no dashboard shell.
 *
 * The staff dashboard sets currency and locale from `AppShell`. Public,
 * standalone surfaces (the customer display, a kiosk, a guest bill) render
 * outside that layout, so without this they would fall back to the formatter's
 * default `en-IN` and print `€24.50` on a Greek screen instead of `24,50 €`.
 *
 * Renders nothing; it only syncs the formatter.
 */
export function LocaleSync() {
  const { locale } = useI18n();

  useEffect(() => {
    setDefaultLocale(LOCALE_TAGS[locale]);
    // Re-assert on every locale change; nothing to clean up since this is
    // module-level state owned by the formatter, not a subscription.
  }, [locale]);

  return null;
}
