"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";
import { Button, ErrorState, Spinner, Wordmark } from "@/components/ui";

const inputClass =
  "h-12 w-full rounded-xl border-2 border-ink bg-white px-3.5 text-sm font-medium outline-none transition-shadow focus:shadow-[3px_3px_0_0_var(--color-coral)]";

/**
 * Password-recovery destination. Supabase redirects here with a PKCE code
 * (from the reset email) which we exchange for a recovery session, then let
 * the user set a new password.
 */
export default function ResetPasswordPage() {
  const startedRef = useRef(false);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const run = async () => {
      if (!isSupabaseConfigured()) {
        setError("Supabase is not configured for this deployment.");
        setChecking(false);
        return;
      }

      const url = new URL(window.location.href);
      const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
      const errorDescription =
        url.searchParams.get("error_description") ??
        hash.get("error_description") ??
        url.searchParams.get("error") ??
        hash.get("error");
      if (errorDescription) {
        setError(errorDescription);
        setChecking(false);
        return;
      }

      try {
        const supabase = getSupabase();
        const code = url.searchParams.get("code");
        if (code) {
          const { error: exchangeError } =
            await supabase.auth.exchangeCodeForSession(code);
          if (exchangeError) throw exchangeError;
        }
        const { data, error: userError } = await supabase.auth.getUser();
        if (userError || !data.user || data.user.is_anonymous) {
          setError(
            "This password reset link is invalid or has expired. Request a new one from the sign-in dialog."
          );
          setChecking(false);
          return;
        }
        setEmail(data.user.email ?? null);
        setChecking(false);
      } catch (err) {
        setError(
          friendlyError(err, "This password reset link is invalid or expired.")
        );
        setChecking(false);
      }
    };

    void run();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setSaving(true);
    try {
      const supabase = getSupabase();
      const { error: updateError } = await supabase.auth.updateUser({
        password,
      });
      if (updateError) throw updateError;
      window.location.replace("/home");
    } catch (err) {
      setError(friendlyError(err, "Could not update your password."));
      setSaving(false);
    }
  };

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
        {checking ? (
          <Spinner label="Checking your reset link…" />
        ) : error && !email ? (
          <div className="mt-6 flex flex-col gap-4">
            <ErrorState title="Couldn't reset password" message={error} />
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => window.location.replace("/")}
            >
              Back to BoredAF
            </Button>
          </div>
        ) : (
          <>
            <h1 className="mt-6 font-display text-3xl font-extrabold leading-tight tracking-tight text-ink">
              Choose a <span className="marker-highlight">new password</span>
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-ink-soft">
              {email ? (
                <>
                  For <span className="font-bold text-ink">{email}</span>. You
                  can use it to sign in on any browser or device.
                </>
              ) : (
                "You can use it to sign in on any browser or device."
              )}
            </p>

            <form
              className="mt-7 flex flex-col gap-4 rounded-3xl border-2 border-ink bg-paper p-5 shadow-pop"
              onSubmit={submit}
            >
              <div>
                <label
                  htmlFor="new-password"
                  className="mb-1.5 block text-sm font-bold text-ink"
                >
                  New password
                </label>
                <div className="relative">
                  <input
                    id="new-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    className={inputClass + " pr-11"}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-ink-soft transition-colors hover:text-ink"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    title={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-ink-soft">
                  At least 6 characters.
                </p>
              </div>
              <div>
                <label
                  htmlFor="confirm-password"
                  className="mb-1.5 block text-sm font-bold text-ink"
                >
                  Confirm password
                </label>
                <input
                  id="confirm-password"
                  type={showPassword ? "text" : "password"}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                  className={inputClass}
                  required
                />
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-xl border-2 border-red-500 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-700"
                >
                  {error}
                </p>
              )}

              <Button
                type="submit"
                className="h-13 w-full text-base shadow-sticker"
                loading={saving}
              >
                {!saving && <KeyRound size={17} />}
                Save new password
              </Button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
