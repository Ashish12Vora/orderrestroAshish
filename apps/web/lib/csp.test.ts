import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCsp } from "./csp.ts";

const nonce = "AAAAAAAAAAAAAAAAAAAAAA==";
test("production policy trusts nonced scripts, preserves LAN HTTP and same-origin frames", () => {
  const policy = buildCsp({ nonce });
  assert.match(policy, /script-src 'self' 'nonce-AAAAAAAAAAAAAAAAAAAAAA==' 'strict-dynamic';/);
  assert.doesNotMatch(policy, /unsafe-inline.*strict-dynamic|unsafe-eval|upgrade-insecure-requests/);
  assert.match(policy, /frame-ancestors 'self'/);
  assert.match(policy, /frame-src 'self' https:\/\/www.youtube.com;/);
  assert.match(policy, /object-src 'none'/);
  assert.match(policy, /worker-src 'self'/);
  assert.match(policy, /report-uri \/csp-report/);
});

test("every document permits the walkthrough after client-side navigation to docs", () => {
  assert.match(buildCsp({ nonce }), /frame-src 'self' https:\/\/www.youtube.com;/);
  assert.doesNotMatch(buildCsp({ nonce }), /frame-src[^;]*\*/);
});

test("configured Socket.IO origins allow HTTP polling and websocket upgrades without leaking credentials or paths", () => {
  const policy = buildCsp({ nonce, socketUrl: "https://user:secret@socket.example:8443/private?token=secret" });
  assert.match(policy, /connect-src 'self' ws: wss: https:\/\/socket.example:8443;/);
  assert.doesNotMatch(policy, /secret|private|token/);
  assert.match(buildCsp({ nonce, socketUrl: "ws://socket.example:4001" }), /http:\/\/socket.example:4001/);
  for (const socketUrl of ["/socket.io", "invalid; script-src *", "javascript:alert(1)", "data:text/html,x"]) {
    assert.match(buildCsp({ nonce, socketUrl }), /connect-src 'self' ws: wss:;/);
  }
});

test("development permits Next debugging eval without weakening the production policy", () => {
  assert.match(buildCsp({ nonce, development: true }), /'unsafe-eval'/);
  assert.doesNotMatch(buildCsp({ nonce }), /'unsafe-eval'/);
});

test("embedding origins widen only frame-ancestors, nothing else", () => {
  const base = buildCsp({ nonce });
  const embedded = buildCsp({ nonce, embedOrigins: ["https://shop.example", "http://192.168.1.5:8080"] });
  assert.match(embedded, /frame-ancestors 'self' https:\/\/shop.example http:\/\/192.168.1.5:8080;/);
  assert.equal(embedded.replace(/frame-ancestors[^;]*/, ""), base.replace(/frame-ancestors[^;]*/, ""));
});
