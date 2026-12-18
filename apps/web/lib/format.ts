// The restaurant's configured currency, set once by the app shell when settings load. Call sites that do not
// pass a currency (most of them) follow it instead of silently showing rupees.
let defaultCurrency = "INR";
export function setDefaultCurrency(code?: string | null): void {
  if (code && /^[A-Za-z]{3}$/.test(code)) defaultCurrency = code.toUpperCase();
}

/** The currently configured default currency ("INR" until settings load). */
export function getDefaultCurrency(): string {
  return defaultCurrency;
}

// Separators and symbol placement follow the UI language, set once by the app
// shell the same way the currency is. The initial value keeps the previous
// output (`₹1,234.00`); a Greek UI renders `1.234,00 €` instead of the English
// `€1,234.00` an `en-IN` formatter would produce.
let defaultLocale = "en-IN";
export function setDefaultLocale(locale?: string | null): void {
  if (locale) defaultLocale = locale;
}

/** The locale `formatCurrency` uses when no explicit one is passed. */
export function getDefaultLocale(): string {
  return defaultLocale;
}

export function formatCurrency(
  value: number | string,
  currency = defaultCurrency,
  locale = defaultLocale,
): string {
  const amount = typeof value === "string" ? Number(value) : value;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(amount);
}
