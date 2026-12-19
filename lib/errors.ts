/**
 * Turns PostgREST / RPC / auth errors into messages safe to show
 * to users. Database functions raise friendly text already; this
 * keeps network-level failures from leaking raw JSON.
 */
export function friendlyError(error: unknown, fallback = "Something went wrong. Please try."): string {
  if (!error) return fallback;
  if (typeof error === "string") return error;
  const message =
    typeof error === "object" && error !== null && "message" in error
      ? String((error as { message: unknown }).message)
      : fallback;
  const name =
    typeof error === "object" && error !== null && "name" in error
      ? String((error as { name: unknown }).name)
      : "";

  if (
    /Failed to fetch|NetworkError|fetch failed|AuthRetryableFetchError|Load failed|network request failed/i.test(
      `${name} ${message}`
    )
  ) {
    return "Connection lost. Check your network and try again.";
  }
  if (/Session expired/i.test(message)) {
    return "Your session expired. Reload the page to continue.";
  }
  if (/Not authenticated/i.test(message)) {
    return "You are not signed in anymore. Reload the page.";
  }
  if (/invalid login credentials/i.test(message)) {
    return "Incorrect email or password.";
  }
  if (/email not confirmed/i.test(message)) {
    return "Please confirm your email first — check your inbox for the link.";
  }
  if (/already registered|already exists/i.test(message)) {
    return "An account with this email already exists. Try signing in instead.";
  }
  if (/password should be at least|password.*(short|weak)/i.test(message)) {
    return "Password is too short. Use at least 6 characters.";
  }
  if (/unable to validate email|invalid email/i.test(message)) {
    return "Enter a valid email address.";
  }
  if (/unsupported provider|provider is not enabled/i.test(message)) {
    return "Google sign-in isn't enabled on this Supabase project yet.";
  }
  if (/manual linking/i.test(message)) {
    return "Linking a Google account to this session isn't enabled. Try Sign in instead, or enable manual linking in Supabase.";
  }
  if (/signups? not allowed/i.test(message)) {
    return "New account sign-ups are disabled on this Supabase project.";
  }
  if (/rate|too quickly|too many/i.test(message)) {
    return message;
  }
  return message || fallback;
}

export function isSessionExpired(error: unknown): boolean {
  const message =
    typeof error === "object" && error !== null && "message" in error
      ? String((error as { message: unknown }).message)
      : String(error);
  return /Session expired|Not authenticated/i.test(message);
}
