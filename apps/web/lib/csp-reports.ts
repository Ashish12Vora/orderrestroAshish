const MAX_BYTES = 16 * 1024;
const MAX_REQUESTS_PER_MINUTE = 60;
const DIRECTIVES = new Set([
  "default-src", "script-src", "script-src-elem", "script-src-attr", "style-src",
  "style-src-elem", "style-src-attr", "img-src", "font-src", "connect-src",
  "frame-src", "frame-ancestors", "object-src", "base-uri", "form-action",
  "media-src", "worker-src", "child-src", "manifest-src",
]);
type Report = { directive: string; disposition: "report" | "enforce"; resource: string };

function sanitize(value: unknown): Report | null {
  if (!value || typeof value !== "object") return null;
  const report = (value as Record<string, unknown>)["csp-report"];
  if (!report || typeof report !== "object") return null;
  const data = report as Record<string, unknown>;
  const directive = data["effective-directive"];
  const disposition = data.disposition;
  if (typeof directive !== "string" || !DIRECTIVES.has(directive) || (disposition !== "report" && disposition !== "enforce")) return null;
  const blocked = data["blocked-uri"];
  // Do not retain URLs (even their origins), samples, referrers, source files,
  // policies/nonces, user agents, IPs or any other browser-provided text.
  const resource = ["inline", "eval", "wasm-eval", "data", "blob"].includes(String(blocked))
    ? String(blocked) : typeof blocked === "string" && /^https?:\/\//.test(blocked) ? "url" : "other";
  return { directive, disposition, resource };
}

export function createCspReportHandler({ log, now = Date.now }: {
  log: (report: Report) => void;
  now?: () => number;
}) {
  let windowStart = now();
  let requests = 0;
  const respond = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  return async (request: Request): Promise<Response> => {
    const time = now();
    if (time - windowStart >= 60_000) { windowStart = time; requests = 0; }
    // Fixed memory and a process-wide budget, without storing visitor IPs.
    if (++requests > MAX_REQUESTS_PER_MINUTE) return respond(429);
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/csp-report") return respond(415);
    if (Number(request.headers.get("content-length")) > MAX_BYTES) return respond(413);
    const reader = request.body?.getReader();
    if (!reader) return respond(400);
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const expired = new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Report body timeout")), 5000);
      });
      for (;;) {
        const { done, value } = await Promise.race([reader.read(), expired]);
        if (done) break;
        bytes += value.byteLength;
        if (bytes > MAX_BYTES) return respond(413);
        chunks.push(value);
      }
      const buffer = new Uint8Array(bytes);
      let offset = 0;
      for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.byteLength; }
      const report = sanitize(JSON.parse(new TextDecoder().decode(buffer)));
      if (!report) return respond(400);
      log(report);
      return respond(204);
    } catch {
      return respond(400);
    } finally {
      clearTimeout(timeout);
      void reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  };
}
