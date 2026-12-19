/**
 * Minilytics: self-hosted analytics loaded in app/layout.tsx.
 * Every call is a no-op if the script is blocked.
 */
declare global {
  interface Window {
    minilytics?: ((cmd: "goal" | "identify" | "pageview", a?: unknown, b?: unknown) => void) & {
      attribution?: () => { ml_visitor_id?: string; ml_session_id?: string };
    };
  }
}

/** Set before a sign-up that finishes after a redirect (Google, email link). */
export const SIGNUP_PENDING_KEY = "ml_signup_pending";

/**
 * Calls Minilytics, retrying for ~5 s because the script loads after
 * hydration and early calls (e.g. on app load) would otherwise be lost.
 */
export function minilytics(
  cmd: "goal" | "identify",
  a?: unknown,
  b?: unknown,
  tries = 20
): void {
  if (typeof window === "undefined") return;
  if (window.minilytics) window.minilytics(cmd, a, b);
  else if (tries > 0) {
    window.setTimeout(() => minilytics(cmd, a, b, tries - 1), 250);
  }
}
