import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-only Supabase admin client (service_role).
 *
 * Used by payment routes to verify a caller's access token and to call
 * service_role-only RPCs (`fulfill_dodo_pass`). Never import this from a
 * client component. The service_role key lives only in server env / Worker
 * secrets (SUPABASE_SERVICE_ROLE_KEY), never in NEXT_PUBLIC_* variables.
 */

let cached: SupabaseClient | null = null;
let cachedKey = "";

export function getSupabaseAdmin(): SupabaseClient | null {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) return null;

  const cacheKey = `${url}|${serviceKey}`;
  if (!cached || cachedKey !== cacheKey) {
    cached = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    cachedKey = cacheKey;
  }
  return cached;
}
