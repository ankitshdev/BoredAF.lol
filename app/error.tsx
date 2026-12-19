"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button, ErrorState } from "@/components/ui";

/**
 * Route-level error boundary. Catches render/runtime errors in pages so
 * a single broken screen never white-screens the whole app.
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-10">
      <ErrorState
        title="Something went wrong"
        message="An unexpected error interrupted this screen. Try again, or head back to the start."
        action={
          <div className="flex w-full flex-col gap-2">
            <Button className="w-full" onClick={reset}>
              Try again
            </Button>
            <Link
              href="/"
              className="inline-flex h-11 w-full items-center justify-center rounded-xl border-2 border-ink bg-paper px-4 text-sm font-semibold text-ink shadow-sticker transition-all hover:-translate-y-0.5 hover:bg-butter/60"
            >
              Back to start
            </Link>
          </div>
        }
      />
    </main>
  );
}
