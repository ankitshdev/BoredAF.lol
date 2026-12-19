"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, LogOut } from "lucide-react";
import { useAppState } from "@/components/providers";
import { PassPanel } from "@/components/pass-panel";
import { getSupabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";
import { Button, Modal } from "@/components/ui";
import { minilytics, SIGNUP_PENDING_KEY } from "@/lib/analytics";

/** Sign-ups that finish after a redirect: providers fires signup_completed. */
function rememberSignupPending() {
  try {
    localStorage.setItem(SIGNUP_PENDING_KEY, "1");
  } catch {
    // Private mode without storage: the goal is just not recorded.
  }
}

type Mode = "signup" | "signin" | "forgot";
type Busy = "email" | "google" | "signout" | null;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function GoogleLogo() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.71v2.26h2.91c1.7-1.57 2.69-3.88 2.69-6.61Z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.47-.81 5.96-2.18l-2.91-2.26c-.81.54-1.84.86-3.05.86-2.34 0-4.33-1.58-5.04-3.71H.96v2.33A9 9 0 0 0 9 18Z"
      />
      <path
        fill="#FBBC05"
        d="M3.96 10.71A5.41 5.41 0 0 1 3.68 9c0-.59.1-1.17.28-1.71V4.96H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.04l3-2.33Z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.96l3 2.33C4.67 5.16 6.66 3.58 9 3.58Z"
      />
    </svg>
  );
}

const inputClass =
  "h-12 w-full rounded-xl border-2 border-ink bg-white px-3.5 text-sm font-medium outline-none transition-shadow focus:shadow-[3px_3px_0_0_var(--color-coral)]";

export function AuthDialog({
  open,
  onClose,
  initialMode = "signup",
}: {
  open: boolean;
  onClose: () => void;
  initialMode?: "signup" | "signin";
}) {
  const {
    isAnonymous,
    accountEmail,
    accountEmailPending,
    signOut,
    refreshPass,
  } = useAppState();

  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Keep the pass status fresh whenever the account dialog opens.
  useEffect(() => {
    if (open) void refreshPass();
  }, [open, refreshPass]);

  const goHome = () => {
    onClose();
    window.location.replace("/home");
  };

  const switchMode = (next: Mode) => {
    if (busy) return;
    setMode(next);
    setError(null);
    setNotice(null);
    setPassword("");
    setShowPassword(false);
  };

  const validateEmail = (): string | null => {
    const clean = email.trim();
    if (!EMAIL_RE.test(clean)) {
      setError("Enter a valid email address.");
      return null;
    }
    return clean;
  };

  const submitEmail = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const cleanEmail = validateEmail();
    if (!cleanEmail) return;

    if (mode !== "forgot") {
      if (!password) {
        setError("Enter your password.");
        return;
      }
      if (mode === "signup" && password.length < 6) {
        setError("Password must be at least 6 characters.");
        return;
      }
    }

    setBusy("email");
    try {
      const supabase = getSupabase();

      if (mode === "forgot") {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(
          cleanEmail,
          {
            redirectTo: `${window.location.origin}/auth/reset-password`,
          }
        );
        if (resetError) throw resetError;
        setNotice(
          "If an account exists for that email, a password reset link is on its way. Check your inbox."
        );
        return;
      }

      if (mode === "signin") {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInError) throw signInError;
        goHome();
        return;
      }

      // Sign up: upgrade the current anonymous user in place so the same
      // auth.uid (session row, nickname, blocks, reports) is preserved.
      if (!isAnonymous) {
        goHome();
        return;
      }
      const { data, error: upgradeError } = await supabase.auth.updateUser({
        email: cleanEmail,
        password,
      });
      if (upgradeError) throw upgradeError;

      const pending =
        data.user?.email !== cleanEmail && Boolean(data.user?.new_email);
      if (pending) {
        // Finishes when the email link is opened; providers fires the goal.
        rememberSignupPending();
        setNotice(
          `We sent a confirmation link to ${cleanEmail}. Confirm it to finish creating your account — you can keep using BoredAF meanwhile.`
        );
        return;
      }
      minilytics("goal", "signup_completed");
      goHome();
    } catch (err) {
      setError(friendlyError(err, "Could not complete that request."));
    } finally {
      setBusy(null);
    }
  };

  const continueGoogle = async () => {
    setError(null);
    setNotice(null);
    setBusy("google");
    try {
      const supabase = getSupabase();
      const redirectTo = `${window.location.origin}/auth/callback`;
      if (mode === "signup" && isAnonymous) rememberSignupPending();

      // In sign-up mode, link Google to the current anonymous user (keeping
      // the same auth.uid). In sign-in mode, sign into the existing Google
      // account (or create a fresh permanent one).
      const { error: oauthError } =
        mode === "signup" && isAnonymous
          ? await supabase.auth.linkIdentity({
              provider: "google",
              options: { redirectTo },
            })
          : await supabase.auth.signInWithOAuth({
              provider: "google",
              options: { redirectTo },
            });
      if (oauthError) throw oauthError;
      // On success the browser is redirected to Google.
    } catch (err) {
      setError(friendlyError(err, "Could not start Google sign-in."));
      setBusy(null);
    }
  };

  const handleSignOut = async () => {
    setError(null);
    setBusy("signout");
    try {
      await signOut();
    } catch (err) {
      setError(friendlyError(err, "Could not sign out."));
      setBusy(null);
    }
  };

  const title = !isAnonymous
    ? "Your account"
    : mode === "forgot"
      ? "Reset password"
      : mode === "signin"
        ? "Welcome back"
        : "Create your account";

  const errorBox = error ? (
    <p
      role="alert"
      className="rounded-xl border-2 border-red-500 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-700"
    >
      {error}
    </p>
  ) : null;

  return (
    <Modal open={open} onClose={onClose} title={title}>
      {!isAnonymous ? (
        <div className="flex flex-col gap-4">
          <div className="rounded-2xl border-2 border-ink bg-cream/60 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">
              Signed in as
            </p>
            <p className="mt-1 break-all text-sm font-bold text-ink">
              {accountEmail ?? "Account"}
            </p>
            {accountEmailPending && (
              <p className="mt-2 text-xs leading-relaxed text-ink-soft">
                Check your inbox and confirm{" "}
                <span className="font-semibold text-ink">
                  {accountEmailPending}
                </span>{" "}
                to finish linking that email.
              </p>
            )}
          </div>
          <PassPanel />
          <p className="text-sm leading-relaxed text-ink-soft">
            Your account keeps your access across browsers and devices. You can
            sign out on this browser at any time.
          </p>
          {errorBox}
          <Button
            variant="secondary"
            className="w-full"
            loading={busy === "signout"}
            onClick={() => void handleSignOut()}
          >
            {busy !== "signout" && <LogOut size={16} />}
            Sign out
          </Button>
        </div>
      ) : notice ? (
        <div className="flex flex-col gap-4">
          <p className="rounded-2xl border-2 border-ink bg-[#c8f7dd] p-4 text-sm leading-relaxed text-ink">
            {notice}
          </p>
          <Button
            className="w-full"
            onClick={() => {
              if (mode === "forgot") {
                setNotice(null);
                switchMode("signin");
              } else {
                goHome();
              }
            }}
          >
            {mode === "forgot" ? "Back to sign in" : "Continue"}
          </Button>
        </div>
      ) : mode === "forgot" ? (
        <form className="flex flex-col gap-4" onSubmit={submitEmail}>
          <p className="text-sm leading-relaxed text-ink-soft">
            Enter your account email and we&apos;ll send you a link to choose a
            new password.
          </p>
          <div>
            <label
              htmlFor="auth-forgot-email"
              className="mb-1.5 block text-sm font-bold text-ink"
            >
              Email
            </label>
            <input
              id="auth-forgot-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              inputMode="email"
              placeholder="you@example.com"
              className={inputClass}
              required
            />
          </div>
          {errorBox}
          <Button
            type="submit"
            className="w-full"
            loading={busy === "email"}
            disabled={busy !== null}
          >
            Send reset link
          </Button>
          <button
            type="button"
            onClick={() => switchMode("signin")}
            disabled={busy !== null}
            className="self-center text-xs font-semibold text-ink-soft underline decoration-2 underline-offset-4 transition-colors hover:text-ink disabled:opacity-50"
          >
            Back to sign in
          </button>
        </form>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-1 rounded-xl border-2 border-ink/10 bg-cream p-1">
            {(
              [
                ["signup", "Create account"],
                ["signin", "Sign in"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                disabled={busy !== null}
                onClick={() => switchMode(value)}
                className={
                  "rounded-lg px-2 py-2 text-sm font-bold transition-colors disabled:opacity-60 " +
                  (mode === value
                    ? "border-2 border-ink bg-paper text-ink shadow-lift"
                    : "border-2 border-transparent text-ink-soft hover:bg-paper/60 hover:text-ink")
                }
              >
                {label}
              </button>
            ))}
          </div>

          <Button
            variant="secondary"
            className="w-full"
            loading={busy === "google"}
            disabled={busy !== null}
            onClick={() => void continueGoogle()}
            data-ml-goal={mode === "signup" ? "signup_click" : undefined}
            data-ml-goal-method="google"
          >
            {busy !== "google" && <GoogleLogo />}
            Continue with Google
          </Button>

          <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-wider text-ink-soft/70">
            <span aria-hidden="true" className="h-px flex-1 bg-ink/10" />
            or
            <span aria-hidden="true" className="h-px flex-1 bg-ink/10" />
          </div>

          <form className="flex flex-col gap-3" onSubmit={submitEmail}>
            <div>
              <label
                htmlFor="auth-email"
                className="mb-1.5 block text-sm font-bold text-ink"
              >
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                inputMode="email"
                placeholder="you@example.com"
                className={inputClass}
                required
              />
            </div>
            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-sm font-bold text-ink"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={
                    mode === "signup" ? "new-password" : "current-password"
                  }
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
              {mode === "signup" && (
                <p className="mt-1.5 text-xs text-ink-soft">
                  At least 6 characters.
                </p>
              )}
            </div>

            {errorBox}

            <Button
              type="submit"
              className="w-full"
              loading={busy === "email"}
              disabled={busy !== null}
              data-ml-goal={mode === "signup" ? "signup_click" : undefined}
            >
              {mode === "signup" ? "Create account" : "Sign in"}
            </Button>
          </form>

          {mode === "signin" && (
            <button
              type="button"
              onClick={() => switchMode("forgot")}
              disabled={busy !== null}
              className="self-center text-xs font-semibold text-ink-soft underline decoration-2 underline-offset-4 transition-colors hover:text-ink disabled:opacity-50"
            >
              Forgot password?
            </button>
          )}

          <p className="text-center text-xs leading-relaxed text-ink-soft">
            Free chat stays anonymous. An account lets you sign in on any
            browser or device and is required for a Weekly Pass.
          </p>
        </div>
      )}
    </Modal>
  );
}
