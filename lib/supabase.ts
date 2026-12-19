import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Single shared browser client.
 *
 * The anon key is public by design: every table is protected by
 * Row Level Security and all business logic runs in SECURITY
 * DEFINER database functions. The service_role key must NEVER
 * appear in this app.
 */

let client: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

/**
 * Local-development convenience: if the configured Supabase URL points
 * at localhost/127.0.0.1 but the app itself was opened from another
 * hostname (e.g. a phone on the LAN opening http://192.168.1.5:3000),
 * point API calls at the same host on the local Supabase port.
 * Cloud URLs are always used as-is.
 */
function resolveUrl(url: string): string {
  if (typeof window === "undefined") return url;
  try {
    const parsed = new URL(url);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
    const pageHost = window.location.hostname;
    if (
      local &&
      pageHost &&
      !["localhost", "127.0.0.1", "[::1]"].includes(pageHost)
    ) {
      parsed.hostname = pageHost;
      return parsed.toString().replace(/\/$/, "");
    }
  } catch {
    // Not a valid URL — fall through and let createClient report it.
  }
  return url;
}

export function getSupabase(): SupabaseClient {
  if (!client) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anonKey) {
      throw new Error(
        "Supabase is not configured. Copy .env.example to .env.local, fill in NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY, then restart the dev server."
      );
    }
    client = createClient(resolveUrl(url), anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        // PKCE is required for Google OAuth / recovery links exchanged by our
        // own /auth/callback and /auth/reset-password pages.
        flowType: "pkce",
      },
    });
  }
  return client;
}
