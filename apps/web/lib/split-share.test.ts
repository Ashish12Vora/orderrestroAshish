import assert from "node:assert/strict";
import { test } from "node:test";
import { splitShare } from "./split-share.ts";

test("nothing paid: balance is shared by all guests", () => {
  assert.deepEqual(splitShare(10, 2, 0), { guestsLeft: 2, share: 5, last: false });
});
test("reported bug: $5 paid of $10 between two leaves the last guest owing $5, not $2.50", () => {
  assert.deepEqual(splitShare(5, 2, 1), { guestsLeft: 1, share: 5, last: true });
});
test("three guests, one paid: remaining shared by two", () => {
  assert.deepEqual(splitShare(20, 3, 1), { guestsLeft: 2, share: 10, last: false });
});
test("more payments than guests never divides by zero", () => {
  assert.equal(splitShare(4, 2, 5).guestsLeft, 1);
});
