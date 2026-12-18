import type { MetadataRoute } from "next";
import { business } from "@/lib/business";

export const dynamic = "force-static";

const legalRoutes = new Set(["/privacy", "/terms", "/accessibility"]);

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = [
    "",
    "/about",
    "/menu",
    "/gallery",
    "/contact",
    "/privacy",
    "/terms",
    "/accessibility",
  ];

  const base = business.website.replace(/\/$/, "");

  return routes.map((route) => ({
    url: `${base}${route}`,
    lastModified: new Date(),
    changeFrequency: legalRoutes.has(route) ? "yearly" : "monthly",
    priority: legalRoutes.has(route) ? 0.3 : route === "" ? 1 : 0.7,
  }));
}
