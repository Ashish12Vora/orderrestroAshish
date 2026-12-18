// Phone identity for customer matching. Stored customer phones are
// free-text as typed ("+91 98765 43210", "09876543210", "9876543210" can be
// three rows for one person), so identity is always compared on digits:
// the last 10 digits when there are at least 10, else the full digit
// string when there are at least 6. Shorter than that is not an identity.

export function phoneDigits(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\D/g, '');
}

export function phoneKey(raw: string | null | undefined): string | null {
  const digits = phoneDigits(raw);
  if (digits.length >= 10) return digits.slice(-10);
  if (digits.length >= 6) return digits;
  return null;
}

export function phonesMatch(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const ka = phoneKey(a);
  return ka !== null && ka === phoneKey(b);
}

// Canonical storage form for newly written phones: an optional leading "+"
// followed by digits only, so exact lookups stay stable going forward.
export function normalisePhone(raw: string): string {
  const trimmed = raw.trim();
  const digits = phoneDigits(trimmed);
  return trimmed.startsWith('+') ? `+${digits}` : digits;
}
