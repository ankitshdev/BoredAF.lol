import { defineCloudflareConfig } from "@opennextjs/cloudflare";

/**
 * All app data is fetched client-side from Supabase, so there is no
 * server-side ISR / data cache to persist. The default (in-memory)
 * incremental cache is enough; add an R2 bucket + r2IncrementalCache
 * here if server-rendered caching is introduced later.
 */
export default defineCloudflareConfig({});
