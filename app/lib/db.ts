import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

/**
 * Server-side Postgres (Neon) for form signups and the newsletter list.
 *
 * DATABASE_URL points at the "yorksims" database with a login that can only
 * read and write that database. Tables: leads, newsletter_sends (see
 * docs/blog/README.md). NEVER import this from a client component.
 */
let cached: NeonQueryFunction<false, false> | null = null;

export function getSql(): NeonQueryFunction<false, false> {
  if (cached) return cached;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  cached = neon(url);
  return cached;
}
