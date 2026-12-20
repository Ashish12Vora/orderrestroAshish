/**
 * Equal-share hint for "Split between N guests". Guests who have already paid a
 * part drop out, so $10 split between two, with $5 paid, leaves ONE guest owing
 * $5 (not two guests at $2.50).
 */
export function splitShare(balance: number, guests: number, paymentsRecorded: number) {
  const left = Math.max(1, Math.floor(guests) - Math.max(0, paymentsRecorded));
  return { guestsLeft: left, share: Math.round((balance / left) * 100) / 100, last: left <= 1 };
}
