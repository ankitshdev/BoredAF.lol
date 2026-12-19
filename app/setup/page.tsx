"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Shuffle, Sparkles } from "lucide-react";
import { useAppState } from "@/components/providers";
import { AuthDialog } from "@/components/auth-dialog";
import { randomNickname } from "@/lib/nickname";
import { friendlyError } from "@/lib/errors";
import { Button, ErrorState, Spinner, Wordmark } from "@/components/ui";

export default function SetupPage() {
  const {
    status,
    errorMessage,
    retry,
    completeSetup,
    isAnonymous,
    accountEmail,
    pass,
  } = useAppState();
  const canPickName = pass?.active === true;
  const router = useRouter();

  const [authOpen, setAuthOpen] = useState(false);

  // Start empty so the server and client render identical HTML, then
  // suggest a random nickname on the client (Math.random must not run
  // during prerender with Cache Components).
  const [nickname, setNickname] = useState("");
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      setNickname((current) => current || randomNickname());
    }, 0);
    return () => window.clearTimeout(handle);
  }, []);

  // Already set up? Go home.
  useEffect(() => {
    if (status === "ready") router.replace("/home");
  }, [status, router]);

  const submit = async () => {
    setFormError(null);
    const trimmed = nickname.trim();
    if (!/^[A-Za-z0-9 ._\-]{2,24}$/.test(trimmed)) {
      setFormError(
        "Nickname must be 2-24 characters using letters, numbers, spaces, dots, dashes or underscores."
      );
      return;
    }
    if (!ageConfirmed) {
      setFormError("Please confirm you are 18 or older and accept the policy.");
      return;
    }
    setSaving(true);
    try {
      await completeSetup(trimmed);
      router.replace("/home");
    } catch (error) {
      setFormError(friendlyError(error));
    } finally {
      setSaving(false);
    }
  };

  if (status === "loading") {
    return (
      <main className="flex flex-1 items-center justify-center">
        <Spinner label="Getting you ready…" />
      </main>
    );
  }

  if (status === "error") {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6">
        <ErrorState
          title="Can't start right now"
          message={errorMessage ?? "Unknown error."}
          action={
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          }
        />
      </main>
    );
  }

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

        <h1 className="mt-6 font-display text-3xl font-extrabold leading-tight tracking-tight text-ink">
          You&apos;re in.
          <br />
          <span className="marker-highlight">Almost set.</span>
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-soft">
          Free chat needs no signup. Pick a nickname and you&apos;re ready to
          talk to people nearby.
        </p>

        <div className="mt-7 flex flex-col gap-5 rounded-3xl border-2 border-ink bg-paper p-5 shadow-pop">
          <div>
            <label
              htmlFor="nickname"
              className="mb-1.5 block text-sm font-bold text-ink"
            >
              Your nickname
            </label>
            <div className="flex gap-2.5">
              <input
                id="nickname"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                readOnly={!canPickName}
                maxLength={24}
                autoComplete="off"
                spellCheck={false}
                className="h-12 w-full rounded-xl border-2 border-ink bg-white px-3.5 text-base font-semibold outline-none transition-shadow focus:shadow-[3px_3px_0_0_var(--color-coral)] read-only:bg-paper"
              />
              <button
                type="button"
                onClick={() => setNickname(randomNickname())}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-ink bg-butter text-ink shadow-lift transition-all hover:-translate-y-0.5 active:translate-x-[3px] active:translate-y-[3px] active:shadow-none"
                aria-label="Shuffle nickname"
                title="Shuffle nickname"
              >
                <Shuffle size={17} />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-ink-soft">
              {canPickName
                ? "This is the only name others will see. Your Weekly Pass lets you pick any name."
                : "This is the only name others will see. Shuffle for another random name; picking your own is a Weekly Pass perk."}
            </p>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-2xl border-2 border-ink bg-cream/60 p-4 transition-colors has-checked:bg-[#c8f7dd]">
            <input
              type="checkbox"
              checked={ageConfirmed}
              onChange={(e) => setAgeConfirmed(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-coral"
            />
            <span className="text-sm leading-snug text-ink">
              I am <span className="font-bold">18 or older</span> to use this
              app and I accept the{" "}
              <Link
                href="/safety"
                className="font-bold underline decoration-2 underline-offset-2 hover:text-coral"
              >
                privacy policy
              </Link>
              .
            </span>
          </label>

          {formError && (
            <p
              role="alert"
              className="rounded-xl border-2 border-red-500 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-700"
            >
              {formError}
            </p>
          )}

          <Button
            className="h-13 w-full text-base shadow-sticker"
            loading={saving}
            onClick={() => void submit()}
          >
            {!saving && <Sparkles size={17} />}
            Start meeting people
          </Button>
        </div>

        <div className="mt-5 flex flex-col items-center gap-2 text-center">
          {isAnonymous ? (
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="text-sm font-semibold text-ink-soft underline decoration-2 underline-offset-4 transition-colors hover:text-ink"
            >
              Already have an account? Sign in
            </button>
          ) : (
            <p className="text-xs font-medium text-ink-soft">
              Signed in as{" "}
              <span className="font-bold text-ink">
                {accountEmail ?? "your account"}
              </span>
            </p>
          )}
        </div>
      </div>

      {authOpen && (
        <AuthDialog
          open
          initialMode="signin"
          onClose={() => setAuthOpen(false)}
        />
      )}
    </main>
  );
}
