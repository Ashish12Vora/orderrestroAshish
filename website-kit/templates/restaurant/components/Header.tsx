"use client";

import Logo from "./Logo";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { primaryNav } from "@/lib/nav";
import { business } from "@/lib/business";

function PhoneIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.6 21 3 13.4 3 4c0-.6.4-1 1-1h3.4c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.4 0 .8-.2 1.1l-2.2 2.1z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MenuIcon({ open }: { open: boolean }) {
  return (
    <div className="relative flex h-4 w-6 flex-col justify-between">
      <span
        className={`h-[1.5px] w-full bg-current transition-transform duration-300 ${
          open ? "translate-y-[7px] rotate-45" : ""
        }`}
      />
      <span
        className={`h-[1.5px] w-full bg-current transition-opacity duration-300 ${
          open ? "opacity-0" : "opacity-100"
        }`}
      />
      <span
        className={`h-[1.5px] w-full bg-current transition-transform duration-300 ${
          open ? "-translate-y-[7px] -rotate-45" : ""
        }`}
      />
    </div>
  );
}

export default function Header() {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  // The mobile menu is open only for the page it was opened on, so navigating closes it without an effect.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const setOpen = (fn: (v: boolean) => boolean) => setOpenAt(fn(open) ? pathname : null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    document.documentElement.style.overflow = open ? "hidden" : "";
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, [open]);

  const solid = scrolled || open;

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-500 ${
        solid
          ? "bg-charcoal/90 backdrop-blur-md shadow-[0_1px_0_rgba(255,255,255,0.06)]"
          : "bg-gradient-to-b from-black/45 to-transparent"
      }`}
    >
      <div className="container-editorial flex h-[76px] items-center justify-between lg:h-[86px]">
        <Link href="/" className="flex items-center gap-3 shrink-0" aria-label="SAFFRON TABLE — Home">
          <Logo />
          <span className="hidden flex-col leading-tight sm:flex">
            <span className="font-display text-[13px] uppercase tracking-[0.2em] text-ivory">
              Restaurant
            </span>
            <span className="text-[10px] uppercase tracking-[0.3em] text-orange">{business.address.locality}</span>
          </span>
        </Link>

        <nav className="hidden items-center gap-9 lg:flex">
          {primaryNav.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative py-2 text-[13px] font-semibold uppercase tracking-[0.16em] text-ivory/85 transition-colors hover:text-orange ${
                  active ? "text-orange" : ""
                }`}
              >
                {item.label}
                <span
                  className={`absolute -bottom-0.5 left-0 h-[1.5px] bg-orange transition-all duration-300 ${
                    active ? "w-full" : "w-0 group-hover:w-full"
                  }`}
                />
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-4 lg:flex">
          <a
            href={business.phoneHref}
            className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.14em] text-ivory/85 transition-colors hover:text-orange"
          >
            <PhoneIcon className="h-4 w-4" />
            Call
          </a>
          <Link
            href="/menu#reserve"
            className="inline-flex items-center px-6 py-3 text-[13px] font-semibold uppercase tracking-[0.14em] text-white bg-orange transition-all duration-300 hover:-translate-y-0.5 hover:bg-[#e55f00]"
          >
            Book a Table
          </Link>
        </div>

        <div className="flex items-center gap-4 lg:hidden">
          <a href={business.phoneHref} aria-label="Call SAFFRON TABLE" className="text-ivory">
            <PhoneIcon className="h-5 w-5" />
          </a>
          <button type="button"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="text-ivory"
          >
            <MenuIcon open={open} />
          </button>
        </div>
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden bg-charcoal lg:hidden"
          >
            <nav className="container-editorial flex flex-col gap-1 py-6">
              {primaryNav.map((item, i) => (
                <motion.div
                  key={item.href}
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.05, duration: 0.35 }}
                >
                  <Link
                    href={item.href}
                    className={`block border-b border-ivory/10 py-4 font-display text-2xl text-ivory transition-colors hover:text-orange ${
                      pathname === item.href ? "text-orange" : ""
                    }`}
                  >
                    {item.label}
                  </Link>
                </motion.div>
              ))}
              <div className="mt-6 flex flex-col gap-3">
                <a
                  href={business.phoneHref}
                  className="inline-flex items-center justify-center gap-2 border border-ivory/25 px-6 py-3.5 text-[13px] font-semibold uppercase tracking-[0.14em] text-ivory"
                >
                  Call Now
                </a>
                <Link
                  href="/menu#reserve"
                  className="inline-flex items-center justify-center bg-orange px-6 py-3.5 text-[13px] font-semibold uppercase tracking-[0.14em] text-white"
                >
                  Book a Table
                </Link>
              </div>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
