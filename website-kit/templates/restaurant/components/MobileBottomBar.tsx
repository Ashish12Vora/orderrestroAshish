"use client";

import { useState } from "react";
import Link from "next/link";
import { business, technology } from "@/lib/business";

const actions = [
  { label: "Call", href: business.phoneHref, icon: "M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.6 21 3 13.4 3 4c0-.6.4-1 1-1h3.4c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.4 0 .8-.2 1.1l-2.2 2.1z" },
  { label: "Contact us", href: "/contact", icon: "M4 5h16v14H4zM4 7l8 6 8-6" },
  { label: "Online order", href: "/menu#order", icon: "M3 4h2l2.2 10.2a2 2 0 0 0 2 1.6h7.9a2 2 0 0 0 1.9-1.4L21 8H6M10 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM17 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z" },
  { label: "Table reservation", href: "/menu#reserve", icon: "M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5v-17zM4 19.5A2.5 2.5 0 0 1 6.5 17H20" },
  { label: "WhatsApp", href: business.whatsappHref, external: true, icon: "M20.5 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20l1.2-4.7A8.5 8.5 0 1 1 20.5 11.5zM8 8.2c.2-.5.5-.5.8-.5h.5c.2 0 .4.1.5.4l.7 1.7c.1.2 0 .4-.1.6l-.5.6c-.2.2-.2.4 0 .6.5.9 1.3 1.6 2.2 2 .2.1.4.1.6-.1l.7-.8c.2-.2.4-.2.6-.1l1.6.8c.3.1.4.3.4.5 0 .4-.2 1-.6 1.3-.4.4-1 .6-1.7.5-1.1-.2-2.5-.9-3.8-2.1-1.1-1-1.9-2.3-2.1-3.3-.2-.8 0-1.5.4-2.1z" },
  { label: "Menu", href: "/menu", icon: "M4 6h16M4 12h16M4 18h16" },
] as const;

function Icon({ d, className = "h-5 w-5" }: { d: string; className?: string }) {
  return <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true"><path d={d} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export default function MobileBottomBar() {
  const [open, setOpen] = useState(false);
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-3 pb-[env(safe-area-inset-bottom)] lg:hidden">
      {open && (
        <nav id="mobile-quick-actions" aria-label="Quick actions" className="flex max-h-[min(70dvh,30rem)] w-[min(19rem,calc(100vw-2rem))] flex-col gap-1 overflow-y-auto rounded-2xl border border-charcoal/10 bg-ivory p-2 shadow-[0_16px_48px_-16px_rgba(0,0,0,0.35)]">
          {actions.map((action) => {
            const className = "flex min-h-12 items-center gap-3 rounded-xl px-4 py-3 text-left text-[14px] font-semibold text-charcoal transition-colors hover:bg-orange/10 hover:text-orange focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange";
            const content = <><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-charcoal/5 text-orange"><Icon d={action.icon} /></span><span>{action.label}</span><span className="ml-auto text-xs text-muted">{action.label === "Call" ? business.phone : ""}</span></>;
            return "external" in action ? (
              <a key={action.label} href={action.href} target="_blank" rel="noopener noreferrer" className={className}>{content}</a>
            ) : action.href.startsWith("tel:") ? (
              <a key={action.label} href={action.href} className={className}>{content}</a>
            ) : (
              <Link key={action.label} href={action.href} onClick={() => setOpen(false)} className={className}>{content}</Link>
            );
          })}
          <p className="px-4 pb-2 pt-1 text-center text-[11px] text-muted">Online orders accepted · {technology.orderRestro.name}</p>
        </nav>
      )}
      <button type="button" aria-expanded={open} aria-controls="mobile-quick-actions" aria-label={open ? "Close quick actions" : "Open quick actions"} onClick={() => setOpen((value) => !value)} className="flex min-h-14 items-center gap-2 rounded-full bg-orange px-5 text-white shadow-[0_10px_30px_-10px_rgba(0,0,0,0.5)] transition-transform hover:scale-[1.03] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange">
        <Icon d={open ? "M6 6l12 12M18 6 6 18" : "M4 6h16M4 12h16M4 18h16"} />
        <span className="text-[12px] font-semibold uppercase tracking-[0.13em]">{open ? "Close" : "Quick links"}</span>
      </button>
    </div>
  );
}
