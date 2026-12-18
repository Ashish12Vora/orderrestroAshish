"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Globe, X } from "lucide-react";
import { LOCALES, LOCALE_LABELS, LOCALE_TAGS, type Locale } from "@/lib/i18n/locales";
import { cn } from "@/lib/utils";
import { TOUCH } from "./kiosk-ui";

// Every language has a complete kiosk dictionary, so all of them are offered.
export const LOCALES_SHOWN: Locale[] = [...LOCALES];

// Up to this many languages fit as side-by-side buttons; more open a picker grid.
const INLINE_LIMIT = 4;

function LanguageMenu({
  locale, locales, onLocale, label,
}: { locale: Locale; locales: Locale[]; onLocale: (l: Locale) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLButtonElement>("[aria-pressed=true]")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex touch-manipulation items-center gap-2 rounded-xl bg-secondary px-4 text-[1.05rem] font-bold hover:bg-muted focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40",
          TOUCH,
        )}
      >
        <Globe className="h-5 w-5" aria-hidden />
        <span lang={LOCALE_TAGS[locale]}>{LOCALE_LABELS[locale]}</span>
        <span className="sr-only">{label}</span>
      </button>
      {open && (
        <>
          <button type="button" tabIndex={-1} aria-hidden className="fixed inset-0 z-40 cursor-default" onClick={() => setOpen(false)} />
          <div
            ref={panel}
            role="dialog"
            aria-label={label}
            className="fixed inset-x-3 top-20 z-50 grid max-h-[calc(100dvh-6rem)] grid-cols-2 gap-2 overflow-y-auto rounded-2xl border border-border bg-card p-3 shadow-xl sm:absolute sm:inset-x-auto sm:end-0 sm:top-full sm:mt-2 sm:w-[34rem] sm:grid-cols-3"
          >
            {locales.map((l) => (
              <button
                key={l}
                type="button"
                lang={LOCALE_TAGS[l]}
                aria-pressed={l === locale}
                onClick={() => { onLocale(l); setOpen(false); trigger.current?.focus(); }}
                className={cn(
                  "flex touch-manipulation items-center justify-between gap-2 rounded-xl px-4 text-start text-[1.05rem] font-semibold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40",
                  TOUCH,
                  l === locale ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground hover:bg-muted",
                )}
              >
                {LOCALE_LABELS[l]}
                {l === locale && <Check className="h-5 w-5 shrink-0" aria-hidden />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function KioskHeader({
  name,
  locale,
  onLocale,
  locales,
  onCancel,
  cancelLabel,
  languageLabel,
  serviceLabel,
  onChangeService,
  changeLabel,
}: {
  name: string;
  locale: Locale;
  onLocale: (l: Locale) => void;
  locales: Locale[];
  onCancel: () => void;
  cancelLabel: string;
  languageLabel: string;
  serviceLabel: string | null;
  onChangeService?: () => void;
  changeLabel: string;
}) {
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-card px-4 py-2">
      <p className="min-w-[8rem] flex-1 truncate text-[1.4rem] font-bold">{name}</p>
      {serviceLabel && (
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-secondary px-4 py-2 text-[1.05rem] font-semibold">{serviceLabel}</span>
          {onChangeService && (
            <button
              type="button"
              onClick={onChangeService}
              className={cn("rounded-xl px-3 text-[1rem] font-semibold text-primary underline-offset-4 hover:underline", TOUCH)}
            >
              {changeLabel}
            </button>
          )}
        </div>
      )}
      {locales.length > INLINE_LIMIT ? (
        <LanguageMenu locale={locale} locales={locales} onLocale={onLocale} label={languageLabel} />
      ) : (
      <div role="group" aria-label={languageLabel} className="flex items-center gap-1">
        <Globe className="mr-1 h-5 w-5 text-muted-foreground" aria-hidden />
        {locales.map((l) => (
          <button
            key={l}
            type="button"
            lang={l}
            aria-pressed={l === locale}
            onClick={() => onLocale(l)}
            className={cn(
              "touch-manipulation rounded-xl px-3 text-[1.05rem] font-bold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40",
              TOUCH,
              l === locale ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground hover:bg-muted",
            )}
          >
            {l.toUpperCase()}
          </button>
        ))}
      </div>
      )}
      <button
        type="button"
        onClick={onCancel}
        className={cn(
          "inline-flex touch-manipulation items-center gap-2 rounded-xl border-2 border-border px-4 text-[1.05rem] font-semibold hover:bg-secondary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40",
          TOUCH,
        )}
      >
        <X className="h-5 w-5" aria-hidden />
        {cancelLabel}
      </button>
    </header>
  );
}
