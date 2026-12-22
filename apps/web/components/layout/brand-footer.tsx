"use client";

import { useI18n } from "@/lib/i18n/context";
import Image from "next/image";
import { LifeBuoy } from "lucide-react";

export function BrandFooter({ collapsed = false }: { collapsed?: boolean }) {
  const { t } = useI18n();
  if (collapsed) {
    return (
      <div className="border-t border-sidebar-border px-1 py-3 text-center">
        <a href="https://raktimranjit.com/" target="_blank" rel="noopener noreferrer" aria-label="Raktim Ranjit"><Image src="/raktim-ranjit-logo.png" alt="Raktim Ranjit" width={1140} height={377} className="mx-auto h-5 w-auto opacity-80 dark:invert" /></a>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 border-t border-sidebar-border px-4 py-3">
      <a
        href="https://raktimranjit.com/contact"
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center justify-center gap-1.5 rounded-lg border border-sidebar-border px-3 py-1.5 text-xs font-medium text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      >
        <LifeBuoy className="h-3.5 w-3.5" />
        {t("Contact support")}
      </a>
      <a
        href="https://raktimranjit.com/"
        target="_blank"
        rel="noopener noreferrer"
        className="text-left text-xs font-medium leading-tight text-sidebar-foreground/70 hover:text-sidebar-foreground hover:underline"
      >
        {t("Made by Raktim Ranjit")}
      </a>
      <a href="https://raktimranjit.com/" target="_blank" rel="noopener noreferrer" aria-label="Raktim Ranjit">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/raktim-ranjit-logo.png" alt="Raktim Ranjit" width={132} height={44} className="h-8 w-auto opacity-80 dark:invert" />
      </a>
    </div>
  );
}
