"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Shuffle } from "lucide-react";
import { useAppState } from "@/components/providers";
import { getSupabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";
import {
  RANDOM_NOBODY_TIMEOUT_MS,
  RANDOM_POLL_INTERVAL_MS,
} from "@/lib/constants";
import type { JoinQueueResult } from "@/lib/types";
import { InviteFriends } from "@/components/invite-friends";
import { Button, ErrorState, Spinner } from "@/components/ui";

type Phase = "joining" | "waiting" | "nobody" | "error";

/**
 * Module-level counter identifying the latest "join the queue" run.
 * Stale runs (superseded by a remount or a "try again") ignore their
 * results and never cancel a queue entry owned by a newer run.
 */
let joinGeneration = 0;

/**
 * Pending "leave the queue" timer. Leaving the page cancels the queue
 * entry, but the cancel is deferred briefly so React Strict Mode's
 * mount → cleanup → mount replay in development does not cancel the
 * entry we just joined.
 */
let cancelTimer: ReturnType<typeof setTimeout> | null = null;

function clearPendingCancel() {
  if (cancelTimer) {
    clearTimeout(cancelTimer);
    cancelTimer = null;
  }
}

export default function RandomPage() {
  const {
    status,
    errorMessage,
    retry,
    userId,
    activeMatch,
    refreshActiveMatch,
  } = useAppState();
  const router = useRouter();

  const [phase, setPhase] = useState<Phase>("joining");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [joinKey, setJoinKey] = useState(0);

  const matchedRef = useRef(false);
  const inflightRef = useRef(false);

  useEffect(() => {
    if (status === "needs-setup") router.replace("/setup");
  }, [status, router]);

  /**
   * Joins the server-side matchmaking queue. Pairing happens
   * atomically in the database — the client never manipulates the
   * queue directly. Re-runs when joinKey changes ("Try again").
   */
  useEffect(() => {
    // Guard against React Strict Mode's mount → cleanup → mount replay
    // (and overlapping retries) starting a second join while the first
    // one is still talking to the server. The first call can already
    // have matched, and a duplicate call would fail with "already in a
    // conversation" while discarding the match result.
    if (inflightRef.current) return;
    inflightRef.current = true;
    const gen = ++joinGeneration;

    const run = async () => {
      try {
        const { data, error } = await getSupabase().rpc("join_random_queue");
        if (gen !== joinGeneration) return;
        if (error) throw new Error(friendlyError(error));
        const result = data as JoinQueueResult;
        if (result.matched && result.match_id) {
          matchedRef.current = true;
          router.replace(`/chat/${result.match_id}`);
          return;
        }
        setPhase("waiting");
      } catch (error) {
        if (gen !== joinGeneration) return;
        const message = friendlyError(error);
        if (/already in a conversation/i.test(message)) {
          void refreshActiveMatch();
        }
        setErrorMsg(message);
        setPhase("error");
      } finally {
        inflightRef.current = false;
      }
    };

    void run();
  }, [joinKey, router, refreshActiveMatch]);

  // Leave the queue when the screen is actually closed/navigated away
  // from. Deferred so Strict Mode's immediate cleanup + remount keeps
  // the entry alive (the remount clears the pending timer).
  useEffect(() => {
    clearPendingCancel();
    return () => {
      clearPendingCancel();
      cancelTimer = setTimeout(() => {
        cancelTimer = null;
        if (matchedRef.current) return;
        // Best effort; stale queue entries expire server-side anyway.
        void getSupabase()
          .rpc("cancel_random_queue")
          .then(() => undefined, () => undefined);
      }, 250);
    };
  }, []);

  /**
   * Fallback matchmaking poll while waiting. Realtime INSERT on
   * `matches` is the fast path, but it can miss events (dropped
   * socket, Strict Mode, timing); re-calling join_random_queue is
   * idempotent and both retries matchmaking and refreshes our queue
   * entry. If we were matched by the other side's join, the RPC
   * reports "already in a conversation" — route to that match.
   */
  useEffect(() => {
    if (phase !== "waiting" || !userId) return;
    let stopped = false;

    const poll = async () => {
      if (stopped || matchedRef.current) return;
      const supabase = getSupabase();
      const { data, error } = await supabase.rpc("join_random_queue");
      if (stopped || matchedRef.current) return;
      if (!error) {
        const result = data as JoinQueueResult;
        if (result.matched && result.match_id) {
          matchedRef.current = true;
          router.replace(`/chat/${result.match_id}`);
        }
        return;
      }
      if (!/already in a conversation/i.test(friendlyError(error))) return;
      // We have an active match created by the other participant.
      const { data: active } = await supabase
        .from("matches")
        .select("id")
        .eq("status", "active")
        .or(`user_one.eq.${userId},user_two.eq.${userId}`)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (stopped || matchedRef.current) return;
      const activeId = (active as { id?: string } | null)?.id;
      if (activeId) {
        matchedRef.current = true;
        router.replace(`/chat/${activeId}`);
      } else {
        void refreshActiveMatch();
      }
    };

    void poll();
    const interval = setInterval(() => void poll(), RANDOM_POLL_INTERVAL_MS);
    return () => {
      stopped = true;
      clearInterval(interval);
    };
  }, [phase, userId, router, refreshActiveMatch]);

  // Elapsed timer + "nobody is available" transition.
  useEffect(() => {
    if (phase !== "waiting") return;
    const started = Date.now();
    const interval = setInterval(() => {
      const secs = Math.floor((Date.now() - started) / 1000);
      setElapsed(secs);
      if (secs * 1000 >= RANDOM_NOBODY_TIMEOUT_MS) setPhase("nobody");
    }, 1000);
    return () => clearInterval(interval);
  }, [phase]);

  const cancel = async () => {
    try {
      await getSupabase().rpc("cancel_random_queue");
    } catch {
      // best effort; the queue entries expire server-side anyway
    }
    router.replace("/home");
  };

  if (status === "loading") {
    return (
      <main className="flex flex-1 items-center justify-center">
        <Spinner label="Loading…" />
      </main>
    );
  }

  if (status === "error") {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6">
        <ErrorState
          title="Can't start Random Chat"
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

  const mm = String(Math.floor(elapsed / 60)).padStart(1, "0");
  const ss = String(elapsed % 60).padStart(2, "0");
  const searching = phase === "waiting" || phase === "joining";

  return (
    <main className="relative mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center overflow-hidden px-6 py-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 top-8 h-52 w-52 rounded-full bg-butter/50 blur-2xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-20 bottom-8 h-56 w-56 rounded-full bg-lilac/45 blur-2xl"
      />

      {phase === "error" ? (
        <div className="relative w-full max-w-sm">
          <ErrorState
            title={
              /already in a conversation/i.test(errorMsg ?? "")
                ? "You're already in a conversation"
                : "Can't join the queue"
            }
            message={errorMsg ?? "Unknown error."}
            action={
              <div className="flex w-full flex-col gap-2">
                {activeMatch && (
                  <Button onClick={() => router.push(`/chat/${activeMatch.id}`)}>
                    Go to your active chat
                  </Button>
                )}
                <Button
                  variant={activeMatch ? "secondary" : "primary"}
                  onClick={() => {
                    setPhase("joining");
                    setJoinKey((k) => k + 1);
                  }}
                >
                  Try again
                </Button>
                <Button variant="ghost" onClick={() => router.push("/home")}>
                  Back to home
                </Button>
              </div>
            }
          />
        </div>
      ) : (
        <div className="relative flex w-full flex-col items-center text-center">
          {/* Radar illustration */}
          <div className="relative flex h-44 w-44 items-center justify-center">
            <div className="absolute inset-0 rounded-full border-2 border-dashed border-ink/20" />
            <div className="absolute inset-6 rounded-full border-2 border-dashed border-ink/20" />
            <div className="absolute inset-12 rounded-full border-2 border-dashed border-ink/20" />
            {searching && (
              <div
                aria-hidden="true"
                className="animate-radar-sweep absolute inset-0 rounded-full"
                style={{
                  background:
                    "conic-gradient(from 0deg, rgba(255,106,61,0.4), rgba(255,106,61,0) 32%)",
                }}
              />
            )}
            <div
              className={
                "relative flex h-20 w-20 items-center justify-center rounded-full border-2 border-ink text-ink shadow-pop " +
                (phase === "nobody" ? "bg-lilac" : "bg-butter") +
                (searching ? " animate-soft-pulse" : "")
              }
            >
              <Shuffle size={28} />
            </div>
          </div>

          <h1 className="mt-7 font-display text-2xl font-extrabold tracking-tight text-ink">
            {phase === "nobody"
              ? "Nobody is available right now"
              : "Finding someone…"}
          </h1>
          <p className="mt-2 max-w-xs text-sm leading-relaxed text-ink-soft">
            {phase === "nobody"
              ? "Keep waiting or try again later. We pair you with any available stranger — no location needed."
              : "You are in the matchmaking queue. We'll connect you with an available stranger."}
          </p>

          {searching && (
            <p className="mt-4 rounded-xl border-2 border-ink bg-paper px-3.5 py-1.5 font-mono text-sm font-medium text-ink shadow-lift">
              {mm}:{ss}
            </p>
          )}

          <div className="mt-8 flex w-full max-w-xs flex-col gap-2.5">
            {phase === "nobody" && (
              <>
                <Button onClick={() => setPhase("waiting")}>Keep waiting</Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setElapsed(0);
                    setPhase("joining");
                    setJoinKey((k) => k + 1);
                  }}
                >
                  Try again
                </Button>
              </>
            )}
            <Button variant="ghost" onClick={() => void cancel()}>
              Cancel
            </Button>
          </div>
          {phase === "nobody" && <InviteFriends className="mt-6" />}
        </div>
      )}
    </main>
  );
}
