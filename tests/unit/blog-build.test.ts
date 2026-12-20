import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as blog from "../../docs/blog/build.mjs";
import published from "../../app/lib/blog-published.json";
import sitemap from "../../app/sitemap";

function tmpPosts(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-"));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  return dir;
}
const post = (title: string, date: string, extra = "") =>
  `---\ntitle: ${title}\ndate: ${date}\ndescription: A short description.\n${extra}---\n\nFirst paragraph.\n`;

describe("blog markdown", () => {
  it("renders paragraphs, headings, lists, quotes and breaks", () => {
    const html = blog.markdownToHtml("Hello **there** and *you*.\n\n## Part one\n\n- a\n- b\n\n1. one\n2. two\n\n> Quote me.\n\n---\n\nEnd.");
    expect(html).toContain('<p class="first">Hello <strong>there</strong> and <em>you</em>.</p>');
    expect(html).toContain("<h2>Part one</h2>");
    expect(html).toContain("<ul><li>a</li><li>b</li></ul>");
    expect(html).toContain("<ol><li>one</li><li>two</li></ol>");
    expect(html).toContain('<blockquote class="pull"><p>Quote me.</p></blockquote>');
    expect(html).toContain('class="orn"');
    expect(html).toContain("<p>End.</p>");
  });

  it("escapes HTML so a post can never inject markup", () => {
    const html = blog.markdownToHtml('<script>alert(1)</script> & "quoted"');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&amp;");
    expect(html).toContain("“quoted”");
  });

  it("keeps safe links, opens outside links in a new tab, drops unsafe ones", () => {
    expect(blog.inline("[intro](/read)")).toBe('<a href="/read">intro</a>');
    expect(blog.inline("[x](https://example.com/a_b)")).toBe('<a href="https://example.com/a_b" target="_blank" rel="noopener">x</a>');
    expect(blog.inline("[bad](javascript:alert(1))")).not.toContain("href");
  });

  it("turns apostrophes curly", () => {
    expect(blog.inline("it's the athlete's turn")).toBe("it’s the athlete’s turn");
  });

  it("renders an image with alt text and caption", () => {
    const html = blog.markdownToHtml('![A team huddle](/img/blog/huddle.jpg "Senior night.")');
    expect(html).toContain('<img src="/img/blog/huddle.jpg" alt="A team huddle" loading="lazy">');
    expect(html).toContain('<figcaption class="caption">Senior night.</figcaption>');
  });
});

describe("blog posts", () => {
  it("reads front matter and formats dates without a time zone shift", () => {
    const { data, body } = blog.parseFrontMatter(post("My title: with a colon", "2027-01-01")) as { data: Record<string, string>; body: string };
    expect(data.title).toBe("My title: with a colon");
    expect(body.trim()).toBe("First paragraph.");
    expect(blog.longDate("2027-01-01")).toBe("January 1, 2027");
  });

  it("sorts newest first and skips drafts and underscore files", () => {
    const dir = tmpPosts({
      "older-post.md": post("Older", "2027-01-15"),
      "newer-post.md": post("Newer", "2027-02-12"),
      "not-ready.md": post("Draft", "2027-03-01", "draft: true\n"),
      "_example.md": post("Example", "2027-04-01"),
    });
    expect(blog.loadPosts(dir).map((p: { slug: string }) => p.slug)).toEqual(["newer-post", "older-post"]);
    expect(blog.loadPosts(dir, { includeDrafts: true })).toHaveLength(3);
  });

  it("refuses a post with a missing title, a bad date or a bad file name", () => {
    expect(() => blog.loadPosts(tmpPosts({ "a.md": "---\ndate: 2027-01-01\ndescription: x\n---\nHi" }))).toThrow(/title/);
    expect(() => blog.loadPosts(tmpPosts({ "a.md": post("T", "Jan 1") }))).toThrow(/date/);
    expect(() => blog.loadPosts(tmpPosts({ "Bad Name.md": post("T", "2027-01-01") }))).toThrow(/file name/);
    expect(() => blog.loadPosts(tmpPosts({ "a.md": post("T", "2027-01-01", "image: /img/x.jpg\n") }))).toThrow(/imageAlt/);
  });
});

describe("blog pages", () => {
  const dir = tmpPosts({ "older-post.md": post("Older", "2027-01-15"), "newer-post.md": post("Newer", "2027-02-12") });
  const posts = blog.loadPosts(dir);

  it("index lists every post and carries the newsletter form", () => {
    const html = blog.renderIndex(posts);
    expect(html).toContain('href="/blog/newer-post"');
    expect(html).toContain('href="/blog/older-post"');
    expect(html).toContain('data-lead="newsletter"');
    expect(html).toContain('<link rel="canonical" href="https://yorksims.com/blog">');
  });

  it("index with no posts still invites a signup", () => {
    const html = blog.renderIndex([]);
    expect(html).toContain("The first post is on its way.");
    expect(html).toContain('data-lead="newsletter"');
  });

  it("post page has the byline, canonical URL, structured data and next/earlier links", () => {
    const html = blog.renderPost(posts[1], posts[0], undefined);
    expect(html).toContain("By Cassidy Sims");
    expect(html).toContain('<link rel="canonical" href="https://yorksims.com/blog/older-post">');
    expect(html).toContain('"@type":"BlogPosting"');
    expect(html).toContain('href="/blog/newer-post"');
    expect(html).toContain('data-lead="newsletter"');
  });

  it("feed lists every post", () => {
    const xml = blog.renderFeed(posts);
    expect(xml).toContain("<link>https://yorksims.com/blog/newer-post</link>");
    expect(xml.match(/<item>/g)).toHaveLength(2);
  });

  it("home block swaps only what sits between the markers", () => {
    const page = "A\n<!-- blog:start (generated by docs/blog/build.mjs, do not edit by hand) -->\nold\n<!-- blog:end -->\nB";
    const out = blog.injectHomeBlock(page, blog.renderHomeBlock(posts));
    expect(out.startsWith("A\n")).toBe(true);
    expect(out.endsWith("<!-- blog:end -->\nB")).toBe(true);
    expect(out).not.toContain("old");
    expect(out).toContain('href="/blog/newer-post"');
    expect(() => blog.injectHomeBlock("no markers", "x")).toThrow(/markers/);
  });
});

describe("what is committed matches the posts folder", () => {
  const real = blog.loadPosts();

  it("blog-published.json lists exactly the published posts", () => {
    expect((published as { slug: string }[]).map((p) => p.slug)).toEqual(real.map((p: { slug: string }) => p.slug));
  });

  it("every published post has its page, and the index is built", () => {
    const pub = path.resolve(__dirname, "../../public");
    expect(fs.existsSync(path.join(pub, "blog.html"))).toBe(true);
    for (const p of real) expect(fs.existsSync(path.join(pub, "blog", `${p.slug}.html`))).toBe(true);
    expect(fs.readFileSync(path.join(pub, "index.html"), "utf8")).toContain('data-lead="newsletter"');
  });

  it("sitemap includes the blog and every post", () => {
    const urls = sitemap().map((e) => e.url);
    expect(urls).toContain("https://yorksims.com/blog");
    for (const p of real) expect(urls).toContain(`https://yorksims.com/blog/${p.slug}`);
  });
});
