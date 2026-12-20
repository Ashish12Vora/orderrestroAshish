import assert from "node:assert/strict";
import { test } from "node:test";
import { frameAncestors, parseEmbedOrigins } from "./embed.ts";

test("accepts exact http(s) origins and trims, dedupes, drops a trailing slash", () => {
  assert.deepEqual(parseEmbedOrigins(" https://www.example.com/ , https://www.example.com,http://localhost:3000"), [
    "https://www.example.com",
    "http://localhost:3000",
  ]);
});
test("rejects wildcards, paths, credentials, other schemes and junk", () => {
  assert.deepEqual(
    parseEmbedOrigins("*, https://*.example.com, https://a.com/menu, https://u:p@a.com, javascript:alert(1), ftp://a.com, nonsense"),
    [],
  );
});
test("unset means nobody but the app itself", () => {
  assert.equal(frameAncestors(parseEmbedOrigins(undefined)), "frame-ancestors 'self'");
  assert.equal(frameAncestors(["https://a.com"]), "frame-ancestors 'self' https://a.com");
});
