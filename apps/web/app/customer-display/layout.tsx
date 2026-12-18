import type { Metadata } from "next";
import type { ReactNode } from "react";
import { BranchProvider } from "@/hooks/use-branch";
import { LocaleSync } from "@/components/layout/locale-sync";

// The customer-facing screen is opened in its own window (a second monitor on
// the till) or as a standalone `/customer-display?t=TOKEN` device. It sits
// outside the staff dashboard layout, so it never got a BranchProvider — and
// the same-browser mode calls useBranch(), which threw
// "useBranch must be used within a BranchProvider" and left the screen on the
// error page instead of the welcome picture. Supply the provider here so both
// modes render.

export const metadata: Metadata = {
  title: "Customer display",
  // A shop-floor screen: never indexed, and never leaks its URL via Referer.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function CustomerDisplayLayout({ children }: { children: ReactNode }) {
  return (
    <BranchProvider>
      {/* Money on this screen follows the UI language, which the dashboard
          shell normally sets. This screen has no shell, so set it here too. */}
      <LocaleSync />
      {children}
    </BranchProvider>
  );
}
