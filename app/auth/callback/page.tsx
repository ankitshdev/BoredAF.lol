"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";
import { SIGNUP_PENDING_KEY } from "@/lib/analytics";
import { Button, ErrorState, Spinner, Wordmark } from "@/components/ui";

/**
 * OAuth / identity-linking callback. Supabase redirects here with a PKCE
 * `code` (or an OAuth error) after Google sign-in. Providers don't bootstrap
 * an anonymous session on /auth/* pages, so this page can exchange the code
 * without racing an anonymous sign-in.
 */
export default function AuthCallbackPage() {
  const startedRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const run = async () => {
      if (!isSupabaseConfigured()) {
        setError("Supabase is not configured for this deployment.");
        return;
      }

      const url = new URL(window.location.href);
      const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
      const errorDescription =
        url.searchParams.get("error_description") ??
        hash.get("error_description") ??
        url.searchParams.get("error") ??
        hash.get("error");
      // Sign-up tried to link a Google account that already has a BoredAF
      // account: sign into that account instead of failing.
      const errorCode =
        url.searchParams.get("error_code") ?? hash.get("error_code");
      if (
        errorCode === "identity_already_exists" ||
        errorDescription?.includes("already linked")
      ) {
        try {
          localStorage.removeItem(SIGNUP_PENDING_KEY);
        } catch {
          // No storage: nothing to clear.
        }
        const { error: oauthError } = await getSupabase().auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: `${window.location.origin}/auth/callback` },
        });
        if (oauthError) setError(friendlyError(oauthError, "Could not sign you in."));
        return;
      }
      if (errorDescription) {
        setError(errorDescription);
        return;
      }

      const code = url.searchParams.get("code");
      if (!code) {
        setError("That sign-in link is missing its verification code. Try again.");
        return;
      }

      try {
        const supabase = getSupabase();
        const { error: exchangeError } =
          await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) throw exchangeError;
        window.location.replace("/home");
      } catch (err) {
        setError(friendlyError(err, "Could not finish signing you in."));
      }
    };

    void run();
  }, []);

  return (
    <main className="relative mx-auto flex w-full max-w-md flex-1 flex-col justify-center overflow-hidden px-6 py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full bg-butter/60 blur-2xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-20 bottom-10 h-52 w-52 rounded-full bg-lilac/50 blur-2xl"
      />
      <div className="relative">
        <Wordmark />
        {error ? (
          <div className="mt-6 flex flex-col gap-4">
            <ErrorState title="Sign-in didn't finish" message={error} />
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => window.location.replace("/")}
            >
              Back to BoredAF
            </Button>
          </div>
        ) : (
          <Spinner label="Signing you in…" />
        )}
      </div>
    </main>
  );
}
