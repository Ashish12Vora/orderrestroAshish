import assert from "node:assert/strict";
import { test } from "node:test";
import { currencyLocale, formatCurrency } from "./format.ts";

test("dollar restaurants see $12.50, not US$12.50, in English", () => {
  assert.equal(formatCurrency(12.5, "USD", "en-GB"), "$12.50");
  assert.equal(formatCurrency(12.5, "USD", undefined), "$12.50");
});

test("other languages and other currencies keep their own formatting", () => {
  assert.equal(currencyLocale("es-ES", "USD"), "es-ES");
  assert.equal(currencyLocale("en-GB", "GBP"), "en-GB");
  assert.match(formatCurrency(12.5, "INR", "en-GB"), /₹12\.50/);
});
