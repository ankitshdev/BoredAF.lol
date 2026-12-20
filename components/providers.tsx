"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { BellRing, ChevronLeft, ChevronRight } from "lucide-react";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { randomNickname } from "@/lib/nickname";
import { captureReferral, takeReferral } from "@/lib/referral";
import { friendlyError } from "@/lib/errors";
import {
  PASS_CHAT_REQUEST_TTL_MS,
  PASS_POLL_INTERVAL_MS,
  HEARTBEAT_INTERVAL_MS,
} from "@/lib/constants";
import type {
  ActiveMatch,
  ChatRequestRow,
  Cosmetics,
  Gender,
  MatchRow,
  PassInfo,
  PendingChatRequest,
  PresenceRow,
  SessionRow,
} from "@/lib/types";
import { Button, Modal, Toasts } from "@/components/ui";
import { Avatar } from "@/components/avatar";
import { PassBadge } from "@/components/pass-badge";
import { PersonRegion } from "@/components/person-region";
import { minilytics, SIGNUP_PENDING_KEY } from "@/lib/analytics";

type Status = "loading" | "error" | "needs-setup" | "ready";

interface Toast {
  id: number;
  message: string;
  type: "info" | "error" | "success";
}

interface AppState {
  status: Status;
  userId: string | null;
  nickname: string | null;
  /** Self-declared gender; null = not disclosed (or never chosen). */
  gender: Gender | null;
  region: { country: string | null; city: string | null };
  /** True while the user is on the automatic anonymous free-chat session. */
  isAnonymous: boolean;
  accountEmail: string | null;
  /** New email awaiting confirmation, if email confirmation is enabled. */
  accountEmailPending: string | null;
  errorMessage: string | null;
  presence: { nearby: boolean; random: boolean } | null;
  /** The user's current active conversation, if any (quick return-to-chat). */
  activeMatch: ActiveMatch | null;
  /** Weekly Pass status + effective cosmetics, or null while loading. */
  pass: PassInfo | null;
  refreshPass: () => Promise<void>;
  /** False in busy mode for free users: no Realtime, screens poll instead. */
  realtimeAllowed: boolean;
  activateDevPass: () => Promise<void>;
  setCosmetics: (patch: Partial<Cosmetics>) => Promise<Cosmetics>;
  refreshActiveMatch: () => Promise<void>;
  completeSetup: (
    nickname: string,
    region?: { country?: string; city?: string },
    gender?: Gender | null
  ) => Promise<void>;
  updateNickname: (nickname: string) => Promise<void>;
  updateGender: (gender: Gender | null) => Promise<void>;
  setPresence: (next: { nearby?: boolean; random?: boolean }) => Promise<void>;
  signOut: () => Promise<void>;
  retry: () => void;
  toast: (message: string, type?: Toast["type"]) => void;
}

interface AuthAccount {
  isAnonymous: boolean;
  email: string | null;
  pendingEmail: string | null;
}

function accountFromUser(user: {
  email?: string | null;
  new_email?: string | null;
  is_anonymous?: boolean;
}): AuthAccount {
  return {
    isAnonymous: user.is_anonymous !== false,
    email: user.email ?? null,
    pendingEmail: user.new_email ?? null,
  };
}

const AppStateContext = createContext<AppState | null>(null);

export function useAppState(): AppState {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error("useAppState must be used within <Providers>");
  return ctx;
}

let toastId = 0;

/**
 * Returns the current anonymous auth user, validating the stored
 * token against the Auth server. A token from a deleted/reset user
 * (e.g. after a local `supabase db reset`) is cleared and replaced
 * with a fresh anonymous sign-in. Throws if sign-in fails.
 *
 * Network failures are treated specially: if the Auth server cannot be
 * reached we keep the stored session and reuse its user instead of
 * signing out, otherwise a momentary outage would silently strand the
 * person in a brand-new anonymous account (losing their nickname).
 */
async function ensureAuthUser(supabase: ReturnType<typeof getSupabase>) {
  let session: Awaited<
    ReturnType<typeof supabase.auth.getSession>
  >["data"]["session"] = null;
  try {
    const { data } = await supabase.auth.getSession();
    session = data.session;
  } catch (error) {
    // Reading/refreshing the stored token can throw on a network failure.
    if (isAuthRetryableFetchError(error)) {
      throw new Error(friendlyError(error));
    }
    throw error;
  }

  if (session?.user) {
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (!userError && userData.user) return userData.user;
      // Could not reach the Auth server — keep the existing identity.
      if (userError && isAuthRetryableFetchError(userError)) {
        return session.user;
      }
      // Stored token no longer maps to an existing user — discard it.
      await supabase.auth.signOut({ scope: "local" });
    } catch (error) {
      // getUser() throws AuthRetryableFetchError on a network failure.
      if (isAuthRetryableFetchError(error)) return session.user;
      throw error;
    }
  }

  const { data, error } = await supabase.auth.signInAnonymously();
  if (error || !data.user) {
    throw new Error(
      friendlyError(
        error ?? new Error("Anonymous sign-in failed."),
        "Could not create an anonymous session."
      )
    );
  }
  return data.user;
}

/** Marks the start of a browser tab session; true only once per tab. */
const SESSION_NAME_MARKER = "rt.sessionName";
function isNewBrowserSession(): boolean {
  try {
    if (window.sessionStorage.getItem(SESSION_NAME_MARKER)) return false;
    window.sessionStorage.setItem(SESSION_NAME_MARKER, String(Date.now()));
    return true;
  } catch {
    // Storage unavailable — keep the stored nickname rather than
    // renaming on every single page load.
    return false;
  }
}

function freshNickname(previous: string): string {
  let next = randomNickname();
  for (let i = 0; i < 4 && next === previous; i++) next = randomNickname();
  return next;
}

export function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();

  // Remember an invite code from /?ref=... until setup completes.
  useEffect(() => captureReferral(), []);

  const [status, setStatus] = useState<Status>("loading");
  const [userId, setUserId] = useState<string | null>(null);
  const [nickname, setNickname] = useState<string | null>(null);
  const [gender, setGender] = useState<Gender | null>(null);
  const [region, setRegion] = useState<{
    country: string | null;
    city: string | null;
  }>({ country: null, city: null });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // No city/country yet: fill one in from IP geolocation (once per user)
  // so chat partners still see roughly where you are.
  const regionFillRef = useRef<string | null>(null);
  const regionMissing = !region.country && !region.city;
  useEffect(() => {
    if (status !== "ready" || !userId || !regionMissing) return;
    if (regionFillRef.current === userId) return;
    regionFillRef.current = userId;
    void (async () => {
      try {
        const res = await fetch("/api/geo", { cache: "no-store" });
        if (!res.ok) return;
        const geo = (await res.json()) as { country: string | null; city: string | null };
        if (!geo.country && !geo.city) return;
        const { error } = await getSupabase().rpc("fill_my_region", {
          p_country: geo.country,
          p_city: geo.city,
        });
        if (!error) setRegion({ country: geo.country, city: geo.city });
      } catch {
        // best effort
      }
    })();
  }, [status, userId, regionMissing]);

  const [presence, setPresenceState] = useState<{ nearby: boolean; random: boolean } | null>(null);
  const [account, setAccount] = useState<AuthAccount>({
    isAnonymous: true,
    email: null,
    pendingEmail: null,
  });

  // Minilytics: link visits to a signed-in account (on app load and after
  // sign-in), and finish a sign-up that completed after a redirect.
  const accountEmailValue = account.isAnonymous ? null : account.email;
  useEffect(() => {
    if (status !== "ready" || !userId || !accountEmailValue) return;
    minilytics("identify", {
      user_id: userId,
      email: accountEmailValue,
      name: nickname ?? undefined,
    });
    try {
      if (localStorage.getItem(SIGNUP_PENDING_KEY)) {
        localStorage.removeItem(SIGNUP_PENDING_KEY);
        minilytics("goal", "signup_completed");
      }
    } catch {
      // storage unavailable
    }
  }, [status, userId, accountEmailValue, nickname]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [reloadKey, setReloadKey] = useState(0);

  // Incoming "Say Hi" notification queue. Requests expire 1 minute
  // after being sent; the queue modal shows them one at a time and a
  // floating bell re-opens it after it is dismissed.
  const [queue, setQueue] = useState<PendingChatRequest[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [queueOpen, setQueueOpen] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [responding, setResponding] = useState(false);
  const currentRequest = queue[queueIndex] ?? null;

  const [activeMatch, setActiveMatch] = useState<ActiveMatch | null>(null);
  const activeMatchSeqRef = useRef(0);
  const [pass, setPass] = useState<PassInfo | null>(null);
  // Busy mode (app_settings.realtime_pass_only): live connections are kept
  // for pass holders so a capped Realtime plan serves paying users first.
  // null until get_app_flags answers, so nobody grabs a slot before we know.
  const [realtimePassOnly, setRealtimePassOnly] = useState<boolean | null>(null);
  const realtimeAllowed =
    realtimePassOnly === false || (realtimePassOnly === true && pass?.active === true);
  const [appLive, setAppLive] = useState(false);

  const toast = useCallback((message: string, type: Toast["type"] = "info") => {
    const id = ++toastId;
    setToasts((current) => [...current, { id, message, type }]);
    setTimeout(() => {
      setToasts((current) => current.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshPass = useCallback(async () => {
    const supabase = getSupabase();
    const { data, error } = await supabase.rpc("get_my_pass");
    if (!error && data) setPass(data as PassInfo);
  }, []);

  const activateDevPass = useCallback(async () => {
    const supabase = getSupabase();
    const { error } = await supabase.rpc("activate_dev_pass");
    if (error) throw new Error(friendlyError(error));
    await refreshPass();
    toast("Weekly Pass active for 7 days.", "success");
  }, [refreshPass, toast]);

  const setCosmetics = useCallback(
    async (patch: Partial<Cosmetics>) => {
      const supabase = getSupabase();
      const { data, error } = await supabase.rpc("set_my_cosmetics", {
        p_avatar_frame: patch.avatar_frame ?? null,
        p_pin_color: patch.pin_color ?? null,
        p_sticker_pack: patch.sticker_pack ?? null,
      });
      if (error) throw new Error(friendlyError(error));
      const cosmetics = data as Cosmetics;
      setPass((current) => (current ? { ...current, cosmetics } : current));
      return cosmetics;
    },
    []
  );

  const retry = useCallback(() => setReloadKey((k) => k + 1), []);

  /**
   * (Re)loads the incoming request queue from the server.
   *  - "initial": first load after sign-in — open the modal if anything is queued.
   *  - "new":     a realtime INSERT arrived — open on the newest request.
   *  - "keep":    silent sync (status change / expiry) — keep the current view.
   */
  const refreshQueue = useCallback(
    async (mode: "initial" | "new" | "keep" = "keep") => {
      const supabase = getSupabase();
      const { data, error } = await supabase.rpc("list_pending_chat_requests");
      if (error) return;
      const now = Date.now();
      const list = ((data ?? []) as PendingChatRequest[]).filter(
        (request) => new Date(request.expires_at).getTime() > now
      );
      setQueue(list);
      if (list.length === 0) {
        setQueueOpen(false);
        setQueueError(null);
        return;
      }
      setQueueIndex((current) =>
        mode === "new" ? list.length - 1 : Math.min(current, list.length - 1)
      );
      if (mode === "initial" || mode === "new") {
        setQueueOpen(true);
        setQueueError(null);
      }
    },
    []
  );

  /**
   * Loads the user's active conversation (if any) plus the partner's
   * nickname, so screens can offer a one-tap "return to chat" shortcut
   * instead of leaving people stranded on an "already in a conversation"
   * notice.
   */
  const refreshActiveMatch = useCallback(async () => {
    if (!userId) {
      setActiveMatch(null);
      return;
    }
    const seq = ++activeMatchSeqRef.current;
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("matches")
      .select("id, user_one, user_two, created_at")
      .eq("status", "active")
      .or(`user_one.eq.${userId},user_two.eq.${userId}`)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (seq !== activeMatchSeqRef.current) return;
    if (error || !data) {
      setActiveMatch(null);
      return;
    }
    const row = data as {
      id: string;
      user_one: string;
      user_two: string;
      created_at: string;
    };
    const partnerId = row.user_one === userId ? row.user_two : row.user_one;
    const [{ data: partnerRows }, { data: lastMessage }] = await Promise.all([
      supabase.rpc("get_chat_partner", {
        p_match_id: row.id,
      }),
      supabase
        .from("messages")
        .select("created_at")
        .eq("conversation_id", row.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    if (seq !== activeMatchSeqRef.current) return;
    const partner = (
      partnerRows as Array<{
        nickname?: string;
        idle_timeout_seconds?: number;
      }> | null
    )?.[0];
    setActiveMatch({
      id: row.id,
      partnerId,
      partnerNickname: partner?.nickname ?? "Someone",
      createdAt: row.created_at,
      lastActivityAt:
        (lastMessage as { created_at?: string } | null)?.created_at ??
        row.created_at,
      idleTimeoutSeconds:
        typeof partner?.idle_timeout_seconds === "number" &&
        partner.idle_timeout_seconds > 0
          ? partner.idle_timeout_seconds
          : 60,
    });
  }, [userId]);

  // Initial active-conversation load + resync when the tab regains focus.
  useEffect(() => {
    if (status !== "ready" || !userId) return;
    const handle = window.setTimeout(() => void refreshActiveMatch(), 0);
    const onFocus = () => void refreshActiveMatch();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearTimeout(handle);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [status, userId, refreshActiveMatch]);

  const activeMatchId = activeMatch?.id ?? null;

  // New messages reset the active conversation's 60s idle countdown, so
  // refresh the shortcut whenever a message lands in that conversation.
  useEffect(() => {
    if (status !== "ready" || !userId || !activeMatchId || !realtimeAllowed) return;
    const supabase = getSupabase();
    const channel = supabase
      .channel(`active-match:${activeMatchId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${activeMatchId}`,
        },
        () => void refreshActiveMatch()
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [status, userId, activeMatchId, refreshActiveMatch, realtimeAllowed]);

  // Weekly Pass status: load when the session is ready, refresh on focus
  // and periodically so admin grants / expiries show up, and wake up right
  // when the current pass expires so perks fall back promptly.
  useEffect(() => {
    if (status !== "ready" || !userId) return;
    const refreshAll = () => {
      void refreshPass();
      void getSupabase()
        .rpc("get_app_flags")
        .then(({ data, error }) =>
          // On error assume busy mode is off rather than leaving everyone without Realtime.
          setRealtimePassOnly(
            !error &&
              (data as { realtime_pass_only?: boolean } | null)?.realtime_pass_only === true
          )
        );
    };
    const initial = window.setTimeout(refreshAll, 0);
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") refreshAll();
    }, PASS_POLL_INTERVAL_MS);
    const onFocus = refreshAll;
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [status, userId, refreshPass]);

  const passActive = pass?.active === true;
  const passExpiresAt = passActive ? pass?.expires_at ?? null : null;
  useEffect(() => {
    if (!passExpiresAt) return;
    const delay =
      Math.max(0, new Date(passExpiresAt).getTime() - Date.now()) + 1000;
    if (delay > 2_147_483_647) return;
    const handle = window.setTimeout(() => {
      void refreshPass();
      // Pass over: a chosen nickname switches back to a random one.
      void getSupabase()
        .rpc("sync_my_nickname")
        .then(({ data }) => {
          if (typeof data === "string") setNickname(data);
        });
    }, delay);
    return () => window.clearTimeout(handle);
  }, [passExpiresAt, refreshPass]);

  /**
   * Loads (or creates) the anonymous auth session and the app
   * session row. Runs as an effect-local task (re-runs on retry).
   */
  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      // OAuth / password-recovery pages handle their own PKCE exchange and
      // redirect with a fresh page load; do not race them with an automatic
      // anonymous sign-in.
      if (window.location.pathname.startsWith("/auth/")) return;
      if (!isSupabaseConfigured()) {
        if (cancelled) return;
        setErrorMessage(
          "Supabase is not configured. Copy .env.example to .env.local, add your project URL and anon key, then restart the dev server."
        );
        setStatus("error");
        return;
      }
      setStatus("loading");
      setErrorMessage(null);
      try {
        const supabase = getSupabase();
        const user = await ensureAuthUser(supabase);
        if (cancelled) return;
        setAccount(accountFromUser(user));
        const newBrowserSession = isNewBrowserSession();

        const { data: sessionRow, error: sessionError } = await supabase
          .from("sessions")
          .select("*")
          .eq("user_id", user.id)
          .maybeSingle();

        if (sessionError) throw new Error(friendlyError(sessionError));
        if (cancelled) return;

        if (!sessionRow || !sessionRow.is_active) {
          setUserId(user.id);
          setNickname(null);
          setGender(null);
          setStatus("needs-setup");
          return;
        }

        // A fresh browser session gets a fresh random nickname (the
        // stored identity is kept, but nobody carries the same name
        // from one visit to the next).
        let sessionNickname = (sessionRow as SessionRow).nickname;
        if ((sessionRow as SessionRow).nickname_is_custom) {
          // A pass holder keeps their chosen name; the server swaps it for
          // a random one if the pass has expired.
          const { data: synced } = await supabase.rpc("sync_my_nickname");
          if (typeof synced === "string") sessionNickname = synced;
        } else if (newBrowserSession) {
          const nextName = freshNickname(sessionNickname);
          const { error: renameError } = await supabase.rpc("update_nickname", {
            p_nickname: nextName,
          });
          if (!renameError) sessionNickname = nextName;
        }

        const { data: presenceRow } = await supabase
          .from("presence")
          .select("*")
          .eq("user_id", user.id)
          .maybeSingle();

        if (cancelled) return;
        setUserId(user.id);
        setNickname(sessionNickname);
        setGender((sessionRow as SessionRow).gender ?? null);
        setRegion({
          country: (sessionRow as SessionRow).country ?? null,
          city: (sessionRow as SessionRow).city ?? null,
        });
        setPresenceState(
          presenceRow
            ? {
                nearby: (presenceRow as PresenceRow).nearby_enabled,
                random: (presenceRow as PresenceRow).random_chat_enabled,
              }
            : { nearby: false, random: true }
        );
        setStatus("ready");
      } catch (error) {
        if (cancelled) return;
        setErrorMessage(friendlyError(error, "Could not start your session."));
        setStatus("error");
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  /** Heartbeat: keeps the session fresh for discovery & matching. */
  useEffect(() => {
    if (status !== "ready") return;
    const supabase = getSupabase();
    let failures = 0;

    const beat = async () => {
      const { error } = await supabase.rpc("heartbeat");
      if (error) {
        failures += 1;
        if (failures === 3) {
          toast("Connection lost. Retrying…", "error");
        }
      } else {
        failures = 0;
      }
    };

    void beat();
    const interval = setInterval(() => void beat(), HEARTBEAT_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void beat();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [status, toast]);

  /**
   * Global realtime listeners:
   *  - incoming nearby chat requests (recipient = me)
   *  - answers to my outgoing requests (sender = me)
   *  - new matches from random matchmaking (either side)
   */
  useEffect(() => {
    if (status !== "ready" || !userId || !realtimeAllowed) return;
    const supabase = getSupabase();

    const gotoChat = (matchId: string | null | undefined) => {
      if (!matchId) return;
      router.replace(`/chat/${matchId}`);
    };

    const channel = supabase
      .channel(`app:${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "chat_requests",
          filter: `recipient_id=eq.${userId}`,
        },
        async (payload) => {
          const request = payload.new as ChatRequestRow;
          // While actively in a conversation, don't interrupt with a
          // modal — toast instead and let the bell badge pick it up.
          // (window.location read at event time: usePathname() here
          // would block prerendering of the /chat route.)
          if (window.location.pathname.startsWith("/chat/")) {
            const { data: sender } = await supabase
              .from("sessions")
              .select("nickname")
              .eq("user_id", request.sender_id)
              .maybeSingle();
            toast(
              `${sender?.nickname ?? "Someone"} wants to chat — it's waiting in your request queue.`
            );
            void refreshQueue("keep");
            return;
          }
          void refreshQueue("new");
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "chat_requests",
          filter: `recipient_id=eq.${userId}`,
        },
        (payload) => {
          // Expired / cancelled / resolved elsewhere — resync the queue.
          const request = payload.new as ChatRequestRow;
          if (request.status !== "pending") void refreshQueue("keep");
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "chat_requests",
          filter: `sender_id=eq.${userId}`,
        },
        async (payload) => {
          const request = payload.new as ChatRequestRow;
          if (request.status === "accepted") {
            gotoChat(request.match_id);
            return;
          }
          if (request.status === "declined") {
            const { data: recipient } = await supabase
              .from("sessions")
              .select("nickname")
              .eq("user_id", request.recipient_id)
              .maybeSingle();
            toast(`${recipient?.nickname ?? "They"} declined your request.`);
          } else if (request.status === "expired") {
            toast("No answer in time — your request expired.");
          }
          // "cancelled" stays silent: the sender cancelled it themselves.
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "matches",
          filter: `user_one=eq.${userId}`,
        },
        (payload) => {
          gotoChat((payload.new as MatchRow).id);
          void refreshActiveMatch();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "matches",
          filter: `user_two=eq.${userId}`,
        },
        (payload) => {
          gotoChat((payload.new as MatchRow).id);
          void refreshActiveMatch();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "matches",
          filter: `user_one=eq.${userId}`,
        },
        () => void refreshActiveMatch()
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "matches",
          filter: `user_two=eq.${userId}`,
        },
        () => void refreshActiveMatch()
      )
      .subscribe((channelStatus) => setAppLive(channelStatus === "SUBSCRIBED"));

    return () => {
      setAppLive(false);
      void supabase.removeChannel(channel);
    };
  }, [status, userId, router, toast, refreshQueue, refreshActiveMatch, realtimeAllowed]);

  // Polling backup while the app channel is not live (busy mode for free
  // users, or Realtime unavailable): pick up new chat requests and new
  // conversations so nobody misses an accepted Say Hi or a random match.
  // shortcut: sender-side declined/expired toasts only arrive over Realtime.
  const queueIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    queueIdsRef.current = new Set(queue.map((request) => request.id));
  }, [queue]);
  const knownMatchRef = useRef<string | null>(null);
  useEffect(() => {
    if (activeMatchId) knownMatchRef.current = activeMatchId;
  }, [activeMatchId]);
  useEffect(() => {
    if (status !== "ready" || !userId || appLive) return;
    const supabase = getSupabase();
    let cancelled = false;
    const tick = async () => {
      if (document.hidden) return;
      const [{ data: requests }, { data: match }] = await Promise.all([
        supabase.rpc("list_pending_chat_requests"),
        supabase
          .from("matches")
          .select("id, created_at")
          .eq("status", "active")
          .or(`user_one.eq.${userId},user_two.eq.${userId}`)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (cancelled) return;
      const fresh = ((requests ?? []) as PendingChatRequest[]).some(
        (request) => !queueIdsRef.current.has(request.id)
      );
      if (fresh) {
        void refreshQueue(window.location.pathname.startsWith("/chat/") ? "keep" : "new");
      }
      const row = match as { id: string; created_at: string } | null;
      const matchId = row?.id ?? null;
      if (matchId && matchId !== knownMatchRef.current) {
        knownMatchRef.current = matchId;
        void refreshActiveMatch();
        // Only jump into brand-new chats, like the Realtime path does.
        const isNew = Date.now() - new Date(row!.created_at).getTime() < 60_000;
        if (isNew && window.location.pathname !== `/chat/${matchId}`) {
          router.replace(`/chat/${matchId}`);
        }
      }
    };
    const interval = window.setInterval(() => void tick(), 3_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [status, userId, appLive, refreshQueue, refreshActiveMatch, router]);

  /** First queue load once the session is ready. */
  useEffect(() => {
    if (status !== "ready" || !userId) return;
    const handle = window.setTimeout(() => void refreshQueue("initial"), 0);
    return () => window.clearTimeout(handle);
  }, [status, userId, refreshQueue]);

  /**
   * Requests expire 1 minute after being sent. Refresh right after the
   * soonest expiry so the queue (and modal) never shows a dead request.
   */
  useEffect(() => {
    if (queue.length === 0) return;
    const soonest = Math.min(
      ...queue.map((request) => new Date(request.expires_at).getTime())
    );
    const delay = Math.min(
      Math.max(0, soonest - Date.now()) + 500,
      PASS_CHAT_REQUEST_TTL_MS
    );
    const handle = window.setTimeout(() => void refreshQueue("keep"), delay);
    return () => window.clearTimeout(handle);
  }, [queue, refreshQueue]);

  const completeSetup = useCallback(
    async (
      newNickname: string,
      newRegion?: { country?: string; city?: string },
      gender?: Gender | null
    ) => {
      const supabase = getSupabase();
      const user = await ensureAuthUser(supabase);
      setAccount(accountFromUser(user));
      const { error } = await supabase.rpc("create_session", {
        p_nickname: newNickname,
        p_age_confirmed: true,
        p_country: newRegion?.country?.trim() || null,
        p_city: newRegion?.city?.trim() || null,
        p_gender: gender ?? null,
      });
      if (error) throw new Error(friendlyError(error));

      // Arrived via someone's invite link? Credit them (server ignores
      // invalid codes, self-referrals and accounts older than a day).
      const referral = takeReferral();
      if (referral) {
        // .then() is required: supabase-js only sends the request when awaited.
        void supabase.rpc("claim_referral", { p_code: referral }).then(() => {});
      }

      const { data: sessionRow } = await supabase
        .from("sessions")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();
      const { data: presenceRow } = await supabase
        .from("presence")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();

      setUserId(user.id);
      setNickname((sessionRow as SessionRow | null)?.nickname ?? newNickname);
      setGender((sessionRow as SessionRow | null)?.gender ?? gender ?? null);
      setRegion({
        country: (sessionRow as SessionRow | null)?.country ?? null,
        city: (sessionRow as SessionRow | null)?.city ?? null,
      });
      setPresenceState(
        presenceRow
          ? {
              nearby: (presenceRow as PresenceRow).nearby_enabled,
              random: (presenceRow as PresenceRow).random_chat_enabled,
            }
          : { nearby: false, random: true }
      );
      setStatus("ready");
    },
    []
  );

  const updateNickname = useCallback(
    async (newNickname: string) => {
      const supabase = getSupabase();
      const { error } = await supabase.rpc("update_nickname", {
        p_nickname: newNickname,
      });
      if (error) throw new Error(friendlyError(error));
      setNickname(newNickname);
      toast("Nickname updated.", "success");
    },
    [toast]
  );

  const updateGender = useCallback(async (next: Gender | null) => {
    const { error } = await getSupabase().rpc("set_my_gender", {
      p_gender: next,
    });
    if (error) throw new Error(friendlyError(error));
    setGender(next);
  }, []);

  const setPresence = useCallback(
    async (next: { nearby?: boolean; random?: boolean }) => {
      const previous = presence;
      const target = {
        nearby: next.nearby ?? previous?.nearby ?? false,
        random: next.random ?? previous?.random ?? true,
      };
      setPresenceState(target);
      try {
        const supabase = getSupabase();
        const { error } = await supabase.rpc("set_presence", {
          p_nearby: target.nearby,
          p_random: target.random,
        });
        if (error) throw new Error(friendlyError(error));
        if (next.nearby === false) {
          toast("Location sharing turned off. Your location was removed.");
        }
      } catch (error) {
        toast(friendlyError(error), "error");
        // revert optimistic update
        if (previous) setPresenceState(previous);
      }
    },
    [presence, toast]
  );

  const signOut = useCallback(async () => {
    const supabase = getSupabase();
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) throw new Error(friendlyError(error, "Could not sign out."));
    // Full reload clears realtime channels, queues and cached identity, then
    // starts a fresh anonymous free-chat session on the landing page.
    window.location.replace("/");
  }, []);

  const respondToQueue = useCallback(
    async (accept: boolean) => {
      if (!currentRequest || responding) return;
      setResponding(true);
      setQueueError(null);
      try {
        const supabase = getSupabase();
        const { data, error } = await supabase.rpc("respond_chat_request", {
          p_request_id: currentRequest.id,
          p_accept: accept,
        });
        if (error) throw new Error(friendlyError(error));
        if (accept && data) {
          setQueueOpen(false);
          router.replace(`/chat/${data as string}`);
        } else {
          toast("Request declined.");
        }
      } catch (error) {
        // e.g. "already in a conversation" — the request stays queued.
        const message = friendlyError(error);
        setQueueError(message);
        toast(message, "error");
      } finally {
        setResponding(false);
        await refreshQueue("keep");
      }
    },
    [currentRequest, responding, refreshQueue, router, toast]
  );

  /** Cycle through the queue (wraps around). */
  const stepQueue = useCallback(
    (direction: 1 | -1) => {
      setQueueError(null);
      setQueueIndex((current) =>
        queue.length <= 1 ? current : (current + direction + queue.length) % queue.length
      );
    },
    [queue.length]
  );

  return (
    <AppStateContext.Provider
      value={{
        status,
        userId,
        nickname,
        gender,
        region,
        isAnonymous: account.isAnonymous,
        accountEmail: account.email,
        accountEmailPending: account.pendingEmail,
        errorMessage,
        presence,
        activeMatch,
        pass,
        refreshPass,
        realtimeAllowed,
        activateDevPass,
        setCosmetics,
        refreshActiveMatch,
        completeSetup,
        updateNickname,
        updateGender,
        setPresence,
        signOut,
        retry,
        toast,
      }}
    >
      {children}

      {/* Floating bell: re-opens the queue after it was dismissed.
          The arrow jumps straight to the next queued request. */}
      {queue.length > 0 && !queueOpen && (
        <div className="fixed left-1/2 top-[72px] z-[1300] flex -translate-x-1/2 items-stretch overflow-hidden rounded-full border-2 border-ink bg-butter shadow-pop transition-all hover:-translate-y-0.5">
          <button
            type="button"
            onClick={() => {
              setQueueError(null);
              setQueueOpen(true);
            }}
            className="flex items-center gap-2 py-2 pl-4 pr-2.5 text-xs font-bold text-ink"
            aria-label={`Open chat request queue (${queue.length} waiting)`}
          >
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-coral opacity-70 motion-reduce:hidden" />
              <span className="relative inline-flex h-2 w-2 rounded-full border border-ink bg-coral" />
            </span>
            <BellRing size={15} />
            {queue.length} {queue.length === 1 ? "request" : "requests"} waiting
          </button>
          <span aria-hidden="true" className="my-1.5 w-0.5 rounded-full bg-ink/15" />
          <button
            type="button"
            onClick={() => {
              setQueueError(null);
              setQueueIndex((current) => (current + 1) % queue.length);
              setQueueOpen(true);
            }}
            className="flex items-center pl-1.5 pr-3 text-ink transition-colors hover:bg-butter/70"
            aria-label="Show the next request"
            title="Next request"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}

      <Modal
        open={queueOpen && currentRequest !== null}
        onClose={() => {
          setQueueOpen(false);
          setQueueError(null);
        }}
        title={queue.length > 1 ? `Chat requests · ${queueIndex + 1} of ${queue.length}` : "Chat request"}
      >
        {currentRequest && (
          <div className="flex flex-col gap-4">
            {queue.length > 1 && (
              <div className="flex items-center justify-between rounded-xl border-2 border-ink/10 bg-cream px-1.5 py-1">
                <button
                  type="button"
                  onClick={() => stepQueue(-1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft transition-colors hover:bg-butter/60 hover:text-ink active:scale-90"
                  aria-label="Previous request"
                >
                  <ChevronLeft size={17} />
                </button>
                <span className="text-xs font-bold text-ink-soft">
                  {queueIndex + 1} of {queue.length} in queue
                </span>
                <button
                  type="button"
                  onClick={() => stepQueue(1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft transition-colors hover:bg-butter/60 hover:text-ink active:scale-90"
                  aria-label="Next request"
                >
                  <ChevronRight size={17} />
                </button>
              </div>
            )}

            <div className="flex items-center gap-3">
              <Avatar
                nickname={currentRequest.nickname}
                seed={currentRequest.sender_id}
                frame={currentRequest.avatar_frame ?? "none"}
                size="md"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-ink">
                    {currentRequest.nickname}
                  </span>
                  {currentRequest.has_pass && <PassBadge />}
                </div>
                <p className="text-sm leading-relaxed text-ink-soft">
                  wants to chat with you.
                </p>
                <PersonRegion
                  region={currentRequest}
                  coords={
                    typeof currentRequest.lat === "number" &&
                    typeof currentRequest.lng === "number"
                      ? { lat: currentRequest.lat, lng: currentRequest.lng }
                      : null
                  }
                  className="mt-0.5 block text-xs font-semibold text-ink-soft/80"
                />
                <p className="mt-0.5 text-xs text-ink-soft/80">
                  Goes away if unanswered within{" "}
                  {currentRequest.has_pass ? "5 minutes" : "1 minute"}.
                </p>
              </div>
            </div>

            {queueError && (
              <p className="rounded-xl border-2 border-red-500 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
                {queueError}
              </p>
            )}
            {queueError &&
              activeMatch &&
              /already in a conversation/i.test(queueError) && (
                <Button
                  className="w-full"
                  onClick={() => {
                    setQueueOpen(false);
                    setQueueError(null);
                    router.push(`/chat/${activeMatch.id}`);
                  }}
                >
                  Go to your active chat
                </Button>
              )}

            <div className="flex gap-2.5">
              <Button
                className="flex-1"
                loading={responding}
                onClick={() => void respondToQueue(true)}
              >
                Accept
              </Button>
              <Button
                variant="secondary"
                className="flex-1"
                disabled={responding}
                onClick={() => void respondToQueue(false)}
              >
                Decline
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Toasts toasts={toasts} />
    </AppStateContext.Provider>
  );
}
