import { getSql } from "../lib/db";

/**
 * Newsletter unsubscribe.
 *
 * Every monthly email links to /unsubscribe?t=<token>, where the token is the
 * subscriber's leads.unsub_token.
 *
 *   GET   shows a confirm button. It changes nothing, because mail scanners
 *         and link previews open every link in an email.
 *   POST  takes the reader off the list. Mail apps also POST here directly
 *         for the one click "Unsubscribe" button (List-Unsubscribe-Post).
 *
 * Signing up again on the site puts a reader back on the list.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function page(title: string, body: string, status = 200): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | York Sims, Jr.</title>
<meta name="robots" content="noindex">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@600;700;800;900&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,400&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/style.css">
<link rel="icon" href="/favicon.ico" sizes="any">
</head>
<body>
<header class="masthead compact wrap">
  <a class="nameplate" href="/">York Sims<span class="jr">Jr.</span></a>
  <nav class="mast-nav" aria-label="Main"><a href="/books">Books</a><a href="/read">Read the intro</a><a href="/blog">Blog</a><a href="/about">About</a><a href="/teams">Teams</a></nav>
</header>
<main id="main">
<section class="wrap unsub">
  <h1>${title}</h1>
  ${body}
</section>
</main>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

const BAD_LINK = () =>
  page(
    "That link didn't work",
    `<p>The unsubscribe link looks incomplete. Email <a href="mailto:york@yorksims.com">york@yorksims.com</a> and I'll take you off the list myself.</p>`,
    400
  );

const TRY_AGAIN = () =>
  page(
    "Something went wrong",
    `<p>That didn't go through. Try the link again in a minute, or email <a href="mailto:york@yorksims.com">york@yorksims.com</a> and I'll take you off the list myself.</p>`,
    500
  );

function tokenFrom(request: Request): string | null {
  const t = new URL(request.url).searchParams.get("t");
  return t && UUID.test(t) ? t : null;
}

export async function GET(request: Request) {
  const token = tokenFrom(request);
  if (!token) return BAD_LINK();
  return page(
    "Unsubscribe from the monthly email?",
    `<p>One click and you're off the list. You can always sign up again on the <a href="/blog">blog</a>.</p>
  <form method="post" action="/unsubscribe?t=${token}"><button class="btn primary" type="submit">Unsubscribe</button></form>`
  );
}

export async function POST(request: Request) {
  const token = tokenFrom(request);
  if (!token) return BAD_LINK();
  try {
    await getSql().query(
      `update leads set unsubscribed_at = coalesce(unsubscribed_at, now()) where unsub_token = $1::uuid`,
      [token]
    );
  } catch (err) {
    console.error("[unsubscribe] failed", err instanceof Error ? err.message : String(err));
    return TRY_AGAIN();
  }
  // Same answer whether or not the token matched a row, so the page can't be
  // used to test which tokens exist.
  return page(
    "You're unsubscribed",
    `<p>You won't get the monthly email anymore. If that was a mistake, sign up again on the <a href="/blog">blog</a>.</p>`
  );
}
