import assert from "node:assert/strict";
import { test } from "node:test";
import { createCspReportHandler } from "./csp-reports.ts";

const legacy = { "csp-report": {
  "effective-directive": "script-src-elem", disposition: "report", "blocked-uri": "inline",
  "document-uri": "https://pos.example/order/PRIVATE_TOKEN?customer=PRIVATE_NAME",
  "source-file": "https://pos.example/private.js?token=PRIVATE_TOKEN",
  "script-sample": "PRIVATE_SAMPLE", "original-policy": "PRIVATE_NONCE", referrer: "PRIVATE_REFERRER",
} };
const request = (body: unknown, type = "application/csp-report") => new Request("http://localhost/csp-report", {
  method: "POST", headers: { "content-type": type }, body: JSON.stringify(body),
});

test("legacy reports only log allowlisted fields, never customer URLs, samples or nonces", async () => {
  const logs: unknown[] = [];
  const handle = createCspReportHandler({ log: (entry) => logs.push(entry) });
  const response = await handle(request(legacy));
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(logs, [{ directive: "script-src-elem", disposition: "report", resource: "inline" }]);
  assert.doesNotMatch(JSON.stringify(logs), /PRIVATE|pos.example/);
});

test("external resource reports discard the full origin and path", async () => {
  const logs: unknown[] = [];
  const handle = createCspReportHandler({ log: (entry) => logs.push(entry) });
  await handle(request({ "csp-report": { "effective-directive": "frame-src", disposition: "report", "blocked-uri": "https://PRIVATE.example/PRIVATE" } }));
  assert.deepEqual(logs, [{ directive: "frame-src", disposition: "report", resource: "url" }]);
});

test("rejects malformed or unsupported reports without logging user-controlled strings", async () => {
  const logs: unknown[] = [];
  const handle = createCspReportHandler({ log: (entry) => logs.push(entry) });
  assert.equal((await handle(request(legacy, "text/plain"))).status, 415);
  assert.equal((await handle(request({ "csp-report": { "effective-directive": "PRIVATE\nforged log", disposition: "report" } }))).status, 400);
  assert.equal((await handle(request(null))).status, 400);
  assert.equal((await handle(new Request("http://localhost/csp-report", { method: "POST", headers: { "content-type": "application/csp-report" }, body: "{" }))).status, 400);
  assert.deepEqual(logs, []);
});

test("limits streamed bodies even without Content-Length", async () => {
  const handle = createCspReportHandler({ log: () => assert.fail("oversized report was logged") });
  const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(16 * 1024 + 1)); controller.close(); } });
  const response = await handle(new Request("http://localhost/csp-report", {
    method: "POST", headers: { "content-type": "application/csp-report" }, body, duplex: "half",
  } as RequestInit));
  assert.equal(response.status, 413);
});

test("bounds process-wide log volume and resets the budget after one minute", async () => {
  let now = 1000;
  const logs: unknown[] = [];
  const handle = createCspReportHandler({ log: (entry) => logs.push(entry), now: () => now });
  for (let i = 0; i < 60; i++) assert.equal((await handle(request(legacy))).status, 204);
  assert.equal((await handle(request(legacy))).status, 429);
  assert.equal(logs.length, 60);
  now += 60_000;
  assert.equal((await handle(request(legacy))).status, 204);
});

test("cancels a body that never completes after five seconds", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let canceled = false;
  const body = new ReadableStream({ cancel() { canceled = true; } });
  const handle = createCspReportHandler({ log: () => assert.fail("unfinished body was logged") });
  const pending = handle(new Request("http://localhost/csp-report", {
    method: "POST", headers: { "content-type": "application/csp-report" }, body, duplex: "half",
  } as RequestInit));
  context.mock.timers.tick(5000);
  assert.equal((await pending).status, 400);
  assert.equal(canceled, true);
});
