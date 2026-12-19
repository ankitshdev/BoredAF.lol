"use client";

import "./globals.css";

/**
 * Last-resort error boundary: catches errors thrown in the root layout
 * (including the Providers tree). It replaces the root layout, so it
 * renders its own <html>/<body> and imports the styles directly.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-cream px-6 font-sans text-ink">
        <div className="w-full max-w-md rounded-2xl border-2 border-ink bg-paper px-6 py-8 text-center shadow-sticker">
          <span
            aria-hidden="true"
            className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border-2 border-ink bg-butter text-lg shadow-lift"
          >
            !
          </span>
          <p className="mt-3 font-display text-lg font-bold text-ink">
            Something went wrong
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
            The app hit an unexpected error. Try again to reload this screen.
          </p>
          {error.digest && (
            <p className="mt-2 font-mono text-[11px] text-ink-soft/70">
              ref: {error.digest}
            </p>
          )}
          <button
            type="button"
            onClick={reset}
            className="mt-5 inline-flex h-11 items-center justify-center rounded-xl border-2 border-ink bg-coral px-4 text-sm font-semibold text-ink shadow-sticker transition-all hover:-translate-y-0.5 hover:bg-coral-dark hover:text-cream"
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
