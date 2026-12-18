import assert from "node:assert/strict";
import { test } from "node:test";
import { clearFocusPending, consumeFocusPending, markFocusPending } from "./kds-focus.ts";

test("focus intent survives a remount and is consumed exactly once", () => {
  markFocusPending("ticket-1");
  // A second card instance (after a column move) still sees the intent.
  assert.equal(consumeFocusPending("ticket-1"), true);
  assert.equal(consumeFocusPending("ticket-1"), false, "a later render must not steal focus");
});

test("a failed update clears the intent so it cannot fire on a later change", () => {
  markFocusPending("ticket-2");
  clearFocusPending("ticket-2");
  assert.equal(consumeFocusPending("ticket-2"), false);
  markFocusPending("ticket-2");
  assert.equal(consumeFocusPending("ticket-2"), true, "a later successful update still works");
});

test("intents for different tickets do not interfere", () => {
  markFocusPending("a");
  markFocusPending("b");
  assert.equal(consumeFocusPending("a"), true);
  assert.equal(consumeFocusPending("b"), true);
  assert.equal(consumeFocusPending("a"), false);
  assert.equal(consumeFocusPending("b"), false);
});
