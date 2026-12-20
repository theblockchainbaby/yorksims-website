# The blog

The blog at yorksims.com/blog is part of the static author site in `/public`.
Posts are plain text files in `docs/blog/posts/`. A small script turns them
into pages. Cassidy writes; York (or Claude) publishes.

## Publish a post

1. Copy `posts/_example.md` to a new file named for the post, in lowercase
   words joined by hyphens. The file name becomes the web address:
   `posts/the-night-the-season-ends.md` is `yorksims.com/blog/the-night-the-season-ends`.
2. Fill in the top of the file:

   ```
   ---
   title: The headline readers see
   date: 2027-01-15
   description: One or two sentences, under 200 characters. Shows on the blog page, in Google and when the link is shared.
   author: Cassidy Sims
   ---
   ```

   Optional lines: `image: /img/blog/photo.jpg`, `imageAlt: what the photo shows`
   (required with an image), `imageCaption: a caption`, and `draft: true` to keep
   a post off the site until it's ready.
3. Write the post under the second `---`. The example file shows every bit of
   formatting the blog supports: headings, bold, italics, links, lists, pull
   quotes, photos and section breaks.
4. Put any photos in `public/img/blog/`.
5. Run `node docs/blog/build.mjs` from the repo root.
6. Look at it: `npm run dev`, then open `http://localhost:3000/blog`.
7. Commit everything the build changed (`public/blog.html`, `public/blog/`,
   `public/index.html`, `app/lib/blog-published.json`) with the post, and push.
   Vercel deploys it.

To see a draft without publishing it: `node docs/blog/build.mjs --drafts`, look,
then run the build again without `--drafts` before committing.

## What the build writes

| File | What it is |
|---|---|
| `public/blog.html` | The blog page, newest post first |
| `public/blog/<slug>.html` | One page per post |
| `public/blog/feed.xml` | RSS feed |
| `app/lib/blog-published.json` | Post list for the sitemap and `next.config.ts` |
| `public/index.html` | Only the block between the `blog:start` and `blog:end` comments: newest post and the signup |

Never edit those by hand; the next build overwrites them.

## The monthly email

**Signing up.** Every signup form posts to `/api/leads` with the source
`newsletter`. The route saves the row to Postgres and emails York a notice.

**The database** is Neon: the VitrOS project, in its own database named
`yorksims`, reached with the login `yorksims_site`, which can read and write
only that database. The address is `DATABASE_URL` on Vercel and in
`.env.local`. (The original Supabase project was paused for inactivity on
2026-05-27 and later removed; nothing was saved to a database from then until
2026-12-20.) Tables:

- `leads`: one row per email per form. `source = 'newsletter'` is the list.
  `unsubscribed_at` is set when a reader leaves; `unsub_token` is their
  private unsubscribe key.
- `newsletter_sends`: one row per subscriber per issue, so an issue never
  goes to the same address twice.

```sql
select email, metadata->>'I am' as reader, created_at
from leads where source = 'newsletter' and unsubscribed_at is null order by created_at;
```

**Unsubscribing.** Each email links to `/unsubscribe?t=<token>`
(`app/unsubscribe/route.ts`). Signing up again puts a reader back on the list.

**Sending.** York sends each issue by hand from MoltBot, through Gmail:

```
cd ~/MoltBot
./venv/bin/python scripts/newsletter_send.py <post-slug> --dry-run   # preview, sends nothing
./venv/bin/python scripts/newsletter_send.py <post-slug> --test      # one copy to York only
./venv/bin/python scripts/newsletter_send.py <post-slug> --send      # everyone on the list
```

The footer carries the mailing address the law requires for bulk email.
