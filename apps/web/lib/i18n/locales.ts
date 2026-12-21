// The staff, guest and kiosk language pickers use this list. Each language needs a
// dictionary in ./dictionaries and a loader in context.tsx. A matching ./staff catalog
// is optional: staff-only screens fall back to English, per message, until one exists.
//
// The first twenty languages are the most widely spoken ones that restaurants serve, in
// order of reach; Greek follows for the markets where a Greek menu is the norm. Names are written in the language itself so a guest can find theirs.
export const LOCALES = [
  "en", "zh", "hi", "es", "fr", "ar", "bn", "pt", "ru", "ur",
  "id", "de", "ja", "mr", "te", "tr", "ta", "vi", "ko", "it", "el",
] as const;
export type Locale = (typeof LOCALES)[number];

// BCP 47 tags used for dates, numbers, currency and the lang attribute. The -u-nu-latn
// extension keeps Western digits where the regional default would switch scripts, so
// prices, table numbers and printed receipts read the same as the figures staff type.
export const LOCALE_TAGS: Record<Locale, string> = {
  en: "en-GB",
  zh: "zh-CN",
  hi: "hi-IN",
  es: "es-ES",
  fr: "fr-FR",
  ar: "ar-AE-u-nu-latn",
  bn: "bn-IN-u-nu-latn",
  pt: "pt-BR",
  ru: "ru-RU",
  ur: "ur-PK",
  id: "id-ID",
  de: "de-DE",
  ja: "ja-JP",
  mr: "mr-IN-u-nu-latn",
  te: "te-IN",
  tr: "tr-TR",
  ta: "ta-IN",
  vi: "vi-VN",
  ko: "ko-KR",
  it: "it-IT",
  el: "el-GR",
};

export const LOCALE_LABELS: Record<Locale, string> = {
  en: "English",
  zh: "中文（简体）",
  hi: "हिन्दी",
  es: "Español",
  fr: "Français",
  ar: "العربية",
  bn: "বাংলা",
  pt: "Português (Brasil)",
  ru: "Русский",
  ur: "اردو",
  id: "Bahasa Indonesia",
  de: "Deutsch",
  ja: "日本語",
  mr: "मराठी",
  te: "తెలుగు",
  tr: "Türkçe",
  ta: "தமிழ்",
  vi: "Tiếng Việt",
  ko: "한국어",
  it: "Italiano",
  el: "Ελληνικά",
};

/** Languages written right to left; the page direction flips for them. */
const RTL_LOCALES: readonly Locale[] = ["ar", "ur"];

export function localeDirection(locale: Locale): "ltr" | "rtl" {
  return RTL_LOCALES.includes(locale) ? "rtl" : "ltr";
}

export const DEFAULT_LOCALE: Locale = "en";

export function isLocale(value: string | null | undefined): value is Locale {
  return !!value && (LOCALES as readonly string[]).includes(value);
}

// The language a guest-facing screen (the kiosk) opens in for a branch in this country,
// before anyone has chosen one. Countries not listed open in English, which every guest
// can switch away from with the language button.
const COUNTRY_LOCALE: Record<string, Locale> = {
  CN: "zh", TW: "zh", HK: "zh", SG: "en",
  IN: "en", PK: "ur", BD: "bn",
  ES: "es", MX: "es", AR: "es", CO: "es", CL: "es", PE: "es",
  FR: "fr", BE: "fr",
  BR: "pt", PT: "pt",
  RU: "ru", ID: "id", DE: "de", AT: "de", JP: "ja", TR: "tr", VN: "vi", KR: "ko", IT: "it", GR: "el", CY: "el",
  AE: "en", SA: "ar", EG: "ar",
};

export function localeForCountry(country: string | null | undefined): Locale {
  return COUNTRY_LOCALE[(country ?? "").toUpperCase()] ?? DEFAULT_LOCALE;
}

/** The date/number/currency tag for a branch: English in the US reads $13.61, not US$13.61. */
export function localeTagFor(locale: Locale, country: string | null | undefined): string {
  if (locale === "en" && (country ?? "").toUpperCase() === "US") return "en-US";
  return LOCALE_TAGS[locale];
}
