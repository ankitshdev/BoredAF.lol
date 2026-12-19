/**
 * Cloudflare Worker entry (wrangler.jsonc "main"). Wraps the worker that
 * `opennextjs-cloudflare build` generates and reports crawler visits to
 * Minilytics, because crawlers don't run the browser script. Human
 * visitors are skipped by the user-agent check, so they cost nothing.
 * Not part of the Next.js type check (tsconfig exclude); wrangler bundles it.
 */
import handler from "./.open-next/worker.js";

interface Env {
  MINILYTICS_API_KEY?: string;
}
interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}

const CRAWLER_UA =
  /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|chatgpt-user|claude-user|perplexity|bytespider/i;

const worker = {
  fetch(request: Request, env: Env, ctx: Ctx) {
    const ua = request.headers.get("user-agent") || "";
    if (env.MINILYTICS_API_KEY && CRAWLER_UA.test(ua)) {
      ctx.waitUntil(
        fetch("https://st-stats.ankitsharma-dv.workers.dev/api/v1/bots", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.MINILYTICS_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ url: request.url, user_agent: ua }),
        }).catch(() => {})
      );
    }
    return handler.fetch(request, env, ctx);
  },
};

export default worker;
