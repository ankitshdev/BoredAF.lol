"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Crown,
  MapPin,
  MessageCircle,
  Pencil,
  Shuffle,
  UserRound,
} from "lucide-react";
import { useAppState } from "@/components/providers";
import { AuthDialog } from "@/components/auth-dialog";
import { Avatar } from "@/components/avatar";
import { PassBadge } from "@/components/pass-badge";
import { LegalLinks } from "@/components/legal-links";
import { InviteFriends } from "@/components/invite-friends";
import { LEGAL } from "@/lib/legal";
import { getSupabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";
import { randomNickname } from "@/lib/nickname";
import { IDLE_TIMEOUT_MS, ROSTER_POLL_INTERVAL_MS } from "@/lib/constants";
import {
  Button,
  ErrorState,
  Modal,
  Spinner,
  Wordmark,
} from "@/components/ui";

export default function HomePage() {
  const {
    status,
    errorMessage,
    retry,
    userId,
    nickname,
    isAnonymous,
    accountEmail,
    updateNickname,
    activeMatch,
    refreshActiveMatch,
    pass,
  } = useAppState();
  const router = useRouter();

  const [accountOpen, setAccountOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [onlineTotal, setOnlineTotal] = useState(0);
  // Below this many real people online, show a small changing placeholder
  // count instead of the real one.
  const LIVE_THRESHOLD = 10;
  const [fakeOnline, setFakeOnline] = useState(0);

  // Live 60s idle countdown for the active-conversation shortcut.
  // Starts at 0 so the prerender never evaluates Date.now(); the effect
  // fills the real clock as soon as the match is known.
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!activeMatch) return;
    const first = window.setTimeout(() => setNow(Date.now()), 0);
    const handle = window.setInterval(() => setNow(Date.now()), 500);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(handle);
    };
  }, [activeMatch]);
  const idleTimeoutMs =
    activeMatch && activeMatch.idleTimeoutSeconds > 0
      ? activeMatch.idleTimeoutSeconds * 1000
      : IDLE_TIMEOUT_MS;
  const idleDeadlineMs = activeMatch
    ? new Date(activeMatch.lastActivityAt).getTime() + idleTimeoutMs
    : 0;
  const idleRemainingMs =
    activeMatch && now > 0 ? Math.max(0, idleDeadlineMs - now) : idleTimeoutMs;
  const idleSecondsLeft = Math.ceil(idleRemainingMs / 1000);
  const idlePctLeft = Math.min(100, (idleRemainingMs / idleTimeoutMs) * 100);

  // When the countdown reaches zero, ask the server to sweep the idle
  // conversation so the shortcut disappears once it has really ended.
  useEffect(() => {
    if (!activeMatch || idleRemainingMs > 0) return;
    const handle = window.setTimeout(
      () => void refreshActiveMatch(),
      2500
    );
    return () => window.clearTimeout(handle);
  }, [activeMatch, idleRemainingMs, refreshActiveMatch]);

  useEffect(() => {
    if (status === "needs-setup") router.replace("/");
  }, [status, router]);

  // Live count of how many people are online right now.
  useEffect(() => {
    if (status !== "ready" || !userId) return;
    let cancelled = false;
    const load = async () => {
      const supabase = getSupabase();
      const { data, error } = await supabase.rpc("online_users");
      if (!error && data && !cancelled) {
        const roster = data as { total?: number };
        setOnlineTotal(roster.total ?? 0);
      }
    };
    void load();
    const interval = window.setInterval(
      () => void load(),
      ROSTER_POLL_INTERVAL_MS
    );
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [status, userId]);

  // Placeholder live count for when real traffic is under the threshold:
  // pick a random number under 10 and change it every few random seconds.
  const showFakeOnline = onlineTotal < LIVE_THRESHOLD;
  useEffect(() => {
    if (status !== "ready" || !userId || !showFakeOnline) return;
    let timer: number | undefined;
    const pick = (prev: number) => {
      let next = prev;
      while (next === prev) next = 1 + Math.floor(Math.random() * (LIVE_THRESHOLD - 1));
      return next;
    };
    const tick = () => {
      setFakeOnline((prev) => pick(prev));
      const delayMs = 3000 + Math.floor(Math.random() * 6000); // 3–9s
      timer = window.setTimeout(tick, delayMs);
    };
    tick();
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [status, userId, showFakeOnline]);

  const liveCount = onlineTotal >= LIVE_THRESHOLD ? onlineTotal : fakeOnline;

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
          title="Can't load your session"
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

  const saveNickname = async (next = draft.trim()) => {
    setSavingName(true);
    try {
      await updateNickname(next);
      setEditing(false);
    } catch (error) {
      window.alert(friendlyError(error));
    } finally {
      setSavingName(false);
    }
  };

  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col px-5 py-6">
      <header className="flex items-center justify-between gap-2">
        <Wordmark />
        <div className="flex items-center gap-2">
          {liveCount > 0 && (
            <span
              className="flex items-center gap-1.5 whitespace-nowrap rounded-xl border-2 border-ink bg-paper px-2.5 py-1.5 text-xs font-bold text-ink shadow-lift"
              title="People online right now"
            >
              <span aria-hidden="true" className="live-dot" />
              {liveCount}
              <span className="hidden min-[340px]:inline">online</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => setAccountOpen(true)}
            aria-label={
              isAnonymous
                ? "Sign in or create an account"
                : `Account${accountEmail ? ` (${accountEmail})` : ""}`
            }
            title={
              isAnonymous
                ? "Sign in or create an account"
                : accountEmail ?? "Account"
            }
            className="relative flex h-8 w-8 items-center justify-center rounded-xl border-2 border-ink bg-paper text-ink shadow-lift transition-all hover:-translate-y-0.5 hover:bg-butter/60 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
          >
            <UserRound size={15} />
            {!isAnonymous && (
              <span
                aria-hidden="true"
                className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border border-ink bg-mint"
              />
            )}
          </button>
        </div>
      </header>

      {/* Spacers centre the content vertically on larger screens. */}
      <div aria-hidden="true" className="hidden sm:block sm:flex-1" />

      <section className="mt-7 flex items-center gap-3.5">
        <Avatar
          nickname={nickname ?? "You"}
          seed={userId ?? undefined}
          size="lg"
          frame={pass?.active ? pass.cosmetics.avatar_frame : "none"}
        />
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">
            You are
          </p>
          <div className="flex min-w-0 items-center gap-1.5">
            <h1 className="truncate font-display text-[clamp(1.4rem,7vw,1.875rem)] font-extrabold tracking-tight text-ink">
              {nickname ?? "…"}
            </h1>
            {pass?.active && <PassBadge />}
            <button
              onClick={() => {
                setDraft(nickname ?? "");
                setEditing(true);
              }}
              className="shrink-0 rounded-lg p-1.5 text-ink-soft transition-colors hover:bg-ink/5 hover:text-ink"
              aria-label="Change nickname"
            >
              <Pencil size={15} />
            </button>
          </div>
        </div>
      </section>

      {activeMatch && (
        <button
          onClick={() => router.push(`/chat/${activeMatch.id}`)}
          className="relative mt-6 flex w-full items-center gap-3 overflow-hidden rounded-3xl border-2 border-ink bg-[#ffd9c9] p-3.5 pb-5 text-left shadow-pop transition-all duration-150 hover:-translate-y-0.5 active:translate-x-[3px] active:translate-y-[3px] active:shadow-none"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-paper text-ink shadow-lift">
            <MessageCircle size={18} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-ink/60">
              Conversation in progress
              <span className="normal-case tracking-normal">
                · closes in {idleSecondsLeft}s
              </span>
            </span>
            <span className="block truncate text-sm font-extrabold text-ink">
              Return to chat with {activeMatch.partnerNickname}
            </span>
          </span>
          <ArrowRight size={18} className="shrink-0 text-ink" />
          <span
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-2 border-t-2 border-ink/10 bg-paper/70"
          >
            <span
              className="block h-full bg-coral transition-[width] duration-500 ease-linear"
              style={{ width: `${idlePctLeft}%` }}
            />
          </span>
        </button>
      )}

      <section className="mt-7 flex flex-col gap-4">
        <button
          onClick={() => router.push("/nearby")}
          className="group relative overflow-hidden rounded-3xl border-2 border-ink bg-[#bff3d4] p-5 text-left shadow-pop transition-all duration-150 hover:-translate-y-0.5 active:translate-x-[3px] active:translate-y-[3px] active:shadow-none"
        >
          <span
            aria-hidden="true"
            className="absolute -right-8 -top-10 h-32 w-32 rounded-full bg-mint/30"
          />
          <span
            aria-hidden="true"
            className="absolute -bottom-12 right-16 h-20 w-20 rounded-full bg-paper/50"
          />
          <span className="relative flex items-center gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border-2 border-ink bg-paper text-ink shadow-lift">
              <MapPin size={21} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-display text-xl font-extrabold tracking-tight text-ink">
                People Nearby
              </span>
              <span className="mt-0.5 block text-pretty text-sm leading-snug text-ink/70">
                Find available strangers around your current location.
              </span>
            </span>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-paper text-ink shadow-lift transition-transform group-hover:translate-x-1">
              <ArrowRight size={18} />
            </span>
          </span>
        </button>

        <button
          onClick={() => router.push("/random")}
          className="group relative overflow-hidden rounded-3xl border-2 border-ink bg-butter p-5 text-left shadow-pop transition-all duration-150 hover:-translate-y-0.5 active:translate-x-[3px] active:translate-y-[3px] active:shadow-none"
        >
          <span
            aria-hidden="true"
            className="absolute -left-8 -top-10 h-28 w-28 rounded-full bg-paper/50"
          />
          <span
            aria-hidden="true"
            className="absolute -bottom-12 right-12 h-24 w-24 rounded-full bg-coral/25"
          />
          <span className="relative flex items-center gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border-2 border-ink bg-lilac text-ink shadow-lift">
              <Shuffle size={21} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-display text-xl font-extrabold tracking-tight text-ink">
                Random Chat
              </span>
              <span className="mt-0.5 block text-pretty text-sm leading-snug text-ink/70">
                Get connected with an available stranger instantly.
              </span>
            </span>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-paper text-ink shadow-lift transition-transform group-hover:translate-x-1">
              <ArrowRight size={18} />
            </span>
          </span>
        </button>

        {pass && !pass.active && pass.checkout_available && (
          <button
            onClick={() => setAccountOpen(true)}
            data-ml-goal="pricing_cta"
            className="group flex items-center gap-3 rounded-2xl border-2 border-ink bg-paper px-4 py-3 text-left shadow-lift transition-all duration-150 hover:-translate-y-0.5 hover:bg-butter/40 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-ink bg-butter text-ink">
              <Crown size={17} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-extrabold text-ink">
                Weekly Pass{" "}
                <span className="ml-1 rounded-md bg-butter px-1.5 py-0.5 text-xs">
                  {LEGAL.passPrice}
                </span>
              </span>
              <span className="block text-pretty text-xs leading-snug text-ink-soft">
                7 days of 100 km reach, 2× Say Hi and longer chats. One-time, no auto-renewal.
              </span>
            </span>
            <ArrowRight
              size={16}
              className="shrink-0 text-ink transition-transform group-hover:translate-x-1"
            />
          </button>
        )}

        <InviteFriends variant="card" />
      </section>

      <p className="mt-6 text-center text-xs font-medium text-ink-soft/80">
        {pass?.active
          ? "Weekly Pass active · Adults 18+ only"
          : isAnonymous
            ? "Free anonymous session · Adults 18+ only"
            : "Account signed in · Adults 18+ only"}
      </p>

      <div aria-hidden="true" className="hidden sm:block sm:flex-1" />

      <footer className="mt-auto flex flex-col items-center gap-4 pt-8">
        <section
          aria-label="Sponsors"
          className="inline-flex max-w-full flex-wrap items-center justify-center gap-x-1.5 gap-y-1.5 rounded-2xl border border-ink/10 bg-transparent px-2.5 py-1.5 sm:gap-x-2 sm:rounded-full sm:px-3"
        >
          <span className="whitespace-nowrap text-[8px] font-bold uppercase tracking-[0.1em] text-ink-soft/50 sm:text-[9px] sm:tracking-[0.12em]">
            Supported by
          </span>
          <span aria-hidden="true" className="h-3.5 w-px bg-ink/15" />
          <a
            href="https://startups.town"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border-2 border-ink bg-butter px-2.5 py-1 text-[11px] font-bold text-ink shadow-lift transition-all hover:-translate-y-0.5 hover:bg-butter/80 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none sm:px-3 sm:py-1.5 sm:text-xs"
          >
            startups.town
          </a>
          <a
            href="https://rarejobs.works/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border-2 border-ink bg-lilac px-2.5 py-1 text-[11px] font-bold text-ink shadow-lift transition-all hover:-translate-y-0.5 hover:bg-lilac/80 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none sm:px-3 sm:py-1.5 sm:text-xs"
          >
            rarejobs.works
          </a>
        </section>
        <LegalLinks pages={["terms", "privacy"]} />
      </footer>

      {accountOpen && (
        <AuthDialog open onClose={() => setAccountOpen(false)} />
      )}

      <Modal open={editing} onClose={() => setEditing(false)} title="Change nickname">
        {pass?.active ? (
          <div className="flex flex-col gap-4">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={24}
              autoComplete="off"
              className="h-12 w-full rounded-xl border-2 border-ink bg-white px-3.5 text-sm font-medium outline-none transition-shadow focus:shadow-[3px_3px_0_0_var(--color-coral)]"
            />
            <p className="text-xs text-ink-soft">
              Your chosen name lasts while your Weekly Pass is active, then
              switches back to a random one.
            </p>
            <Button loading={savingName} onClick={() => void saveNickname()}>
              Save
            </Button>
            <Button
              variant="secondary"
              disabled={savingName}
              onClick={() => void saveNickname(randomNickname())}
            >
              <Shuffle size={15} />
              Random name instead
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-sm leading-relaxed text-ink-soft">
              Free sessions get a random nickname. Picking your own name is a{" "}
              <span className="font-bold text-ink">Weekly Pass</span> perk (
              {LEGAL.passPrice} for 7 days).
            </p>
            <Button
              variant="secondary"
              loading={savingName}
              onClick={() => void saveNickname(randomNickname())}
            >
              {!savingName && <Shuffle size={15} />}
              Shuffle for a new random name
            </Button>
            <Button
              onClick={() => {
                setEditing(false);
                setAccountOpen(true);
              }}
            >
              <Crown size={15} />
              See Weekly Pass
            </Button>
          </div>
        )}
      </Modal>
    </main>
  );
}
