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
  Flag,
  MoreVertical,
  SendHorizonal,
  UserX,
  XCircle,
} from "lucide-react";
import { useAppState } from "@/components/providers";
import { Avatar } from "@/components/avatar";
import { PassBadge } from "@/components/pass-badge";
import { PersonRegion } from "@/components/person-region";
import { getSupabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";
import { formatTime } from "@/lib/format";
import { isQuickSticker, stickersForPack } from "@/lib/stickers";
import {
  IDLE_TIMEOUT_MS,
  TYPING_THROTTLE_MS,
  TYPING_TIMEOUT_MS,
} from "@/lib/constants";
import type { AvatarFrame, MatchRow, MessageRow } from "@/lib/types";
import {
  Button,
  ErrorState,
  Modal,
  Spinner,
  StatusDot,
} from "@/components/ui";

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
  const { status, userId, errorMessage, retry, toast, pass } = useAppState();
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
  } | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [channelOk, setChannelOk] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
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
  const idleEndTriggeredRef = useRef(false);

  const ended = match?.status === "ended";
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
    if (!match || ended || idleEndTriggeredRef.current) return;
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
  }, [match, ended, idleRemainingMs, matchId]);

  useEffect(() => {
    if (status === "needs-setup") router.replace("/setup");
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
    if (loadState !== "ready" || !matchId) return;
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
          table: "matches",
          filter: `id=eq.${matchId}`,
        },
        (payload) => {
          const updated = payload.new as MatchRow;
          setMatch((current) =>
            current
              ? { ...current, status: updated.status, ended_at: updated.ended_at }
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
  }, [loadState, matchId, userId, refetchMessages]);

  // Keep the view pinned to the newest message.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, partnerTyping, ended]);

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
    if (!match || match.status !== "active") return;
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
    } catch (error) {
      toast(friendlyError(error), "error");
    }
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
    <main className="mx-auto flex h-dvh w-full max-w-2xl flex-col">
      {/* Header */}
      <header className="flex items-center gap-2 border-b-2 border-ink bg-paper/95 px-3 py-2.5 backdrop-blur">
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
          <p className="flex items-center gap-1.5 text-xs font-medium text-ink-soft">
            <StatusDot online={channelOk && !ended} />
            {ended
              ? "Conversation ended"
              : channelOk
                ? "Connected"
                : "Reconnecting…"}
            {partner && (
              <>
                <span className="text-ink/20">·</span>
                <PersonRegion
                  region={partner}
                  coords={
                    typeof partner.lat === "number" &&
                    typeof partner.lng === "number"
                      ? { lat: partner.lat, lng: partner.lng }
                      : null
                  }
                />
              </>
            )}
          </p>
        </div>

        {!ended && (
          <div className="relative">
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

      {/* Idle countdown: closes after the active idle timeout. */}
      {!ended && (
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
              without a reply
            </span>
          </div>
        </div>
      )}

      {ended ? (
        <EndedView
          matchType={match?.match_type ?? "nearby"}
          idle={endedByIdle}
          idleTimeoutSeconds={idleTimeoutSeconds}
        />
      ) : (
        <>
          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 py-4">
            {messages.length === 0 && (
              <p className="mx-auto mt-6 w-fit rounded-2xl border-2 border-ink bg-paper px-4 py-2.5 font-display text-sm font-bold text-ink shadow-lift">
                Say hello to {partner?.nickname ?? "them"} 👋
              </p>
            )}
            <div className="flex flex-col gap-2">
              {messages.map((msg) => {
                const mine = msg.sender_id === userId;
                const sticker = isQuickSticker(msg.content);
                return (
                  <div
                    key={msg.id}
                    className={"flex " + (mine ? "justify-end" : "justify-start")}
                  >
                    <div
                      className={
                        "max-w-[80%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed " +
                        (mine
                          ? "rounded-br-md border-2 border-ink bg-coral text-ink"
                          : "rounded-bl-md border-2 border-ink bg-paper text-ink")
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
                      <p
                        className={
                          "mt-0.5 text-right text-[10px] font-medium " +
                          (mine ? "text-ink/60" : "text-ink-soft/80")
                        }
                      >
                        {formatTime(msg.created_at)}
                      </p>
                    </div>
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
              value={draft}
              onChange={(e) => onDraftChange(e.target.value)}
              placeholder="Type a message…"
              maxLength={2000}
              autoComplete="off"
              className="h-11 w-full rounded-xl border-2 border-ink bg-white px-3.5 text-sm font-medium outline-none transition-shadow placeholder:text-ink-soft/50 focus:shadow-[3px_3px_0_0_var(--color-coral)]"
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

function EndedView({
  matchType,
  idle,
  idleTimeoutSeconds = 60,
}: {
  matchType: "nearby" | "random";
  idle?: boolean;
  idleTimeoutSeconds?: number;
}) {
  const router = useRouter();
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
      <div className="mt-8 flex w-full max-w-xs flex-col gap-2.5">
        {matchType === "random" ? (
          <Button onClick={() => router.replace("/random")}>
            Find another stranger
          </Button>
        ) : (
          <Button onClick={() => router.replace("/nearby")}>
            Explore nearby people
          </Button>
        )}
        <Button variant="secondary" onClick={() => router.replace("/random")}>
          Random chat
        </Button>
        <Button variant="ghost" onClick={() => router.replace("/home")}>
          Return home
        </Button>
      </div>
    </div>
  );
}
