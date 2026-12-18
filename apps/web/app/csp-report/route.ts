import { createCspReportHandler } from "@/lib/csp-reports";

// Anonymous, same-origin, best-effort diagnostics. The handler bounds both the
// body and log volume and only emits enumerated fields, never the raw report.
export const POST = createCspReportHandler({
  log: (report) => console.info("[CSP report]", JSON.stringify(report)),
});
