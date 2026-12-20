import { NextResponse } from "next/server";
import { getSql } from "../../lib/db";
import { notifyLead } from "../../lib/notify-lead";

/**
 * Lead capture endpoint.
 *
 * Accepts POST { email, source, toolSlug?, metadata? }
 *
 * Writes to the leads table in Postgres (Neon, DATABASE_URL) and emails York
 * a notice. `source: "newsletter"` rows are the monthly email list.
 *
 * Duplicate submissions (same email + source) return a friendly 200 with
 * `duplicate: true` rather than an error. Signing up again also clears an
 * earlier unsubscribe, so a reader who comes back is back on the list.
 */

interface LeadPayload {
  email: string;
  source: string;
  toolSlug?: string;
  metadata?: Record<string, unknown>;
}

function isValidEmail(email: unknown): email is string {
  return (
    typeof email === "string" &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
    email.length < 254
  );
}

function getClientIp(request: Request): string | null {
  // Vercel sets this header; fall back to x-real-ip for self-hosted
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip");
}

export async function POST(request: Request) {
  let payload: LeadPayload;
  try {
    payload = (await request.json()) as LeadPayload;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  if (!isValidEmail(payload.email)) {
    return NextResponse.json(
      { ok: false, error: "Invalid email" },
      { status: 400 }
    );
  }

  if (typeof payload.source !== "string" || payload.source.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Missing source" },
      { status: 400 }
    );
  }

  let duplicate = false;
  try {
    const rows = (await getSql().query(
      `insert into leads (email, source, tool_slug, metadata, ip_address, user_agent)
       values ($1, $2, $3, $4::jsonb, $5, $6)
       on conflict (lower(email), source) do update set unsubscribed_at = null
       returning (xmax = 0) as inserted`,
      [
        payload.email.toLowerCase().trim(),
        payload.source,
        payload.toolSlug ?? null,
        JSON.stringify(payload.metadata ?? {}),
        getClientIp(request),
        request.headers.get("user-agent") ?? null,
      ]
    )) as { inserted: boolean }[];
    duplicate = rows[0]?.inserted === false;
  } catch (err) {
    console.error("[leads] insert failed", {
      message: err instanceof Error ? err.message : String(err),
      source: payload.source,
    });

    // The database being down shouldn't lose the lead: if York got the
    // email, the visitor's submission still counts.
    if (await notifyLead(payload.email, payload.source, payload.metadata, false, false)) {
      return NextResponse.json({ ok: true, saved: false });
    }

    return NextResponse.json(
      { ok: false, error: "Could not save lead" },
      { status: 500 }
    );
  }

  if (duplicate) {
    await notifyLead(payload.email, payload.source, payload.metadata, true);
    return NextResponse.json({ ok: true, duplicate: true });
  }

  await notifyLead(payload.email, payload.source, payload.metadata);
  return NextResponse.json({ ok: true });
}
