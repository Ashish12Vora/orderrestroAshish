"use client";

import type { SessionUser } from "@estiasipos-restaurant/types";
import { Menu, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { EntityDialogHost } from "@/components/layout/entity-dialog-host";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { useBranch } from "@/hooks/use-branch";
import { useDisplaySettings } from "@/hooks/use-settings";
import { setDefaultCurrency, setDefaultLocale } from "@/lib/format";
import { LOCALE_TAGS, useI18n } from "@/lib/i18n/context";
import { BrandFooter } from "./brand-footer";
import { BranchSwitcher } from "./branch-switcher";
import { LanguageSwitcher } from "./language-switcher";
import { Logo } from "./logo";
import { DemoBanner } from "@/components/demo/demo-banner";
import { MobileBottomNav } from "./mobile-bottom-nav";
import { SidebarNav } from "./sidebar-nav";
import { UserMenu } from "./user-menu";

// The restaurant's own logo + name lead the sidebar header — this is
// white-label self-hosted software, so the operator's branding takes the
// prime spot an operator actually looks at. The EstiasiPOS product
// mark moves to a small credit line at the bottom (BrandFooter) instead of
// competing with it up here. Falls back to the product mark only until the
// restaurant sets its own logo/name under Settings.
function RestaurantBrand() {
  const { branchId } = useBranch();
  const { data } = useDisplaySettings(branchId);
  const restaurant = data?.restaurant;

  if (restaurant?.logoUrl) {
    return (
      <>
        {/* eslint-disable-next-line @next/next/no-img-element -- uploaded asset served from the backend, not a Next-optimizable remote source */}
        <img
          src={restaurant.logoUrl}
          alt={restaurant.name}
          className="h-8 w-8 shrink-0 rounded-lg object-contain"
        />
        <span className="truncate text-sm font-semibold tracking-tight text-sidebar-foreground">
          {restaurant.name}
        </span>
      </>
    );
  }

  return (
    <>
      <Logo />
      <span className="truncate text-sm font-semibold tracking-tight text-sidebar-foreground">
        {restaurant?.name ?? "EstiasiPOS"}
      </span>
    </>
  );
}

export function AppShell({
  user,
  children,
}: {
  user?: SessionUser;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  // Desktop sidebar is compact (icons) by default so the page gets the room. The toggle button pins it open or
  // compact (remembered per browser; mouse, touch and keyboard all work). On top of that, hovering with a mouse or
  // tabbing into it shows it expanded as an overlay without moving the page. Only an explicit "0" means "pinned open".
  const [collapsed, setCollapsed] = useState(true);
  const [peek, setPeek] = useState(false);
  useEffect(() => {
    let v = true;
    try { v = localStorage.getItem("estiasipos.sidebar.collapsed") !== "0"; } catch { /* storage blocked */ }
    const t = setTimeout(() => setCollapsed(v), 0);
    return () => clearTimeout(t);
  }, []);
  const expanded = !collapsed || peek;
  const toggle = () => setCollapsed((c) => { const n = !c; try { localStorage.setItem("estiasipos.sidebar.collapsed", n ? "1" : "0"); } catch { /* storage blocked */ } return n; });
  const { branchId: shellBranch } = useBranch();
  const { data: shellDisplay } = useDisplaySettings(shellBranch);
  const shellCurrency = shellDisplay?.restaurant.currency;
  setDefaultCurrency(shellCurrency);
  // Money follows the UI language too: a Greek screen writes `1.234,00 €`,
  // not the English `€1,234.00` an `en-IN` formatter would produce.
  const { locale: shellLocale, t } = useI18n();
  setDefaultLocale(LOCALE_TAGS[shellLocale]);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <DemoBanner />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:ring-2 focus:ring-ring"
      >
        {t("a11y.skipToContent")}
      </a>
      <div className="flex min-h-0 flex-1">
      {/* Desktop sidebar */}
      <aside
        id="app-sidebar"
        aria-label={t("a11y.mainNav")}
        className={`relative hidden shrink-0 transition-[width] duration-200 motion-reduce:transition-none lg:block ${collapsed ? "w-[4.5rem]" : "w-64"}`}
        onPointerEnter={(e) => { if (e.pointerType === "mouse") setPeek(true); }}
        onPointerLeave={() => setPeek(false)}
        onFocus={() => setPeek(true)}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPeek(false); }}
      >
        <div className={`absolute inset-y-0 left-0 z-30 flex flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 motion-reduce:transition-none ${expanded ? "w-64" : "w-[4.5rem]"} ${collapsed && peek ? "shadow-xl" : ""}`}>
          <div className={`flex h-16 items-center gap-2 ${expanded ? "px-5" : "justify-center px-2"}`}>
            {expanded ? <RestaurantBrand /> : <Logo />}
          </div>
          {expanded && (
            <div className="px-3 pb-3">
              <BranchSwitcher />
            </div>
          )}
          <div className="flex-1 overflow-y-auto py-2">
            <SidebarNav user={user} collapsed={!expanded} />
          </div>
          <BrandFooter collapsed={!expanded} />
        </div>
      </aside>

      {/* Mobile drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 bg-sidebar p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <div className="flex h-16 items-center gap-2 px-5">
            <RestaurantBrand />
          </div>
          <div className="px-3 pb-3">
            <BranchSwitcher />
          </div>
          <div className="flex-1 overflow-y-auto py-2">
            <SidebarNav user={user} onNavigate={() => setMobileOpen(false)} />
          </div>
          <BrandFooter />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-border bg-background/80 px-4 backdrop-blur sm:px-6">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary lg:hidden"
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="hidden min-w-0 items-center gap-2 lg:flex">
            <button
              type="button"
              onClick={toggle}
              aria-controls="app-sidebar"
              aria-expanded={!collapsed}
              aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
            >
              {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
            </button>
            {/* The restaurant's name stays in view whether the sidebar is open or collapsed. */}
            <span className="truncate text-sm font-semibold text-foreground">{shellDisplay?.restaurant?.name ?? "EstiasiPOS"}</span>
          </div>
          <div className="flex items-center gap-1">
            <LanguageSwitcher compact />
            <NotificationBell />
            <UserMenu user={user} />
          </div>
        </header>
        <main key={shellCurrency ?? "default"} id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto p-4 pb-24 sm:p-6 sm:pb-24 lg:p-6 lg:pb-6">{children}</main>
        <EntityDialogHost />
      </div>
      <MobileBottomNav user={user} onMore={() => setMobileOpen(true)} />
      </div>
    </div>
  );
}
