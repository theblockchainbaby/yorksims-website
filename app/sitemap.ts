import type { MetadataRoute } from "next";
import { SITE } from "./lib/seo";
import published from "./lib/blog-published.json";

// The public site is the static author site in /public.
const PAGES: [string, number][] = [
  ["", 1.0],
  ["built-for-more", 0.9],
  ["read", 0.9],
  ["books", 0.8],
  ["blog", 0.8],
  ["figure-it-out", 0.8],
  ["about", 0.7],
  ["teams", 0.7],
  ["york", 0.6],
  ["orders", 0.4],
];

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const pages: MetadataRoute.Sitemap = PAGES.map(([path, priority]) => ({
    url: path ? `${SITE.url}/${path}` : SITE.url,
    lastModified: now,
    changeFrequency: "monthly",
    priority,
  }));
  // Blog posts, from docs/blog/build.mjs.
  const posts: MetadataRoute.Sitemap = (published as { slug: string; date: string }[]).map((p) => ({
    url: `${SITE.url}/blog/${p.slug}`,
    lastModified: new Date(`${p.date}T12:00:00Z`),
    changeFrequency: "yearly",
    priority: 0.6,
  }));
  return [...pages, ...posts];
}
