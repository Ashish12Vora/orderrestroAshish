// Phone identity helpers for the POS customer lookup. Stored numbers may
// be formatted any way, so identity compares on digits only: the last 10
// digits when there are at least 10, else the full digit string when
// there are at least 6. Mirrors the backend rules in common/phone.ts.

export function phoneDigits(raw: string | null | undefined): string {
  return (raw ?? "").replace(/\D/g, "");
}

export function phoneKey(raw: string | null | undefined): string | null {
  const digits = phoneDigits(raw);
  if (digits.length >= 10) return digits.slice(-10);
  if (digits.length >= 6) return digits;
  return null;
}

/** Lookup only fires once the typed number is long enough to identify. */
export function isPhoneLookupReady(raw: string): boolean {
  return phoneDigits(raw).length >= 8;
}
