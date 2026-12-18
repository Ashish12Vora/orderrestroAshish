import type { Metadata, Viewport } from "next";
import { Playfair_Display, Inter } from "next/font/google";
import "./globals.css";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import MobileBottomBar from "@/components/MobileBottomBar";
import JsonLd from "@/components/JsonLd";
import { business } from "@/lib/business";

const playfair = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-playfair",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(business.website),
  title: {
    default: `${business.fullName} | Restaurant in ${business.address.locality}`,
    template: `%s | ${business.fullName}`,
  },
  description: `${business.summary} Order online for delivery or pickup and book a table.`,
  keywords: [
    business.fullName,
    `Restaurant in ${business.address.locality}`,
    `${business.cuisines[0]} restaurant in ${business.address.locality}`,
    `Order food online ${business.address.locality}`,
    `Book a table ${business.address.locality}`,
  ],
  openGraph: {
    title: `${business.fullName} | Restaurant in ${business.address.locality}`,
    description: business.summary,
    url: business.website,
    siteName: business.fullName,
    locale: business.locale.replace("-", "_"),
    type: "website",
    images: [{ url: "/images/spread-hero.webp", width: 1600, height: 900, alt: business.fullName }],
  },
  twitter: { card: "summary_large_image" },
  alternates: { canonical: "/" },
};

export const viewport: Viewport = {
  themeColor: "#171411",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${playfair.variable} ${inter.variable}`}>
      <body className="flex min-h-screen flex-col bg-ivory text-charcoal antialiased pb-16 lg:pb-0">
        <JsonLd />
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:bg-orange focus:px-4 focus:py-2 focus:text-white"
        >
          Skip to content
        </a>
        <Header />
        {/* MobileBottomBar below is fixed/bottom-0, so it's removed from
            normal flow — the pb-16 that clears it belongs on body (the
            actual last-in-flow ancestor, after Footer), not on main.
            main previously carried it, but Footer renders after main, so
            the real end of the page — Footer's own bottom edge — was
            never protected from sitting directly under the fixed bar. */}
        <main id="main-content" className="flex-1">
          {children}
        </main>
        <Footer />
        <MobileBottomBar />
      </body>
    </html>
  );
}
