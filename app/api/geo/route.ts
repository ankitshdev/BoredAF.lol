import { getCloudflareContext } from "@opennextjs/cloudflare";

export const dynamic = "force-dynamic";

/**
 * Approximate country and city of the caller from Cloudflare's IP
 * geolocation. Used only to fill in a region for people who never entered
 * one or shared a location, so chat partners still see roughly where they are.
 */
export function GET() {
  let country: string | null = null;
  let city: string | null = null;
  try {
    const cf = getCloudflareContext().cf as
      | { country?: string; city?: string }
      | undefined;
    const code = cf?.country?.trim().toUpperCase();
    // "XX"/"T1" are Cloudflare's unknown/Tor codes.
    if (code && /^[A-Z]{2}$/.test(code) && code !== "XX" && code !== "T1") {
      country = new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? null;
    }
    city = cf?.city?.trim() || null;
  } catch {
    // Not running on Cloudflare (e.g. plain next dev): no geo data.
  }
  return Response.json(
    { country, city },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
