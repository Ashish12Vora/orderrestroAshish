import Logo from "./Logo";
import Link from "next/link";
import { business, technology } from "@/lib/business";
import { footerExploreNav, footerLegalNav } from "@/lib/nav";

export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="bg-charcoal text-ivory">
      <div className="container-editorial grid grid-cols-1 gap-14 py-20 lg:grid-cols-12 lg:py-24">
        <div className="lg:col-span-4">
          <Logo className="h-12" />
          <p className="mt-6 max-w-sm text-[15px] leading-relaxed text-ivory/60">
            {business.summary}
          </p>
        </div>

        <div className="lg:col-span-2">
          <h3 className="text-[13px] font-semibold uppercase tracking-[0.2em] text-orange">Explore</h3>
          <ul className="mt-5 flex flex-col gap-3">
            {footerExploreNav.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="text-[15px] text-ivory/70 transition-colors hover:text-orange">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-3">
          <h3 className="text-[13px] font-semibold uppercase tracking-[0.2em] text-orange">Visit</h3>
          <address className="mt-5 flex flex-col gap-1 text-[15px] not-italic leading-relaxed text-ivory/70">
            {business.addressLines.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </address>
          <a
            href={business.mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-block text-[13px] font-semibold uppercase tracking-[0.14em] text-orange hover:underline"
          >
            Get Directions →
          </a>
        </div>

        <div className="lg:col-span-3">
          <h3 className="text-[13px] font-semibold uppercase tracking-[0.2em] text-orange">Contact</h3>
          <div className="mt-5 flex flex-col gap-3 text-[15px] text-ivory/70">
            <a href={business.phoneHref} className="hover:text-orange">
              {business.phone}
            </a>
            <a href={business.whatsappHref} target="_blank" rel="noopener noreferrer" className="font-semibold text-orange hover:underline">
              WhatsApp: {business.phone}
            </a>
            <a href={business.emailHref} className="hover:text-orange">
              {business.email}
            </a>
            <a
              href={business.website}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-orange"
            >
              {business.websiteDisplay}
            </a>
          </div>
        </div>
      </div>

      <div className="container-editorial rule-thin border-ivory/15" />

      <div className="container-editorial flex flex-col items-center justify-between gap-3 py-6 text-[11px] text-ivory/40 sm:flex-row">
        <p>
          © {year} {business.fullName}. All rights reserved.
        </p>

        <p className="flex items-center gap-1.5">
          <span>This website is</span>
          <span aria-hidden="true">·</span>
          <a
            href={technology.orderRestro.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-ivory/55 transition-colors hover:text-orange"
          >
            Powered by {technology.orderRestro.name}
          </a>
        </p>

        <nav aria-label="Legal" className="flex items-center gap-5">
          {footerLegalNav.map((item) => (
            <Link key={item.href} href={item.href} className="hover:text-orange">
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
