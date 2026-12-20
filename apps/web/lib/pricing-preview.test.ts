import assert from "node:assert/strict";
import { test } from "node:test";
import { lineTotal, subtotalOf, toInclusivePrice } from "./pricing-preview.ts";

test("EXCLUSIVE menus gross up prices for display only", () => {
  assert.equal(toInclusivePrice(100, 10, "EXCLUSIVE"), 110);
  assert.equal(toInclusivePrice(100, 0, "EXCLUSIVE"), 100);
  assert.equal(toInclusivePrice(100, 10, "INCLUSIVE"), 100);
  assert.equal(toInclusivePrice(99.99, 18, "EXCLUSIVE"), 117.99);
});

test("US example: $6.50 at 8.25% shows $7.04 on the tile and the cart subtotal already includes tax", () => {
  const unit = toInclusivePrice(6.5, 8.25, "EXCLUSIVE");
  assert.equal(unit, 7.04);
  // The cart subtotal sums these tax-inclusive units, so it must never be labelled "tax added on bill".
  assert.equal(subtotalOf([lineTotal(unit, 2)]), 14.08);
});
