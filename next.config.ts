import type { NextConfig } from "next";
import published from "./app/lib/blog-published.json";

// The public site is the static author site in /public (index.html, about.html,
// books ...). Clean URLs: /about serves about.html. Next.js still serves /api/*, /success, /privacy and /terms.
// Old app pages redirect to the matching new page; their code is left in place.
const PAGES = ["about", "award", "blog", "books", "built-for-more", "figure-it-out", "read", "teams", "orders", "york", "success", "privacy", "terms"];
const OLD_TO_HOME = [
  "certificate", "community", "dashboard", "hub", "learn", "login",
  "portals", "pricing", "signup", "tools", "verticals",
];

// Blog posts are static files too: /blog/<slug> serves public/blog/<slug>.html.
// The list comes from docs/blog/build.mjs. Any other /blog/... path (the old
// app blog's posts) goes to the blog index.
const POST_SLUGS = (published as { slug: string }[]).map((p) => p.slug);
const BLOG_KNOWN = [...POST_SLUGS, "feed\\.xml", ...POST_SLUGS.map((s) => `${s}\\.html`)].join("|");

const nextConfig: NextConfig = {
  // Book PDFs live outside /public (payment-gated). Make sure Vercel bundles
  // them with the download route's serverless function.
  outputFileTracingIncludes: {
    "/api/download": ["./app/private/books/*.pdf"],
  },
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/", destination: "/index.html" },
        { source: `/:page(${PAGES.join("|")})`, destination: "/:page.html" },
        ...(POST_SLUGS.length
          ? [{ source: `/blog/:slug(${POST_SLUGS.join("|")})`, destination: "/blog/:slug.html" }]
          : []),
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async redirects() {
    return [
      { source: "/index.html", destination: "/", permanent: true },
      { source: `/:page(${PAGES.join("|")}).html`, destination: "/:page", permanent: true },
      ...(POST_SLUGS.length
        ? [{ source: `/blog/:slug(${POST_SLUGS.join("|")}).html`, destination: "/blog/:slug", permanent: true }]
        : []),
      { source: `/blog/:rest((?!(?:${BLOG_KNOWN})$).+)`, destination: "/blog", permanent: false },
      { source: "/contact", destination: "/teams", permanent: false },
      ...OLD_TO_HOME.flatMap((p) => [
        { source: `/${p}`, destination: "/", permanent: false },
        { source: `/${p}/:path*`, destination: "/", permanent: false },
      ]),
    ];
  },
};

export default nextConfig;
