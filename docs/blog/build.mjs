#!/usr/bin/env node
/**
 * Blog builder for the static author site.
 *
 *   node docs/blog/build.mjs
 *
 * Reads every post in docs/blog/posts/*.md and writes:
 *   public/blog.html             the blog index, served at /blog
 *   public/blog/<slug>.html      one page per post, served at /blog/<slug>
 *   public/blog/feed.xml         RSS
 *   app/lib/blog-published.json  slug list for the sitemap and next.config.ts
 * and refreshes the "From the blog" block on the home page, between the
 * <!-- blog:start --> and <!-- blog:end --> markers in public/index.html.
 *
 * The output is committed, like the rest of /public. Nothing here runs on
 * Vercel. No dependencies: the Markdown subset below is all a post needs.
 * See docs/blog/README.md for how to write a post.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const POSTS_DIR = path.join(ROOT, "docs/blog/posts");
const PUBLIC = path.join(ROOT, "public");
const SITE = "https://yorksims.com";
const DEFAULT_AUTHOR = "Cassidy Sims";
const DEFAULT_IMAGE = "/img/share-built-for-more.jpg";
const WORDS_PER_MINUTE = 230;

/* ---------------- text helpers ---------------- */

export function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
const attr = (s) => escapeHtml(s).replace(/"/g, "&quot;");

/** Straight quotes to curly, the way the rest of the site is typeset. */
export function smartQuotes(s) {
  return s
    .replace(/(^|[\s(\[{\u2014\u2013-])"/g, "$1\u201c")
    .replace(/"/g, "\u201d")
    .replace(/(^|[\s(\[{\u2014\u2013-])'/g, "$1\u2018")
    .replace(/'/g, "\u2019");
}

function safeUrl(url) {
  return /^(https?:\/\/|\/|mailto:|#)/i.test(url) ? url : null;
}

/** Inline Markdown: **bold**, *italic*, [text](url). Input is raw text. */
export function inline(raw) {
  const links = [];
  // Pull links out first so quotes and emphasis never touch a URL.
  let s = raw.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, url) => {
    const ok = safeUrl(url);
    if (!ok) return text;
    links.push({ text, url: ok });
    return `\u0000${links.length - 1}\u0000`;
  });
  const fmt = (t) =>
    escapeHtml(smartQuotes(t))
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?![*\w])/g, "$1<em>$2</em>")
      .replace(/(^|[^\w])_([^_\s][^_]*?)_(?![\w])/g, "$1<em>$2</em>");
  s = fmt(s);
  return s.replace(/\u0000(\d+)\u0000/g, (m, i) => {
    const { text, url } = links[Number(i)];
    const ext = /^https?:\/\//i.test(url) && !url.startsWith(SITE);
    return `<a href="${attr(url)}"${ext ? ' target="_blank" rel="noopener"' : ""}>${fmt(text)}</a>`;
  });
}

/** Block Markdown to HTML. Supports the subset documented in the README. */
export function markdownToHtml(md) {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let i = 0;
  let firstPara = true;
  const isBlank = (l) => /^\s*$/.test(l);
  const isSpecial = (l) =>
    /^(#{2,3}\s|>\s?|[-*]\s+|\d+[.)]\s+|!\[)/.test(l) || /^\s*(-{3,}|\*{3,})\s*$/.test(l);

  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) { i++; continue; }

    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      out.push('<p class="orn" aria-hidden="true">* * *</p>');
      i++; continue;
    }
    let m;
    if ((m = line.match(/^(#{2,3})\s+(.*)$/))) {
      const tag = m[1].length === 2 ? "h2" : "h3";
      out.push(`<${tag}>${inline(m[2].trim())}</${tag}>`);
      i++; continue;
    }
    if ((m = line.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)\s*$/))) {
      const src = safeUrl(m[2]);
      if (src) {
        const cap = m[3] ? `<figcaption class="caption">${inline(m[3])}</figcaption>` : "";
        out.push(`<figure><img src="${attr(src)}" alt="${attr(smartQuotes(m[1]))}" loading="lazy">${cap}</figure>`);
      }
      i++; continue;
    }
    if (/^>\s?/.test(line)) {
      const paras = [[]];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        const t = lines[i].replace(/^>\s?/, "");
        if (isBlank(t)) paras.push([]); else paras[paras.length - 1].push(t.trim());
        i++;
      }
      const body = paras.filter((p) => p.length).map((p) => `<p>${inline(p.join(" "))}</p>`).join("");
      out.push(`<blockquote class="pull">${body}</blockquote>`);
      continue;
    }
    if (/^[-*]\s+/.test(line) || /^\d+[.)]\s+/.test(line)) {
      const ordered = /^\d+[.)]\s+/.test(line);
      const re = ordered ? /^\d+[.)]\s+/ : /^[-*]\s+/;
      const items = [];
      while (i < lines.length && re.test(lines[i])) {
        let item = lines[i].replace(re, "").trim();
        i++;
        // A wrapped list line continues until a blank or the next block.
        while (i < lines.length && !isBlank(lines[i]) && !isSpecial(lines[i])) { item += " " + lines[i].trim(); i++; }
        items.push(`<li>${inline(item)}</li>`);
      }
      out.push(`<${ordered ? "ol" : "ul"}>${items.join("")}</${ordered ? "ol" : "ul"}>`);
      continue;
    }
    const para = [];
    while (i < lines.length && !isBlank(lines[i]) && !isSpecial(lines[i])) { para.push(lines[i].trim()); i++; }
    out.push(`<p${firstPara ? ' class="first"' : ""}>${inline(para.join(" "))}</p>`);
    firstPara = false;
  }
  return out.join("\n");
}

/** `key: value` lines between two `---` fences at the top of the file. */
export function parseFrontMatter(src) {
  const m = src.replace(/\r\n?/g, "\n").match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: src };
  const data = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    data[kv[1]] = v;
  }
  return { data, body: m[2] };
}

export function readingMinutes(text) {
  const words = text.replace(/[#>*_!\[\]()]/g, " ").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function longDate(iso) {
  const [y, mo, d] = iso.split("-").map(Number);
  return `${MONTHS[mo - 1]} ${d}, ${y}`;
}

/* ---------------- loading posts ---------------- */

export function loadPosts(dir = POSTS_DIR, { includeDrafts = false } = {}) {
  if (!fs.existsSync(dir)) return [];
  const posts = [];
  for (const file of fs.readdirSync(dir).sort()) {
    if (!file.endsWith(".md") || file.startsWith("_")) continue;
    const slug = file.replace(/\.md$/, "");
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw new Error(`${file}: file name must be lowercase words joined by hyphens`);
    const { data, body } = parseFrontMatter(fs.readFileSync(path.join(dir, file), "utf8"));
    for (const k of ["title", "date", "description"]) if (!data[k]) throw new Error(`${file}: missing "${k}" at the top of the file`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date)) throw new Error(`${file}: date must look like 2027-01-15`);
    if (data.description.length > 200) throw new Error(`${file}: description is ${data.description.length} characters; keep it under 200`);
    if (data.image && !data.imageAlt) throw new Error(`${file}: add imageAlt to describe the image`);
    if (data.draft === "true" && !includeDrafts) continue;
    posts.push({
      slug,
      title: data.title,
      date: data.date,
      description: data.description,
      author: data.author || DEFAULT_AUTHOR,
      image: data.image || null,
      imageAlt: data.imageAlt || "",
      imageCaption: data.imageCaption || "",
      minutes: readingMinutes(body),
      html: markdownToHtml(body),
    });
  }
  // Newest first; ties broken by slug so the order never flips between runs.
  return posts.sort((a, b) => (a.date === b.date ? a.slug.localeCompare(b.slug) : a.date < b.date ? 1 : -1));
}

/* ---------------- page pieces ---------------- */

const FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@600;700;800;900&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,400&display=swap" rel="stylesheet">';
const ICONS = '<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/icon.png" type="image/png"><link rel="apple-touch-icon" href="/apple-icon.png">';

function head({ title, description, url, image, type, jsonLd, extra = "" }) {
  const img = image.startsWith("http") ? image : SITE + image;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${attr(description)}">
<link rel="canonical" href="${url}">
<meta property="og:site_name" content="York Sims, Jr.">
<meta property="og:type" content="${type}">
<meta property="og:title" content="${attr(title)}">
<meta property="og:description" content="${attr(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${attr(img)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="alternate" type="application/rss+xml" title="York Sims, Jr. blog" href="${SITE}/blog/feed.xml">
${extra}${FONTS}
<link rel="stylesheet" href="/style.css">
${ICONS}
<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>
</head>`;
}

const MASTHEAD = `<a class="skip" href="#main">Skip to content</a>
<header class="masthead compact wrap">
  <a class="nameplate" href="/">York Sims<span class="jr">Jr.</span></a>
  <nav class="mast-nav" aria-label="Main"><a href="/books">Books</a><a href="/read">Read the intro</a><a href="/blog" aria-current="page">Blog</a><a href="/about">About</a><a href="/teams">Teams</a></nav>
</header>`;

const FOOTER = `<footer class="colophon">
  <div class="wrap cols">
    <div>
      <p class="sig">York Sims, Jr.</p>
      <p>Folsom, California. Write me at <a href="mailto:york@yorksims.com">york@yorksims.com</a>, I read everything.</p>
    </div>
    <div>
      <p class="fine"><a href="mailto:york@yorksims.com">Contact</a> &nbsp; <a href="/orders">Orders and delivery</a> &nbsp; <a href="https://yorksims.com/privacy">Privacy</a> &nbsp; <a href="https://yorksims.com/terms">Terms</a></p>
      <p class="fine">© 2026 York Sims, Jr.</p>
    </div>
  </div>
</footer>
<script src="/site.js" defer></script>

</body>
</html>
`;

/** The newsletter form. `id` keeps field ids unique when a page has other forms. */
export function subscribeForm(id = "nl") {
  return `<form class="form subscribe-form" data-lead="newsletter" data-done="You're subscribed. The next email goes out with the next post.">
      <label for="${id}-email">Email</label>
      <input id="${id}-email" type="email" autocomplete="email" required>
      <label for="${id}-role">I am</label>
      <select id="${id}-role"><option>An athlete</option><option>A parent</option><option>A coach</option><option>Something else</option></select>
      <input class="hp" tabindex="-1" autocomplete="off" aria-hidden="true" name="company">
      <button class="btn primary" type="submit">Subscribe</button>
      <p class="preview-note" aria-live="polite"></p>
    </form>`;
}

function subscribeBand(headingId) {
  return `<section class="subscribe" id="subscribe" aria-labelledby="${headingId}">
  <div class="wrap subscribe-grid">
    <div>
      <h2 id="${headingId}">Get the monthly email</h2>
      <p>One email a month with the newest post and what’s happening with the books. No spam, and every email has an unsubscribe link.</p>
    </div>
    ${subscribeForm("nl")}
  </div>
</section>`;
}

/* ---------------- pages ---------------- */

export function renderIndex(posts) {
  const title = "Blog | York Sims, Jr.";
  const description = "Stories and practical help for athletes, parents and coaches on life after the last game. From the home of Built For More.";
  const url = `${SITE}/blog`;
  const item = (p, featured) => `    <li class="post-item${featured ? " featured" : ""}">
      <time datetime="${p.date}">${longDate(p.date)}</time>
      <div>
        <h2><a href="/blog/${p.slug}">${escapeHtml(smartQuotes(p.title))}</a></h2>
        <p>${escapeHtml(smartQuotes(p.description))}</p>
        <p class="post-item-meta">By ${escapeHtml(p.author)} · ${p.minutes} min read</p>
        <a class="read-link" href="/blog/${p.slug}" aria-label="Read ${attr(p.title)}">Read the post</a>
      </div>
    </li>`;
  const list = posts.length
    ? `  <ol class="post-list" reversed>\n${posts.map((p, i) => item(p, i === 0)).join("\n")}\n  </ol>`
    : `  <div class="post-empty">
    <h2>The first post is on its way.</h2>
    <p>Subscribe below and it will land in your inbox the day it goes up.</p>
    <a class="read-link" href="#subscribe">Get the monthly email</a>
  </div>`;
  const jsonLd = {
    "@context": "https://schema.org", "@type": "Blog", name: "York Sims, Jr. blog", url,
    description,
    blogPost: posts.map((p) => ({ "@type": "BlogPosting", headline: p.title, url: `${SITE}/blog/${p.slug}`, datePublished: p.date, author: { "@type": "Person", name: p.author } })),
  };
  return `${head({ title, description, url, image: DEFAULT_IMAGE, type: "website", jsonLd })}
<body>
${MASTHEAD}
<main id="main">
<section class="wrap blog-head" aria-labelledby="blog-h">
  <p class="label">The blog</p>
  <h1 id="blog-h">Life after the last game</h1>
  <p class="dek">Stories and practical help for athletes, parents and coaches. Written by ${DEFAULT_AUTHOR}, from the home of <a href="/built-for-more"><em>Built For More</em></a>.</p>
</section>
<section class="wrap" aria-label="Posts">
${list}
</section>
${subscribeBand("sub-h")}
</main>
${FOOTER}`;
}

export function renderPost(p, newer, older) {
  const title = `${p.title} | York Sims, Jr.`;
  const url = `${SITE}/blog/${p.slug}`;
  const image = p.image || DEFAULT_IMAGE;
  const jsonLd = {
    "@context": "https://schema.org", "@type": "BlogPosting", headline: p.title, description: p.description,
    datePublished: p.date, dateModified: p.date, url, mainEntityOfPage: url,
    image: image.startsWith("http") ? image : SITE + image,
    author: { "@type": "Person", name: p.author },
    publisher: { "@type": "Person", name: "York Sims, Jr.", url: SITE },
  };
  const hero = p.image
    ? `\n  <figure class="post-hero"><img src="${attr(p.image)}" alt="${attr(smartQuotes(p.imageAlt))}" fetchpriority="high">${p.imageCaption ? `<figcaption class="caption">${inline(p.imageCaption)}</figcaption>` : ""}</figure>`
    : "";
  const nav = newer || older
    ? `\n  <nav class="post-nav" aria-label="More posts">
    ${older ? `<a href="/blog/${older.slug}"><span>Earlier</span>${escapeHtml(smartQuotes(older.title))}</a>` : "<span></span>"}
    ${newer ? `<a class="next" href="/blog/${newer.slug}"><span>Next</span>${escapeHtml(smartQuotes(newer.title))}</a>` : ""}
  </nav>`
    : "";
  return `${head({ title, description: p.description, url, image, type: "article", jsonLd, extra: `<meta property="article:published_time" content="${p.date}">\n<meta property="article:author" content="${attr(p.author)}">\n` })}
<body>
${MASTHEAD}
<main id="main">
<div class="progress" aria-hidden="true"></div>
<article class="reader">
  <header class="post-head">
    <p class="label"><a href="/blog">The blog</a></p>
    <h1>${escapeHtml(smartQuotes(p.title))}</h1>
    <p class="post-meta">By ${escapeHtml(p.author)} · <time datetime="${p.date}">${longDate(p.date)}</time> · ${p.minutes} min read</p>${hero}
  </header>
  <div class="chapter post-body">
${p.html}
  </div>
  <footer class="post-end">
    <a class="book-card" href="/built-for-more">
      <img src="/img/book-built-for-more.webp" alt="" width="1500" height="2000" loading="lazy">
      <span><strong>Built For More</strong> is York’s book for athletes who love their sport and need a future beyond it. <span class="book-card-go">See the book</span></span>
    </a>${nav}
    <p class="post-back"><a class="read-link" href="/blog">All posts</a></p>
  </footer>
</article>
${subscribeBand("sub-h")}
</main>
${FOOTER}`;
}

export function renderFeed(posts) {
  const items = posts.map((p) => `  <item>
    <title>${escapeHtml(p.title)}</title>
    <link>${SITE}/blog/${p.slug}</link>
    <guid isPermaLink="true">${SITE}/blog/${p.slug}</guid>
    <pubDate>${new Date(p.date + "T12:00:00Z").toUTCString()}</pubDate>
    <description>${escapeHtml(p.description)}</description>
  </item>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>York Sims, Jr. blog</title>
  <link>${SITE}/blog</link>
  <atom:link href="${SITE}/blog/feed.xml" rel="self" type="application/rss+xml"/>
  <description>Stories and practical help for athletes, parents and coaches on life after the last game.</description>
  <language>en-us</language>
${items}
</channel>
</rss>
`;
}

/** The home page block: the newest post (when there is one) beside the signup. */
export function renderHomeBlock(posts) {
  const latest = posts[0];
  const left = latest
    ? `<div>
    <p class="label">From the blog</p>
    <h2 id="home-blog-h"><a href="/blog/${latest.slug}">${escapeHtml(smartQuotes(latest.title))}</a></h2>
    <p>${escapeHtml(smartQuotes(latest.description))}</p>
    <a class="read-link" href="/blog/${latest.slug}" aria-label="Read ${attr(latest.title)}">Read the post</a> &nbsp; <a class="read-link" href="/blog">All posts</a>
  </div>`
    : `<div>
    <p class="label">The blog</p>
    <h2 id="home-blog-h">Get the monthly email</h2>
    <p>Stories and practical help for athletes, parents and coaches, written by ${DEFAULT_AUTHOR}. One email a month, starting with the first post.</p>
    <a class="read-link" href="/blog">Visit the blog</a>
  </div>`;
  const formLead = latest ? `\n    <p class="small">Get one email a month with the newest post.</p>` : "";
  return `<section class="wrap from-blog" id="newsletter" aria-labelledby="home-blog-h">
  ${left}
  <div>${formLead}
    ${subscribeForm("hnl")}
  </div>
</section>`;
}

const START = "<!-- blog:start (generated by docs/blog/build.mjs, do not edit by hand) -->";
const END = "<!-- blog:end -->";
export function injectHomeBlock(indexHtml, block) {
  const a = indexHtml.indexOf(START);
  const b = indexHtml.indexOf(END);
  if (a === -1 || b === -1 || b < a) throw new Error("public/index.html is missing the blog:start / blog:end markers");
  return indexHtml.slice(0, a) + START + "\n" + block + "\n" + indexHtml.slice(b);
}

/* ---------------- main ---------------- */

export function build({ postsDir = POSTS_DIR, includeDrafts = false, log = console.log } = {}) {
  const posts = loadPosts(postsDir, { includeDrafts });
  const blogDir = path.join(PUBLIC, "blog");
  fs.mkdirSync(blogDir, { recursive: true });

  // Remove pages for posts that were deleted, renamed or turned back into drafts.
  const keep = new Set(posts.map((p) => `${p.slug}.html`));
  for (const f of fs.readdirSync(blogDir)) {
    if (f.endsWith(".html") && !keep.has(f)) { fs.unlinkSync(path.join(blogDir, f)); log(`removed public/blog/${f}`); }
  }

  fs.writeFileSync(path.join(PUBLIC, "blog.html"), renderIndex(posts));
  posts.forEach((p, i) => fs.writeFileSync(path.join(blogDir, `${p.slug}.html`), renderPost(p, posts[i - 1], posts[i + 1])));
  fs.writeFileSync(path.join(blogDir, "feed.xml"), renderFeed(posts));
  fs.writeFileSync(
    path.join(ROOT, "app/lib/blog-published.json"),
    JSON.stringify(posts.map(({ slug, title, date }) => ({ slug, title, date })), null, 2) + "\n"
  );
  const indexPath = path.join(PUBLIC, "index.html");
  fs.writeFileSync(indexPath, injectHomeBlock(fs.readFileSync(indexPath, "utf8"), renderHomeBlock(posts)));

  log(`Built ${posts.length} post${posts.length === 1 ? "" : "s"}: ${posts.map((p) => p.slug).join(", ") || "none yet"}`);
  return posts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    // --drafts also builds posts marked draft: true (for a local look only).
    // --posts <dir> reads posts from another folder (used to preview the example).
    const at = process.argv.indexOf("--posts");
    build({
      includeDrafts: process.argv.includes("--drafts"),
      postsDir: at > -1 ? path.resolve(process.argv[at + 1]) : POSTS_DIR,
    });
  } catch (e) {
    console.error("Blog build failed: " + e.message);
    process.exit(1);
  }
}
