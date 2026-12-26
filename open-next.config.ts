import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

/**
 * Serve prerendered pages straight from the build output instead of rendering
 * them again on every request, which ran past the Worker CPU limit.
 * Read-only cache: switch to R2 before adding `revalidate` anywhere.
 */
export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
  enableCacheInterception: true,
});
