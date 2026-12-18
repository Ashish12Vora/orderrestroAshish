"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { useCurrentUser } from "@/hooks/use-auth";
import { BranchProvider, useBranch } from "@/hooks/use-branch";
import { useRealtime } from "@/hooks/use-realtime";
import { NativeBridge } from "@/components/native/native-bridge";
import { BtPrinterDialog } from "@/components/native/bt-printer-dialog";
import { NAV_ITEMS } from "@/components/layout/nav-items";
import { canOpen, firstAllowedHref } from "@/lib/route-access";
import { ApiError, setUnauthorizedHandler } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { StaffLocaleProvider } from "@/lib/i18n/staff-provider";
import { useI18n } from "@/lib/i18n/context";
import { useQueryClient } from "@tanstack/react-query";

// Subscribes every route in this layout group to realtime push (order/KOT/
// table updates) instead of only the one page (KDS) that happened to call
// useRealtime itself — the Dashboard summary page had NO push subscription
// at all and relied solely on its own 15s/60s polling (see use-dashboard.ts),
// so a payment completed at one terminal took up to 15s to show up on a
// manager's dashboard tab elsewhere, or never did if that tab predates the
// poll window. Rendered as a child of BranchProvider (not the layout
// component itself) since useBranch() needs to run below the provider.
function RealtimeBridge() {
  const { branchId } = useBranch();
  useRealtime(branchId);
  return null;
}

export default function DashboardGroupLayout({ children }: { children: React.ReactNode }) {
  return <StaffLocaleProvider><StaffDashboard>{children}</StaffDashboard></StaffLocaleProvider>;
}

function StaffDashboard({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { data, isLoading, isError, error, refetch, isFetching } = useCurrentUser();
  // Only the server saying "not signed in" ends the session. A dropped connection
  // must not: /login cannot load without the server, so the phone would land on a
  // browser error page and lose its place.
  const sessionEnded = isError && error instanceof ApiError && (error.status === 401 || error.status === 403);
  const permissions = data?.user.permissions;
  const allowed = !permissions || canOpen(pathname ?? "", permissions, NAV_ITEMS);
  const fallback = permissions ? firstAllowedHref(permissions, NAV_ITEMS) : undefined;

  useEffect(() => {
    if (!isLoading && sessionEnded) {
      router.replace("/login");
    }
  }, [isLoading, sessionEnded, router]);

  // Any authenticated query getting 401 means the session ended. Clear the
  // cached identity too, or the shell would keep claiming we are signed in.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      queryClient.removeQueries();
      router.replace("/login");
    });
    return () => setUnauthorizedHandler(null);
  }, [queryClient, router]);

  // Direct URL to a page the role may not use (e.g. a waiter opening /dashboard
  // after login): send them to their first permitted screen.
  useEffect(() => {
    if (!allowed && fallback && fallback !== pathname) router.replace(fallback);
  }, [allowed, fallback, pathname, router]);

  if (isLoading) {
    return <div className="flex min-h-screen items-center justify-center bg-background" />;
  }

  if (sessionEnded) {
    return null;
  }

  if (!data) {
    // No saved sign-in to show and the server cannot be reached.
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background p-6 text-center">
        <p className="text-base font-medium text-foreground">{t("Can't reach the restaurant server")}</p>
        <Button type="button" onClick={() => void refetch()} disabled={isFetching}>
          {isFetching ? t("Trying…") : t("Retry now")}
        </Button>
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6 text-center text-sm text-muted-foreground">
        {fallback ? t("Redirecting…") : t("Your role has no access to this page. Ask an administrator.")}
      </div>
    );
  }

  return (
    <BranchProvider>
      <RealtimeBridge />
      <NativeBridge userId={data.user.id} />
      <BtPrinterDialog />
      <AppShell user={data.user}>{children}</AppShell>
    </BranchProvider>
  );
}
