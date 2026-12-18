import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// Phones and tablets open the restaurant server over plain http on the LAN, where
// browsers omit crypto.randomUUID(). Use uuid() from "@/lib/uuid" instead.
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    if (n === "node_modules" || n === ".next" || n.startsWith(".")) return [];
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

test("never calls crypto.randomUUID() directly", () => {
  const root = join(import.meta.dirname, "..");
  const bad = files(root).filter(
    (f) => !f.endsWith("/lib/uuid.ts") && !f.endsWith("no-raw-random-uuid.test.ts") && readFileSync(f, "utf8").includes("crypto.randomUUID"),
  );
  assert.deepEqual(bad, []);
});
