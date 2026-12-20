"use client";

import { Lock, ScanEye, ServerCog } from "lucide-react";
import Link from "next/link";
import { Reveal, RevealGroup, RevealItem } from "@/components/marketing/reveal";
import { useI18n } from "@/lib/i18n/context";

const points = [
  {
    icon: Lock,
    titleKey: "crm.mk.security.hardenedTitle",
    descriptionKey: "crm.mk.security.hardenedDesc",
  },
  {
    icon: ServerCog,
    titleKey: "crm.mk.security.moneyTitle",
    descriptionKey: "crm.mk.security.moneyDesc",
  },
  {
    icon: ScanEye,
    titleKey: "crm.mk.security.dataTitle",
    descriptionKey: "crm.mk.security.dataDesc",
  },
];

export function SecuritySection() {
  const { t } = useI18n();
  return (
    <section id="security" className="border-y border-border/60 bg-muted/30 px-4 py-24 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            {t("crm.mk.security.heading")}
          </h2>
          <p className="mt-4 text-lg text-muted-foreground">
            {t("crm.mk.security.subheading")}
          </p>
        </Reveal>

        <RevealGroup className="mt-14 grid gap-5 sm:grid-cols-2">
          {points.map((p) => (
            <RevealItem
              key={p.titleKey}
              className="flex gap-4 rounded-2xl border border-border/60 bg-card p-6"
            >
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <p.icon className="size-5" />
              </div>
              <div>
                <h3 className="text-[15px] font-semibold text-foreground">{t(p.titleKey)}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  {t(p.descriptionKey)}
                </p>
              </div>
            </RevealItem>
          ))}
        </RevealGroup>

        <Reveal delay={0.1} className="mt-10 flex flex-wrap justify-center gap-3">
          <Link
            href="/docs/accessibility"
            className="text-sm font-medium text-primary underline underline-offset-4"
          >
            {t("crm.mk.security.readAccessibility")}
          </Link>
        </Reveal>
      </div>
    </section>
  );
}
