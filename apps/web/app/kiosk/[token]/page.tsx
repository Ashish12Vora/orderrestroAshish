"use client";

import { use } from "react";
import { KioskApp } from "@/components/kiosk/kiosk-app";
import { I18nProvider } from "@/lib/i18n/context";

export default function KioskPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  // Starts in English (the kiosk then switches to the branch country's language) and is independent of the staff UI's saved language.
  return (
    <I18nProvider fixedLocale="en">
      <KioskApp token={token} />
    </I18nProvider>
  );
}
