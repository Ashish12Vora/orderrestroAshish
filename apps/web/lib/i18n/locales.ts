// Supported UI languages (2026-09-27). Adding a language: add its code
// here, drop a matching dictionary file in ./dictionaries, and it shows up
// in the language switcher automatically — no other code changes needed.
export const LOCALES = ["en", "es", "fr", "el"] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_LABELS: Record<Locale, string> = {
  en: "English",
  es: "Español",
  fr: "Français",
  el: "Ελληνικά",
};

// BCP-47 tag per UI language, for anything that formats data rather than
// text: money (`Intl.NumberFormat`), dates and numbers. The UI language decides
// separators and symbol placement, so a Greek screen shows `1.234,00 €` and not
// the English `€1,234.00`.
export const LOCALE_TAGS: Record<Locale, string> = {
  en: "en-GB",
  es: "es-ES",
  fr: "fr-FR",
  el: "el-GR",
};

export const DEFAULT_LOCALE: Locale = "en";

export function isLocale(value: string | null | undefined): value is Locale {
  return !!value && (LOCALES as readonly string[]).includes(value);
}
