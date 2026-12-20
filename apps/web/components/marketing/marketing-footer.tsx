"use client";

import Link from "next/link";
import { Logo } from "@/components/layout/logo";
import { downloadHref } from "@/lib/downloads";
import { useI18n } from "@/lib/i18n/context";

const columns = [
  {
    titleKey: "crm.mk.footer.product",
    links: [
      { href: "#features", labelKey: "crm.mk.nav.features" },
      { href: "#security", labelKey: "crm.mk.nav.security" },
      { href: "#get-started", labelKey: "crm.mk.nav.getStarted" },
    ],
  },
  {
    titleKey: "crm.mk.footer.resources",
    links: [
      { href: downloadHref("github"), labelKey: null, label: "GitHub" },
      { href: "/docs/api", labelKey: "crm.mk.footer.apiMcp" },
      { href: "/docs/accessibility", labelKey: "crm.mk.footer.accessibility" },
    ],
  },
  {
    titleKey: "crm.mk.footer.account",
    links: [
      { href: "/login", labelKey: "crm.mk.signIn" },
      { href: "/signup", labelKey: "crm.mk.createAccount" },
    ],
  },
];

export function MarketingFooter() {
  const { t } = useI18n();
  return (
    <footer className="border-t border-border/60 px-4 py-14 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <div className="grid gap-10 sm:grid-cols-[1.5fr_repeat(3,1fr)]">
          <div>
            <Link href="/" className="flex items-center gap-2.5">
              <Logo size={28} />
              <span className="text-sm font-semibold text-foreground">EstiasiPOS</span>
            </Link>
            <p className="mt-3 max-w-xs text-sm text-muted-foreground">
              {t("crm.mk.footer.blurb")}
            </p>
          </div>

          {columns.map((col) => (
            <div key={col.titleKey}>
              <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {t(col.titleKey)}
              </h3>
              <ul className="mt-3 flex flex-col gap-2.5">
                {col.links.map((l) => (
                  <li key={l.href}>
                    <a
                      href={l.href}
                      className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {l.labelKey ? t(l.labelKey) : l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-border/60 pt-6 sm:flex-row">
          <p className="text-xs text-muted-foreground">
            {t("crm.mk.footer.copyright", { year: new Date().getFullYear() })}
          </p>
          <p className="text-xs text-muted-foreground">{t("crm.mk.footer.madeIn")}</p>
        </div>
      </div>
    </footer>
  );
}
