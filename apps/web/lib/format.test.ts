import assert from "node:assert/strict";
import { test } from "node:test";
import { formatCurrency, getDefaultCurrency, getDefaultLocale, setDefaultCurrency, setDefaultLocale } from "./format.ts";

test("getDefaultCurrency reports the configured default", () => {
  try {
    setDefaultCurrency("EUR");
    assert.equal(getDefaultCurrency(), "EUR");
    setDefaultCurrency(null);
    assert.equal(getDefaultCurrency(), "EUR"); // invalid/missing does not reset
  } finally {
    setDefaultCurrency("INR");
  }
  assert.equal(getDefaultCurrency(), "INR");
});

test("formatCurrency follows the configured default currency", () => {
  try {
    setDefaultCurrency("EUR");
    assert.match(formatCurrency(12.5), /€/);
    assert.doesNotMatch(formatCurrency(12.5), /₹/);
    setDefaultCurrency("not-a-code");
    assert.match(formatCurrency(12.5), /€/); // invalid codes are ignored
    assert.match(formatCurrency(12.5, "INR"), /₹/); // an explicit currency still wins
  } finally {
    setDefaultCurrency("INR");
  }
});

test("formatCurrency follows the UI language's separators and symbol order", () => {
  try {
    setDefaultCurrency("EUR");
    setDefaultLocale("el-GR");
    assert.equal(getDefaultLocale(), "el-GR");
    // Greek puts the symbol last and uses a decimal comma. The old hardcoded
    // en-IN formatter produced "€12.50" on a Greek screen.
    assert.equal(formatCurrency(12.5).replace(/\u00a0/g, " "), "12,50 €");
    assert.match(formatCurrency(1234.5), /1\.234,50/);
    setDefaultLocale("en-GB");
    assert.equal(formatCurrency(12.5), "€12.50");
    // An invalid/empty tag leaves the last one in place rather than breaking money.
    setDefaultLocale(null);
    assert.equal(getDefaultLocale(), "en-GB");
  } finally {
    setDefaultLocale("en-IN");
    setDefaultCurrency("INR");
  }
});
