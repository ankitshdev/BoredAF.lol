---
name: boredaf-blog-post
description: Use when adding, editing or publishing a blog post on BoredAF.lol (this repo). Covers where posts live, registering them, sitemap and llms.txt, product facts to quote, checks, and the deploy with the share-image swap. Use together with the global blog-writer skill for research and writing.
---

# Adding a BoredAF.lol blog post

Research and write with the **blog-writer** skill first (Keyword Planner, sources, rubric). This skill covers the repo steps.

## Files

1. `content/blog/<name>.tsx` exports `post: BlogPost` (`slug`, `title`, `description` ~150 chars, `date` YYYY-MM-DD, `takeaways`, `body`). Copy an existing post for the shape. Body is plain JSX (`h2`, `h3`, `p`, `ul`, `ol`, `strong`); links use `A` from `@/components/blog-link` (internal paths via next/link, external ones open in a new tab). Use `&rsquo;` / `&ldquo;` entities as the other posts do.
2. Register it in `lib/blog.ts` `POSTS` (newest first).
3. Add the URL to `app/sitemap.xml` with `<lastmod>`, and a line under Links in `public/llms.txt`.
4. Link the new post from at least one existing post, and link out to `/`, `/safety`, `/privacy` or `/pricing` where relevant.

`app/blog/[slug]/page.tsx` renders the title, date, Key takeaways box, body, call to action, metadata, canonical URL and BlogPosting JSON-LD. Don't duplicate those in the post.

## Product facts (check against code before quoting; these change)

- Text-only, adults 18+, no signup for free chat, random nickname; an account (email or Google) is optional.
- Nearby map: position snapped to a ~110 m grid plus a fixed per-user offset up to ~110 m, done in the database (`nearby_users`); distances rounded to 25 m and measured to the blurred point. Location stops being used 10 minutes after leaving Nearby; stored locations deleted after 24 h. Random Chat never uses location.
- Free range 3 / 10 / 20 / 50 km; Weekly Pass 100 km plus Region hop.
- Links, @handles and phone numbers hidden in chat; report and block in every chat.
- Messages of ended chats deleted after 7 days.
- Weekly Pass: `LEGAL.passPrice` (US$2.99), one-time, 7 days, no auto-renewal; refund window `LEGAL.refundWindowHours`.
- The site is small: never claim or imply user counts that aren't real.

## Checks

- `npx tsc --noEmit -p .` and `npx eslint app/blog content lib/blog.ts`.
- With `npm run dev` running: curl `/blog` and the new post (200), and confirm one `<h1>`, title, meta description, canonical, `og:image` and `"@type":"BlogPosting"` in the HTML.

## Publishing (only with the user's approval for each step)

1. Commit and push to `master` (scan the diff for keys first).
2. Deploy. The live share image must stay the "Live chat" version, not the "40+ online" mockup in git:
   ```bash
   cp app/opengraph-image2.png app/opengraph-image.png && rm app/opengraph-image2.png
   export NEXT_PUBLIC_SUPABASE_URL="https://asqhnfcblmsujvgwuibj.supabase.co"
   export NEXT_PUBLIC_SUPABASE_ANON_KEY="<cloud anon key; never print it>"
   npm run deploy
   git checkout -- app/opengraph-image.png app/opengraph-image2.png
   grep -rl "127.0.0.1:54321" .open-next/assets/_next/static | wc -l   # must be 0
   ```
3. Check live: the post returns 200 and has one og:image.
4. Submit the new URLs to IndexNow (key file `public/1c7f65c61f2d3e079e7ded617ddb2287.txt`, POST to `https://api.indexnow.org/indexnow`, expect 202).
