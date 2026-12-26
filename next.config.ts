import os from "node:os";
import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

/**
 * Next.js 16 blocks dev assets (JS chunks, HMR) for origins other than
 * localhost. For testing on a second device on the same network (LAN or
 * Tailscale) during `next dev`, allow this machine's own network
 * addresses. Extra origins can be added via ALLOWED_DEV_ORIGINS
 * (comma-separated hostnames, no scheme or port).
 */
function devOrigins(): string[] {
  const origins = new Set<string>();
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.internal) continue;
      origins.add(net.address);
      // Origin hostnames for IPv6 literals are bracketed.
      if (net.family === "IPv6") origins.add(`[${net.address}]`);
    }
  }
  for (const entry of (process.env.ALLOWED_DEV_ORIGINS ?? "").split(",")) {
    const trimmed = entry.trim();
    if (trimmed) origins.add(trimmed);
  }
  return [...origins];
}

const nextConfig: NextConfig = {
  // Optional build output directory override (used by scripts/payments-e2e.mjs
  // so its throwaway dev server doesn't share .next with a running `npm run dev`).
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  allowedDevOrigins: devOrigins(),
  // Onboarding moved onto the landing page; keep old /setup links working.
  async redirects() {
    return [{ source: "/setup", destination: "/", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // No other site may show this one in a frame (clickjacking).
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "geolocation=(self), camera=(), microphone=()" },
          { key: "Strict-Transport-Security", value: "max-age=2592000" },
        ],
      },
    ];
  },
  // Cache Components and Partial Prefetching are disabled because
  // @opennextjs/cloudflare does not support them on Workers yet: the
  // Worker hangs on Next's setTimeout usage and requests never respond.
  // Nothing in this app uses `use cache`, so behavior is unchanged.
  // Re-enable both once https://github.com/opennextjs/opennextjs-cloudflare/pull/1318 ships.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

// Lets `next dev` use Cloudflare bindings locally (no-op outside dev).
initOpenNextCloudflareForDev();
