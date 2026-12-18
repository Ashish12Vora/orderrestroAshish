import assert from "node:assert/strict";
import { test } from "node:test";
import { isPhoneLookupReady, phoneDigits, phoneKey } from "./phone.ts";

test("phoneKey uses the last 10 digits for long numbers", () => {
  assert.equal(phoneKey("+91 98765 43210"), "9876543210");
  assert.equal(phoneKey("09876543210"), "9876543210");
  assert.equal(phoneKey("9876543210"), "9876543210");
  assert.equal(phoneKey("+1 (555) 123-4567"), "5551234567");
});

test("phoneKey falls back to full digits for short numbers, null below 6", () => {
  assert.equal(phoneKey("123456"), "123456");
  assert.equal(phoneKey("12345"), null);
  assert.equal(phoneKey(""), null);
  assert.equal(phoneKey(null), null);
  assert.equal(phoneKey(undefined), null);
});

test("lookup readiness gates on digit count, not raw length", () => {
  assert.equal(isPhoneLookupReady("+91 98765 43"), true);
  assert.equal(isPhoneLookupReady("9876543"), false);
  assert.equal(isPhoneLookupReady("98-76"), false);
  assert.equal(phoneDigits("+91 (987) 65-43210"), "919876543210");
});
