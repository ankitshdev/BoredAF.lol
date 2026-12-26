"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useParams, useRouter } from "next/navigation";
import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  ArrowLeft,
  ArrowUpRight,
  Crown,
  Dices,
  Flag,
  Infinity as InfinityIcon,
  MoreVertical,
  SendHorizonal,
  SkipForward,
  ThumbsDown,
  ThumbsUp,
  UserX,
  XCircle,
} from "lucide-react";
import { useAppState } from "@/components/providers";
import { Avatar } from "@/components/avatar";
import { PassBadge } from "@/components/pass-badge";
import { PersonRegion } from "@/components/person-region";
import { getSupabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";
import { formatDistance, formatTime } from "@/lib/format";
import { isQuickSticker, stickersForPack } from "@/lib/stickers";
import { randomIcebreaker } from "@/lib/icebreakers";
import {
  IDLE_TIMEOUT_MS,
  TYPING_THROTTLE_MS,
  TYPING_TIMEOUT_MS,
} from "@/lib/constants";
import type { AvatarFrame, Gender, MatchRow, MessageRow } from "@/lib/types";
import { LEGAL } from "@/lib/legal";
import { AuthDialog } from "@/components/auth-dialog";
import {
  Button,
  ErrorState,
  Modal,
  Spinner,
  StatusDot,
} from "@/components/ui";

const SPONSORS = [
  { href: "https://startups.town", name: "Startups.Town", icon: "/sponsors/startups-town.svg", tagline: "Launch & Discover Startups in a 3D Directory" },
  { href: "https://rarejobs.works", name: "RareJobs.works", icon: "/sponsors/rarejobs.svg", tagline: "196,000+ Remote, Startup & Visa Sponsorship Jobs" },
];

/** One sponsor at a time, switching every 5 s; hover or focus holds it still. */
function Sponsored() {
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const t = window.setInterval(() => setIndex((i) => (i + 1) % SPONSORS.length), 5000);
    return () => window.clearInterval(t);
  }, [held]);
  const sponsor = SPONSORS[index];
  return (
    <aside
      aria-label="Sponsored"
      className="flex shrink-0 items-center justify-start gap-2 overflow-hidden max-sm:group-has-[input:focus]/chat:hidden border-b-2 border-ink/10 bg-butter/40 px-3 text-[11px] text-ink-soft"
    >
      <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide">Ad</span>
      <a
        key={sponsor.href}
        href={sponsor.href}
        target="_blank"
        rel="sponsored noopener"
        onMouseEnter={() => setHeld(true)}
        onMouseLeave={() => setHeld(false)}
        onFocus={() => setHeld(true)}
        onBlur={() => setHeld(false)}
        className="sponsor-in flex min-w-0 items-center gap-1.5 py-1.5"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny local SVG */}
        <img src={sponsor.icon} alt="" width={16} height={16} className="h-4 w-4 shrink-0 rounded" />
        {/* Phones: name above tagline, which wraps; wider screens: one line. */}
        <span className="flex min-w-0 flex-col leading-tight sm:flex-row sm:gap-1.5">
          <span className="shrink-0 font-bold text-ink">{sponsor.name}</span>
          <span>{sponsor.tagline}</span>
        </span>
        <ArrowUpRight size={12} className="shrink-0" aria-hidden="true" />
      </a>
    </aside>
  );
}

const REPORT_REASONS = [
  "Spam or scam",
  "Harassment or hate",
  "Inappropriate content",
  "Impersonation",
  "Other",
] as const;

type LoadState = "loading" | "ready" | "not-found" | "error";

export default function ChatPage() {
  // useParams() is only known at request/runtime time; the Suspense
  // boundary lets the route prerender its fallback first.
  return (
    <Suspense
      fallback={
        <main className="flex flex-1 items-center justify-center">
          <Spinner label="Opening conversation…" />
        </main>
      }
    >
      <ChatConversation />
    </Suspense>
  );
}

function ChatConversation() {
  const params = useParams<{ matchId: string }>();
  const matchId = params.matchId;
  const router = useRouter();
  const { status, userId, errorMessage, retry, toast, pass, realtimeAllowed } =
    useAppState();
  const quickStickers = stickersForPack(pass?.cosmetics.sticker_pack);

  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [match, setMatch] = useState<MatchRow | null>(null);
  const [partner, setPartner] = useState<{
    id: string;
    nickname: string;
    country: string | null;
    city: string | null;
    lat: number | null;
    lng: number | null;
    hasPass: boolean;
    avatarFrame: AvatarFrame;
    idleTimeoutSeconds: number;
    distanceM: number | null;
    gender: Gender | null;
  } | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [channelOk, setChannelOk] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  // Close the menu on an outside click, Escape, or leaving the tab.
  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(false);
    const onPointer = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", close);
      window.removeEventListener("blur", close);
    };
  }, [menuOpen]);
  const [reportOpen, setReportOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [reportReason, setReportReason] = useState<string>(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState("");
  const [reportAlsoBlock, setReportAlsoBlock] = useState(true);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const channelRef = useRef<RealtimeChannel | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentRef = useRef(0);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const idleEndTriggeredRef = useRef(false);

  const ended = match?.status === "ended";
  const iAmOne = match?.user_one === userId;
  const iWantKeep = match ? (iAmOne ? match.keep_one : match.keep_two) : false;
  const theyWantKeep = match ? (iAmOne ? match.keep_two : match.keep_one) : false;
  const kept = iWantKeep && theyWantKeep;
  const idleTimeoutSeconds =
    partner && partner.idleTimeoutSeconds > 0
      ? partner.idleTimeoutSeconds
      : 60;
  const idleTimeoutMs = idleTimeoutSeconds * 1000;

  // Idle deadline: the conversation closes after the idle timeout
  // (3 min if either participant has a Weekly Pass, otherwise 60 s)
  // since the last activity, and resets on every message.
  let lastActivityMs = 0;
  if (match) {
    lastActivityMs = new Date(match.created_at).getTime();
    for (const msg of messages) {
      const t = new Date(msg.created_at).getTime();
      if (t > lastActivityMs) lastActivityMs = t;
    }
  }
  const idleRemainingMs =
    match && !ended ? lastActivityMs + idleTimeoutMs - now : 0;
  const endedByIdle =
    ended && match?.ended_at
      ? new Date(match.ended_at).getTime() - lastActivityMs >=
        idleTimeoutMs - 5_000
      : false;

  // Tick the countdown.
  useEffect(() => {
    if (ended) return;
    const interval = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(interval);
  }, [ended]);

  // Countdown hit zero: close the conversation once (server sweep is
  // the backstop if this client is gone).
  useEffect(() => {
    if (!match || ended || kept || idleEndTriggeredRef.current) return;
    if (idleRemainingMs > 0) return;
    idleEndTriggeredRef.current = true;
    const supabase = getSupabase();
    void supabase.rpc("end_conversation", { p_match_id: matchId }).then(() => {
      setMatch((current) =>
        current
          ? { ...current, status: "ended", ended_at: new Date().toISOString() }
          : current
      );
    });
  }, [match, ended, kept, idleRemainingMs, matchId]);

  useEffect(() => {
    if (status === "needs-setup") router.replace("/");
  }, [status, router]);

  const matchIdRef = useRef(matchId);
  useLayoutEffect(() => {
    matchIdRef.current = matchId;
  }, [matchId]);

  const refetchMessages = useCallback(async () => {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("messages")
      .select("*")
      .eq("conversation_id", matchIdRef.current)
      .order("created_at", { ascending: true })
      .limit(500);
    if (!error && data) {
      setMessages(data as MessageRow[]);
    }
  }, []);

  // Initial load: match + partner + message history.
  useEffect(() => {
    if (status !== "ready" || !userId || !matchId) return;
    let cancelled = false;

    const run = async () => {
      setLoadState("loading");
      try {
        const supabase = getSupabase();
        const { data: matchRow, error: matchError } = await supabase
          .from("matches")
          .select("*")
          .eq("id", matchId)
          .maybeSingle();
        if (matchError) throw new Error(friendlyError(matchError));
        if (!matchRow) {
          if (!cancelled) setLoadState("not-found");
          return;
        }
        const m = matchRow as MatchRow;
        if (m.user_one !== userId && m.user_two !== userId) {
          if (!cancelled) setLoadState("not-found");
          return;
        }
        const partnerId = m.user_one === userId ? m.user_two : m.user_one;
        const [{ data: partnerRows, error: partnerError }, { data: msgRows }] =
          await Promise.all([
            supabase.rpc("get_chat_partner", { p_match_id: matchId }),
            supabase
              .from("messages")
              .select("*")
              .eq("conversation_id", matchId)
              .order("created_at", { ascending: true })
              .limit(500),
          ]);
        if (partnerError) throw new Error(friendlyError(partnerError));
        if (cancelled) return;
        const partnerRow = (
          partnerRows as Array<{
            user_id: string;
            nickname: string;
            country: string | null;
            city: string | null;
            lat: number | null;
            lng: number | null;
            has_pass?: boolean;
            avatar_frame?: AvatarFrame;
            idle_timeout_seconds?: number;
            distance_m?: number | null;
            gender?: Gender | null;
          }> | null
        )?.[0];
        setMatch(m);
        setPartner({
          id: partnerRow?.user_id ?? partnerId,
          nickname: partnerRow?.nickname ?? "Stranger",
          country: partnerRow?.country ?? null,
          city: partnerRow?.city ?? null,
          lat: typeof partnerRow?.lat === "number" ? partnerRow.lat : null,
          lng: typeof partnerRow?.lng === "number" ? partnerRow.lng : null,
          hasPass: partnerRow?.has_pass === true,
          avatarFrame: partnerRow?.avatar_frame ?? "none",
          gender: partnerRow?.gender ?? null,
          distanceM:
            typeof partnerRow?.distance_m === "number"
              ? partnerRow.distance_m
              : null,
          idleTimeoutSeconds:
            typeof partnerRow?.idle_timeout_seconds === "number" &&
            partnerRow.idle_timeout_seconds > 0
              ? partnerRow.idle_timeout_seconds
              : 60,
        });
        setMessages((msgRows ?? []) as MessageRow[]);
        setLoadState("ready");
      } catch (error) {
        if (!cancelled) {
          toast(friendlyError(error), "error");
          setLoadState("error");
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [status, userId, matchId, router, toast]);

  // Realtime: new messages, conversation end, typing broadcast.
  useEffect(() => {
    if (loadState !== "ready" || !matchId || !realtimeAllowed) return;
    const supabase = getSupabase();

    const channel = supabase
      .channel(`chat:${matchId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${matchId}`,
        },
        (payload) => {
          const msg = payload.new as MessageRow;
          setMessages((current) =>
            current.some((m) => m.id === msg.id) ? current : [...current, msg]
          );
          setPartnerTyping(false);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${matchId}`,
        },
        (payload) => {
          const msg = payload.new as MessageRow;
          setMessages((current) =>
            current.map((m) => (m.id === msg.id ? { ...m, ...msg } : m))
          );
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "matches",
          filter: `id=eq.${matchId}`,
        },
        (payload) => {
          const updated = payload.new as MatchRow;
          setMatch((current) =>
            current
              ? {
                  ...current,
                  status: updated.status,
                  ended_at: updated.ended_at,
                  keep_one: updated.keep_one,
                  keep_two: updated.keep_two,
                }
              : current
          );
        }
      )
      .on("broadcast", { event: "typing" }, (payload) => {
        const data = payload.payload as { userId?: string } | undefined;
        if (data?.userId && data.userId !== userId) {
          setPartnerTyping(true);
          if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
          typingTimerRef.current = setTimeout(
            () => setPartnerTyping(false),
            TYPING_TIMEOUT_MS
          );
        }
      })
      .subscribe((channelStatus) => {
        setChannelOk(channelStatus === "SUBSCRIBED");
        if (channelStatus === "SUBSCRIBED") {
          // Re-sync in case messages were missed while disconnected.
          void refetchMessages();
        }
      });

    channelRef.current = channel;
    return () => {
      channelRef.current = null;
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      void supabase.removeChannel(channel);
    };
  }, [loadState, matchId, userId, refetchMessages, realtimeAllowed]);

  // Polling backup whenever the channel isn't live (busy mode for free
  // users, or Realtime down): messages (incl. seen/hearts) and chat status.
  useEffect(() => {
    if (loadState !== "ready" || !matchId || channelOk || ended) return;
    const interval = window.setInterval(() => {
      if (document.hidden) return;
      void refetchMessages();
      void getSupabase()
        .from("matches")
        .select("*")
        .eq("id", matchId)
        .maybeSingle()
        .then(({ data }) => {
          if (data) setMatch(data as MatchRow);
        });
    }, 2_500);
    return () => window.clearInterval(interval);
  }, [loadState, matchId, channelOk, ended, refetchMessages]);

  // Read receipts: mark their messages seen while this tab is visible.
  const hasUnread = messages.some(
    (m) => m.sender_id !== userId && !m.read_at
  );
  useEffect(() => {
    if (!hasUnread || ended || loadState !== "ready") return;
    const mark = () => {
      if (document.hidden) return;
      void getSupabase()
        .rpc("mark_messages_read", { p_match_id: matchId })
        .then(() => {
          // Mark locally too, in case the realtime echo is slow.
          const at = new Date().toISOString();
          setMessages((current) =>
            current.map((m) =>
              m.sender_id !== userId && !m.read_at ? { ...m, read_at: at } : m
            )
          );
        });
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [hasUnread, ended, loadState, matchId, userId]);

  // Double-tap (or double-click) their message to heart it.
  const lastMineId = [...messages].reverse().find((m) => m.sender_id === userId)?.id;
  const lastTapRef = useRef<{ id: string; at: number } | null>(null);
  const onBubbleTap = (msg: MessageRow, now: number) => {
    if (msg.sender_id === userId || ended) return;
    const last = lastTapRef.current;
    if (last && last.id === msg.id && now - last.at < 350) {
      lastTapRef.current = null;
      setMessages((current) =>
        current.map((m) => (m.id === msg.id ? { ...m, liked: !m.liked } : m))
      );
      void getSupabase()
        .rpc("toggle_message_like", { p_message_id: msg.id })
        .then(({ data, error }) => {
          if (error) return void toast(friendlyError(error), "error");
          setMessages((current) =>
            current.map((m) =>
              m.id === msg.id ? { ...m, liked: data === true } : m
            )
          );
        });
    } else {
      lastTapRef.current = { id: msg.id, at: now };
    }
  };

  const lastIcebreakerRef = useRef<string | undefined>(undefined);
  const sendIcebreaker = async () => {
    const question = randomIcebreaker(lastIcebreakerRef.current);
    lastIcebreakerRef.current = question;
    await sendContent(question, false);
  };

  // Keep chatting is a Weekly Pass perk: either person's pass unlocks it.
  const [passPromptOpen, setPassPromptOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const keepChatting = async () => {
    if (!match || iWantKeep) return;
    if (!pass?.active && !partner?.hasPass) {
      setPassPromptOpen(true);
      return;
    }
    setMatch((current) =>
      current
        ? { ...current, [iAmOne ? "keep_one" : "keep_two"]: true }
        : current
    );
    const { error } = await getSupabase().rpc("request_keep_chatting", {
      p_match_id: matchId,
    });
    if (error) toast(friendlyError(error), "error");
  };

  // Keep the view pinned to the newest message.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, partnerTyping, ended]);

  // iPhone keyboards cover the page instead of shrinking it: size the chat to
  // the visible area so the header stays on screen. Pinch zoom is left alone.
  const [visibleHeight, setVisibleHeight] = useState<number | null>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const fit = () => {
      if (viewport.scale <= 1.01) setVisibleHeight(viewport.height);
    };
    viewport.addEventListener("resize", fit);
    return () => viewport.removeEventListener("resize", fit);
  }, []);
  // Once resized while typing, keep the header and the newest message in view.
  useEffect(() => {
    if (!inputRef.current || document.activeElement !== inputRef.current) return;
    window.scrollTo(0, 0);
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [visibleHeight]);

  const onDraftChange = (value: string) => {
    setDraft(value);
    const now = Date.now();
    if (
      value.length > 0 &&
      now - lastTypingSentRef.current > TYPING_THROTTLE_MS &&
      channelRef.current
    ) {
      lastTypingSentRef.current = now;
      // httpSend delivers the typing broadcast over REST explicitly;
      // send() would implicitly fall back to REST with a deprecation warning.
      void channelRef.current
        .httpSend("typing", { userId })
        .then(
          () => undefined,
          () => undefined
        );
    }
  };

  const sendContent = async (content: string, clearDraft: boolean) => {
    if (!content || sending || !match || match.status !== "active" || !userId) {
      return;
    }
    setSending(true);
    try {
      const supabase = getSupabase();
      const { data, error } = await supabase
        .from("messages")
        .insert({
          conversation_id: matchId,
          sender_id: userId,
          content,
        })
        .select("*")
        .single();
      if (error) {
        if (/slow down/i.test(error.message)) {
          toast("Slow down — you are sending messages too quickly.", "error");
          return;
        }
        // Maybe the conversation ended meanwhile — refresh its state.
        const { data: fresh } = await supabase
          .from("matches")
          .select("*")
          .eq("id", matchId)
          .maybeSingle();
        if (fresh) {
          setMatch(fresh as MatchRow);
        } else {
          throw new Error(friendlyError(error));
        }
        return;
      }
      const msg = data as MessageRow;
      setMessages((current) =>
        current.some((m) => m.id === msg.id) ? current : [...current, msg]
      );
      if (clearDraft) setDraft("");
    } catch (error) {
      toast(friendlyError(error), "error");
    } finally {
      setSending(false);
    }
  };

  const sendMessage = async () => {
    await sendContent(draft.trim(), true);
  };

  const sendSticker = async (emoji: string) => {
    await sendContent(emoji, false);
  };

  const endConversation = async () => {
    setMenuOpen(false);
    if (!match || match.status !== "active") return false;
    try {
      const { error } = await getSupabase().rpc("end_conversation", {
        p_match_id: matchId,
      });
      if (error) throw new Error(friendlyError(error));
      setMatch((current) =>
        current
          ? { ...current, status: "ended", ended_at: new Date().toISOString() }
          : current
      );
      return true;
    } catch (error) {
      toast(friendlyError(error), "error");
      return false;
    }
  };

  // End this chat (if still open) and go straight into the random queue
  // (the queue puts recent partners last, so someone new comes first).
  const skipConversation = async () => {
    if (busy) return;
    if (ended) return router.replace("/random");
    setBusy(true);
    if (await endConversation()) router.replace("/random");
    else setBusy(false);
  };

  const blockPartner = async () => {
    if (!partner) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { error: blockError } = await supabase.rpc("block_user", {
        p_user_id: partner.id,
      });
      if (blockError) throw new Error(friendlyError(blockError));
      if (match?.status === "active") {
        await supabase.rpc("end_conversation", { p_match_id: matchId });
      }
      setBlockOpen(false);
      setMenuOpen(false);
      toast(`${partner.nickname} was blocked.`, "success");
      setMatch((current) =>
        current
          ? { ...current, status: "ended", ended_at: new Date().toISOString() }
          : current
      );
    } catch (error) {
      toast(friendlyError(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const submitReport = async () => {
    if (!partner) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { error } = await supabase.rpc("report_user", {
        p_reported_user_id: partner.id,
        p_reason: reportReason,
        p_details: reportDetails.trim() || null,
        p_match_id: matchId,
      });
      if (error) throw new Error(friendlyError(error));
      if (reportAlsoBlock) {
        const { error: blockError } = await supabase.rpc("block_user", {
          p_user_id: partner.id,
        });
        if (blockError) throw new Error(friendlyError(blockError));
      }
      setReportOpen(false);
      setMenuOpen(false);
      toast("Report submitted. Thank you.", "success");
      router.replace("/home");
    } catch (error) {
      toast(friendlyError(error), "error");
    } finally {
      setBusy(false);
    }
  };

  if (status === "loading" || loadState === "loading") {
    return (
      <main className="flex flex-1 items-center justify-center">
        <Spinner label="Opening conversation…" />
      </main>
    );
  }

  if (status === "error") {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6">
        <ErrorState
          title="Can&apos;t open the chat"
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

  if (loadState === "not-found" || loadState === "error") {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6">
        <ErrorState
          title="Conversation not available"
          message="This conversation does not exist anymore, or you are not part of it."
          action={
            <Button variant="secondary" onClick={() => router.replace("/home")}>
              Back to home
            </Button>
          }
        />
      </main>
    );
  }

  return (
    <main
      className="group/chat mx-auto flex h-dvh w-full max-w-2xl flex-col"
      style={visibleHeight ? { height: visibleHeight } : undefined}
    >
      {/* Own sites; hidden for pass holders, and until the pass status is known. */}
      {pass?.active === false && <Sponsored />}

      {/* Header */}
      <header className="relative z-30 flex items-center gap-2 border-b-2 border-ink bg-paper/95 px-3 py-2.5 backdrop-blur">
        <button
          onClick={() => router.replace("/home")}
          className="flex h-9 w-9 items-center justify-center rounded-xl text-ink-soft transition-colors hover:bg-butter/60 hover:text-ink"
          aria-label="Back to home"
        >
          <ArrowLeft size={17} />
        </button>
        {partner && (
          <Avatar
            nickname={partner.nickname}
            seed={partner.id}
            frame={partner.avatarFrame}
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <h1 className="truncate font-display text-base font-extrabold tracking-tight text-ink">
              {partner?.nickname ?? "…"}
            </h1>
            {partner?.hasPass && <PassBadge />}
          </div>
          <p className="flex min-w-0 items-baseline gap-1.5 text-xs font-medium text-ink-soft">
            <StatusDot online={(channelOk || !realtimeAllowed) && !ended} />
            {/* Status (only when not live), region, distance: dot-separated. */}
            <span className="flex min-w-0 flex-wrap items-center [&>*:not(:last-child)]:after:mx-1.5 [&>*:not(:last-child)]:after:text-ink/20 [&>*:not(:last-child)]:after:content-['·']">
              {ended ? (
                <span className="shrink-0">Conversation ended</span>
              ) : (
                realtimeAllowed &&
              !channelOk && <span className="shrink-0">Reconnecting…</span>
              )}
              {partner?.gender && (
                <span className="shrink-0">
                  {partner.gender === "girl" ? "Girl" : "Boy"}
                </span>
              )}
              {partner && (
                <PersonRegion
                  className="max-w-full truncate"
                  region={partner}
                  coords={
                    typeof partner.lat === "number" &&
                    typeof partner.lng === "number"
                      ? { lat: partner.lat, lng: partner.lng }
                      : null
                  }
                />
              )}
              {partner?.distanceM != null && (
                <span className="shrink-0">
                  ~{formatDistance(partner.distanceM)}
                </span>
              )}
            </span>
          </p>
        </div>

        {match && (
          <button
            onClick={() => void skipConversation()}
            disabled={busy}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border-2 border-ink bg-butter px-3 text-xs font-bold text-ink shadow-lift transition-all active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:opacity-60"
            aria-label="Skip to next random chat"
          >
            <SkipForward size={14} />
            <span className="max-[379px]:hidden">Skip</span>
          </button>
        )}

        {!ended && (
          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-ink-soft transition-colors hover:bg-butter/60 hover:text-ink"
              aria-label="Conversation menu"
            >
              <MoreVertical size={17} />
            </button>
            {menuOpen && (
              <div className="absolute right-0 top-10 z-20 w-52 overflow-hidden rounded-2xl border-2 border-ink bg-paper py-1.5 shadow-pop">
                <MenuItem
                  icon={<Flag size={15} />}
                  label="Report user"
                  onClick={() => {
                    setMenuOpen(false);
                    setReportOpen(true);
                  }}
                />
                <MenuItem
                  icon={<UserX size={15} />}
                  label="Block user"
                  onClick={() => {
                    setMenuOpen(false);
                    setBlockOpen(true);
                  }}
                />
                <MenuItem
                  icon={<XCircle size={15} />}
                  label="End conversation"
                  danger
                  onClick={() => void endConversation()}
                />
              </div>
            )}
          </div>
        )}
      </header>

      {!channelOk && !ended && (
        <div className="border-b-2 border-ink/10 bg-butter px-4 py-1.5 text-center text-xs font-semibold text-ink">
          Connection lost — reconnecting…
        </div>
      )}

      {!ended && kept && (
        <div className="flex items-center justify-center gap-1.5 border-b-2 border-ink/10 bg-mint/30 px-4 py-1.5 text-[11px] font-bold text-ink">
          <InfinityIcon size={14} />
          Kept open: closes only after 30 min without a message.
        </div>
      )}

      {/* Idle countdown: closes after the active idle timeout. */}
      {!ended && !kept && (
        <div className="border-b-2 border-ink/10 bg-cream px-4 py-1.5">
          <div className="mx-auto flex w-full items-center gap-2.5">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full border border-ink/15 bg-white">
              <div
                className="h-full rounded-full bg-coral transition-[width] duration-500 ease-linear"
                style={{
                  width: `${Math.max(
                    0,
                    Math.min(100, (idleRemainingMs / idleTimeoutMs) * 100)
                  )}%`,
                }}
              />
            </div>
            {idleTimeoutMs > IDLE_TIMEOUT_MS && (
              <span className="shrink-0 rounded-md border border-ink/20 bg-butter px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-ink">
                Pass · {Math.round(idleTimeoutMs / 60_000)} min
              </span>
            )}
            <span className="shrink-0 text-[11px] font-bold text-ink-soft">
              closes in {Math.max(0, Math.ceil(idleRemainingMs / 1000))}s
              <span className="hidden sm:inline"> without a reply</span>
            </span>
            <button
              type="button"
              onClick={() => void keepChatting()}
              disabled={iWantKeep}
              className={
                "flex shrink-0 items-center gap-1 rounded-lg border-2 border-ink px-2 py-0.5 text-[11px] font-bold text-ink shadow-lift transition-all active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:shadow-none " +
                (theyWantKeep ? "animate-pulse bg-mint" : "bg-white") +
                (iWantKeep ? " opacity-70" : "")
              }
            >
              <InfinityIcon size={12} />
              {iWantKeep
                ? "Waiting for them"
                : theyWantKeep
                  ? "They want to keep chatting"
                  : "Keep chatting"}
            </button>
          </div>
        </div>
      )}

      {ended ? (
        <EndedView
          matchId={matchId}
          partnerName={partner?.nickname ?? "them"}
          matchType={match?.match_type ?? "nearby"}
          idle={endedByIdle}
          idleTimeoutSeconds={idleTimeoutSeconds}
        />
      ) : (
        <>
          {/* Messages */}
          <div className="flex flex-1 flex-col overflow-y-auto px-4 py-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {messages.length === 0 && (
              <p className="mx-auto mt-6 w-fit rounded-2xl border-2 border-ink bg-paper px-4 py-2.5 font-display text-sm font-bold text-ink shadow-lift">
                Say hello to {partner?.nickname ?? "them"} 👋
              </p>
            )}
            <div className="mt-auto flex flex-col gap-1">
              {messages.map((msg, i) => {
                const mine = msg.sender_id === userId;
                const sticker = isQuickSticker(msg.content);
                const prev = messages[i - 1];
                const next = messages[i + 1];
                // One timestamp per run: same sender within the same minute.
                const endsRun =
                  next?.sender_id !== msg.sender_id ||
                  formatTime(next.created_at) !== formatTime(msg.created_at);
                return (
                  <div
                    key={msg.id}
                    className={
                      "flex flex-col " +
                      (mine ? "items-end" : "items-start") +
                      (prev && prev.sender_id !== msg.sender_id ? " mt-2" : "")
                    }
                  >
                    <div
                      onClick={(e) => onBubbleTap(msg, e.timeStamp)}
                      onMouseDown={(e) => {
                        if (e.detail > 1 && !mine) e.preventDefault();
                      }}
                      title={mine ? undefined : "Double-tap to ❤️"}
                      className={
                        "relative max-w-[80%] text-sm leading-relaxed text-ink " +
                        (mine ? "" : "cursor-pointer select-text ") +
                        // Stickers stand on their own, without a bubble.
                        (sticker
                          ? "py-0.5"
                          : "rounded-2xl border-2 border-ink px-3.5 py-2 " +
                            (mine ? "rounded-br-md bg-coral" : "rounded-bl-md bg-paper"))
                      }
                    >
                      <p
                        className={
                          sticker
                            ? "text-4xl leading-none"
                            : "whitespace-pre-wrap break-words"
                        }
                      >
                        {msg.content}
                      </p>
                      {msg.liked && (
                        <span
                          className={
                            "absolute -bottom-2.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-ink bg-paper text-xs " +
                            (mine ? "-left-2.5" : "-right-2.5")
                          }
                          aria-label="Hearted"
                        >
                          ❤️
                        </span>
                      )}
                    </div>
                    {endsRun && (
                      <p className="mx-1 mt-0.5 text-[10px] font-medium text-ink-soft">
                        {formatTime(msg.created_at)}
                        {mine && msg.id === lastMineId && msg.read_at && " · Seen"}
                      </p>
                    )}
                  </div>
                );
              })}
              {partnerTyping && (
                <div className="flex justify-start">
                  <div className="rounded-2xl rounded-bl-md border-2 border-dashed border-ink/40 bg-paper px-3.5 py-2 text-xs font-medium text-ink-soft">
                    {partner?.nickname ?? "They"} is typing…
                  </div>
                </div>
              )}
            </div>
            <div ref={bottomRef} />
          </div>

          {/* Quick stickers */}
          <div className="border-t-2 border-ink/10 bg-cream px-3 py-2">
            <div className="flex items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <button
                type="button"
                onClick={() => void sendIcebreaker()}
                disabled={sending}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border-2 border-ink bg-butter px-3 text-xs font-bold text-ink shadow-lift transition-all hover:-translate-y-0.5 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:opacity-50"
              >
                <Dices size={15} />
                Ask a question
              </button>
              {quickStickers.map((sticker) => (
                <button
                  key={sticker.emoji}
                  type="button"
                  onClick={() => void sendSticker(sticker.emoji)}
                  disabled={sending}
                  aria-label={`Send ${sticker.label} sticker`}
                  title={sticker.label}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-ink bg-white text-xl leading-none shadow-lift transition-all hover:-translate-y-0.5 hover:bg-butter/50 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:opacity-50"
                >
                  {sticker.emoji}
                </button>
              ))}
            </div>
          </div>

          {/* Composer */}
          <form
            className="flex items-end gap-2 border-t-2 border-ink bg-paper p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
          >
            <input
              ref={inputRef}
              value={draft}
              onChange={(e) => onDraftChange(e.target.value)}
              placeholder="Type a message…"
              maxLength={2000}
              autoComplete="off"
              className="h-11 w-full rounded-xl border-2 border-ink bg-white px-3.5 text-base font-medium outline-none transition-shadow placeholder:text-ink-soft/50 sm:text-sm focus:shadow-[3px_3px_0_0_var(--color-coral)]"
            />
            <Button
              type="submit"
              loading={sending}
              disabled={draft.trim().length === 0}
              className="h-11 w-11 shrink-0 rounded-xl px-0 shadow-lift"
              aria-label="Send"
            >
              {!sending && <SendHorizonal size={17} />}
            </Button>
          </form>
        </>
      )}

      {passPromptOpen && (
        <KeepChattingPassPrompt
          onClose={() => setPassPromptOpen(false)}
          onGetPass={() => {
            setPassPromptOpen(false);
            setAccountOpen(true);
          }}
        />
      )}
      {accountOpen && (
        <AuthDialog open onClose={() => setAccountOpen(false)} />
      )}

      {/* Block confirmation */}
      <Modal
        open={blockOpen}
        onClose={() => setBlockOpen(false)}
        title={`Block ${partner?.nickname ?? "user"}?`}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm leading-relaxed text-ink-soft">
            They will not be able to reach you again, and this conversation
            will end. You can still report them.
          </p>
          <div className="flex gap-2">
            <Button
              variant="danger"
              className="flex-1"
              loading={busy}
              onClick={() => void blockPartner()}
            >
              Block
            </Button>
            <Button
              variant="secondary"
              className="flex-1"
              disabled={busy}
              onClick={() => setBlockOpen(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      </Modal>

      {/* Report */}
      <Modal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        title="Report user"
      >
        <div className="flex flex-col gap-4">
          <div>
            <p className="mb-1.5 text-sm font-bold text-ink">
              Reason
            </p>
            <div className="flex flex-col gap-1.5">
              {REPORT_REASONS.map((reason) => (
                <label
                  key={reason}
                  className="flex cursor-pointer items-center gap-2.5 rounded-xl border-2 border-ink/15 px-3 py-2 text-sm font-medium text-ink transition-colors has-checked:border-ink has-checked:bg-butter/40"
                >
                  <input
                    type="radio"
                    name="report-reason"
                    checked={reportReason === reason}
                    onChange={() => setReportReason(reason)}
                    className="h-3.5 w-3.5 accent-coral"
                  />
                  {reason}
                </label>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-sm font-bold text-ink">
              Details{" "}
              <span className="font-normal text-ink-soft">(optional)</span>
            </p>
            <textarea
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              maxLength={1000}
              rows={3}
              className="w-full rounded-xl border-2 border-ink bg-white px-3 py-2 text-sm outline-none transition-shadow focus:shadow-[3px_3px_0_0_var(--color-coral)]"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
            <input
              type="checkbox"
              checked={reportAlsoBlock}
              onChange={(e) => setReportAlsoBlock(e.target.checked)}
              className="h-4 w-4 accent-coral"
            />
            Also block this user
          </label>
          <div className="flex gap-2">
            <Button
              className="flex-1"
              loading={busy}
              onClick={() => void submitReport()}
            >
              Submit report
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setReportOpen(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      </Modal>
    </main>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={
        "flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm font-medium transition-colors hover:bg-butter/40 " +
        (danger ? "text-red-600" : "text-ink")
      }
    >
      {icon}
      {label}
    </button>
  );
}

/** Weekly Pass upsell for Keep chatting; closes itself after 5 s so the chat's own timer isn't wasted. */
function KeepChattingPassPrompt({
  onClose,
  onGetPass,
}: {
  onClose: () => void;
  onGetPass: () => void;
}) {
  const [left, setLeft] = useState(5);
  useEffect(() => {
    const t = window.setInterval(() => setLeft((n) => n - 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    if (left <= 0) onClose();
  }, [left, onClose]);
  return (
    <Modal open onClose={onClose} title="Keep chatting with Weekly Pass">
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-2 border-ink bg-butter text-ink shadow-lift">
            <Crown size={18} />
          </span>
          <p className="text-pretty text-sm leading-relaxed text-ink-soft">
            If either of you has a Weekly Pass, you can both agree to keep the
            chat open with no timer. {LEGAL.passPrice} for 7 days, one-time.
          </p>
        </div>
        <Button onClick={onGetPass}>
          <Crown size={15} />
          Get Weekly Pass
        </Button>
        <p className="text-center text-xs font-medium text-ink-soft" aria-live="polite">
          Closes in {Math.max(0, left)}s
        </p>
      </div>
    </Modal>
  );
}

function EndedView({
  matchId,
  partnerName,
  matchType,
  idle,
  idleTimeoutSeconds = 60,
}: {
  matchId: string;
  partnerName: string;
  matchType: "nearby" | "random";
  idle?: boolean;
  idleTimeoutSeconds?: number;
}) {
  const router = useRouter();
  // Auto-join Random (5s after a random or quiet chat, 30s after a nearby one) unless the user picks something else.
  // Paused while the tab is hidden so nobody gets matched while away.
  const [autoNext, setAutoNext] = useState(
    idle || matchType === "random" ? 5 : 30
  );
  useEffect(() => {
    const t = window.setInterval(() => {
      if (!document.hidden) setAutoNext((n) => n - 1);
    }, 1000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    if (autoNext <= 0) router.replace("/random");
  }, [autoNext, router]);
  const countdown = ` (${Math.max(0, autoNext)}s)`;
  const [rated, setRated] = useState<boolean | null>(null);
  const rate = (up: boolean) => {
    setRated(up);
    void getSupabase().rpc("rate_chat", { p_match_id: matchId, p_up: up }).then(() => {});
  };
  const idleMinutes = Math.max(1, Math.round(idleTimeoutSeconds / 60));
  const idleLabel =
    idleMinutes === 1 ? "a minute" : `${idleMinutes} minutes`;
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-ink bg-lilac text-ink shadow-pop">
        <XCircle size={26} />
      </div>
      <h2 className="mt-5 font-display text-2xl font-extrabold tracking-tight text-ink">
        {idle ? "The chat went quiet." : "Conversation ended."}
      </h2>
      <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-ink-soft">
        {idle
          ? `It closed after ${idleLabel} without a reply. Find someone new whenever you like.`
          : "Thanks for keeping it friendly. Find someone new whenever you like."}
      </p>
      <div className="mt-5 flex items-center gap-2">
        {rated === null ? (
          <>
            <span className="text-xs font-semibold text-ink-soft">
              How was {partnerName}?
            </span>
            {[true, false].map((up) => (
              <button
                key={String(up)}
                type="button"
                onClick={() => rate(up)}
                aria-label={up ? "Good chat" : "Bad chat"}
                className="flex h-9 w-9 items-center justify-center rounded-xl border-2 border-ink bg-white text-ink shadow-lift transition-all hover:bg-butter/50 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
              >
                {up ? <ThumbsUp size={15} /> : <ThumbsDown size={15} />}
              </button>
            ))}
          </>
        ) : (
          <span className="text-xs font-semibold text-ink-soft">
            Thanks for the feedback{rated ? " 🙌" : ". We'll look into it."}
          </span>
        )}
      </div>
      <div className="mt-6 flex w-full max-w-xs flex-col gap-2.5">
        {matchType === "random" ? (
          <Button onClick={() => router.replace("/random")}>
            Find another stranger{countdown}
          </Button>
        ) : (
          <Button onClick={() => router.replace("/nearby")}>
            Explore nearby people
          </Button>
        )}
        {matchType !== "random" && (
          <Button variant="secondary" onClick={() => router.replace("/random")}>
            Random chat{countdown}
          </Button>
        )}
        <Button variant="ghost" onClick={() => router.replace("/home")}>
          Return home
        </Button>
      </div>
    </div>
  );
}
