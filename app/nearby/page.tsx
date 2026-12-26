"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import {
  ArrowLeft,
  Crosshair,
  Globe2,
  Hand,
  LocateFixed,
  MapPin,
  MapPinOff,
  MessageCircle,
  Radar,
  RefreshCw,
  Shuffle,
  X,
} from "lucide-react";
import { useAppState } from "@/components/providers";
import { Avatar } from "@/components/avatar";
import { PassBadge } from "@/components/pass-badge";
import { PersonRegion } from "@/components/person-region";
import { useGeolocation } from "@/hooks/use-geolocation";
import { getSupabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";
import { formatDistance } from "@/lib/format";
import {
  CHAT_REQUEST_TTL_MS,
  NEARBY_AUTO_RANDOM_MS,
  NEARBY_POLL_INTERVAL_MS,
  NEARBY_REFRESH_DEBOUNCE_MS,
  PASS_CHAT_REQUEST_TTL_MS,
} from "@/lib/constants";
import {
  FREE_RADII,
  PASS_RADII,
  type ChatRequestRow,
  type JoinQueueResult,
  type NearbyUser,
} from "@/lib/types";
import { HOP_REGIONS, type HopRegion } from "@/lib/region-hop";
import {
  Button,
  ErrorState,
  Modal,
  Spinner,
  StatusDot,
} from "@/components/ui";
import { InviteFriends } from "@/components/invite-friends";

const NearbyMap = dynamic(() => import("@/components/nearby-map"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center bg-cream">
      <Spinner label="Loading map…" />
    </div>
  ),
});

function isIOSDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

export default function NearbyPage() {
  const {
    status,
    userId,
    errorMessage,
    retry,
    presence,
    setPresence,
    toast,
    activeMatch,
    pass,
    realtimeAllowed,
  } = useAppState();
  const router = useRouter();
  const geo = useGeolocation();
  const passActive = pass?.active === true;
  const radii: readonly number[] = passActive ? PASS_RADII : FREE_RADII;

  const [radius, setRadius] = useState<number>(FREE_RADII[FREE_RADII.length - 1]);
  const [hop, setHop] = useState<HopRegion | null>(null);
  const [hopOpen, setHopOpen] = useState(false);
  // Where the map is pointed right now, for "Hop to this spot".
  const [viewCenter, setViewCenter] = useState<{ lat: number; lng: number } | null>(null);
  // State may still hold a pass-only choice after expiry; derive the
  // active values so free users always fall back cleanly.
  const activeRadius = passActive
    ? radius
    : Math.min(radius, FREE_RADII[FREE_RADII.length - 1]);
  const activeHop = passActive ? hop : null;
  const [users, setUsers] = useState<NearbyUser[]>([]);
  const [listStatus, setListStatus] = useState<"loading" | "ready" | "error">(
    "loading"
  );
  const [listError, setListError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Outgoing Say Hi requests I'm waiting on, keyed by recipient id.
  // Requests expire 1 minute after being sent if nobody answers.
  const [waiting, setWaiting] = useState<Record<string, ChatRequestRow>>({});
  const [sendingTo, setSendingTo] = useState<string | null>(null);
  const [cancellingTo, setCancellingTo] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<{
    recipientId: string;
    message: string;
  } | null>(null);
  const [recenterKey, setRecenterKey] = useState(0);

  const selected = selectedId
    ? users.find((u) => u.user_id === selectedId) ?? null
    : null;

  // A Region hop (Weekly Pass) overrides the map/query centre without
  // touching the stored GPS location. Without a hop, use real coords.
  const mapCenter = activeHop
    ? { lat: activeHop.lat, lng: activeHop.lng }
    : geo.coords;
  const centerLat = mapCenter?.lat ?? null;
  const centerLng = mapCenter?.lng ?? null;

  // Refs so stable callbacks (polling, realtime) can read the
  // latest values. Kept in sync from effects, never during render.
  const centerRef = useRef<{ lat: number; lng: number } | null>(null);
  const radiusRef = useRef(activeRadius);
  const presenceRef = useRef(presence);
  const setPresenceRef = useRef(setPresence);
  useEffect(() => {
    centerRef.current =
      centerLat !== null && centerLng !== null
        ? { lat: centerLat, lng: centerLng }
        : null;
  }, [centerLat, centerLng]);
  useEffect(() => {
    radiusRef.current = activeRadius;
  }, [activeRadius]);
  useEffect(() => {
    presenceRef.current = presence;
  }, [presence]);
  useEffect(() => {
    setPresenceRef.current = setPresence;
  }, [setPresence]);

  useEffect(() => {
    if (status === "needs-setup") router.replace("/");
  }, [status, router]);

  // Ask for geolocation once when the screen opens. On iOS, Safari only
  // shows the permission prompt from a user tap, so auto-request there
  // only when permission was already granted (no prompt needed).
  useEffect(() => {
    if (!isIOSDevice()) {
      geo.request();
      return;
    }
    navigator.permissions
      ?.query({ name: "geolocation" })
      .then((status) => {
        if (status.state === "granted") geo.request();
      })
      .catch(() => {}); // older Safari: keep the tap-to-enable button
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchNearby = useCallback(async (showScanning = false) => {
    const coords = centerRef.current;
    if (!coords) return;
    if (showScanning) setScanning(true);
    try {
      const supabase = getSupabase();
      const { data, error } = await supabase.rpc("nearby_users", {
        p_lat: coords.lat,
        p_lng: coords.lng,
        p_radius_m: radiusRef.current,
      });
      if (error) throw new Error(friendlyError(error));
      const seen = new Set<string>();
      // Defensive de-dupe: the same person must never render twice.
      const list = ((data ?? []) as NearbyUser[]).filter((user) => {
        if (seen.has(user.user_id)) return false;
        seen.add(user.user_id);
        return true;
      });
      setUsers(list);
      setListError(null);
      setListStatus("ready");
      setSelectedId((current) =>
        current && !list.some((u) => u.user_id === current) ? null : current
      );
    } catch (error) {
      setListError(friendlyError(error));
      setListStatus("error");
    } finally {
      if (showScanning) setScanning(false);
    }
  }, []);

  /**
   * Restores the "waiting for reply" state from the server (RLS only
   * returns requests I sent). Also drops anything that expired while
   * the page was closed.
   */
  const loadOutgoing = useCallback(async () => {
    if (!userId) return;
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("chat_requests")
      .select("*")
      .eq("sender_id", userId)
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString());
    if (error) return;
    const next: Record<string, ChatRequestRow> = {};
    for (const row of (data ?? []) as ChatRequestRow[]) {
      next[row.recipient_id] = row;
    }
    setWaiting(next);
  }, [userId]);

  useEffect(() => {
    if (status !== "ready" || !userId) return;
    const handle = window.setTimeout(() => void loadOutgoing(), 0);
    return () => window.clearTimeout(handle);
  }, [status, userId, loadOutgoing]);

  // Client-side expiry: refresh right after the soonest request dies so
  // the waiting UI never outlives the request itself.
  useEffect(() => {
    const rows = Object.values(waiting);
    if (rows.length === 0) return;
    const soonest = Math.min(
      ...rows.map((row) => new Date(row.expires_at).getTime())
    );
    const delay = Math.min(
      Math.max(0, soonest - Date.now()) + 500,
      PASS_CHAT_REQUEST_TTL_MS
    );
    const handle = window.setTimeout(() => void loadOutgoing(), delay);
    return () => window.clearTimeout(handle);
  }, [waiting, loadOutgoing]);

  // Once we have coordinates: make sure visibility is on, store the
  // location server-side, and load the nearby list.
  useEffect(() => {
    if (status !== "ready" || !geo.coords) return;
    let cancelled = false;

    const run = async () => {
      const supabase = getSupabase();
      if (presenceRef.current && !presenceRef.current.nearby) {
        await setPresence({ nearby: true });
        if (!cancelled) {
          toast(
            "You're visible to people nearby now. By using this app you accept providing your approximate location while you use it."
          );
        }
      }
      const { error } = await supabase.rpc("update_location", {
        p_lat: geo.coords!.lat,
        p_lng: geo.coords!.lng,
      });
      if (error && !cancelled) {
        toast(friendlyError(error), "error");
      }
      if (!cancelled) await fetchNearby(true);
    };

    void run();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, geo.coords]);

  // Region hop (Weekly Pass): browse the chosen city's map without GPS.
  // Enable nearby presence so Say Hi still works; the real stored
  // location is never changed by a hop.
  useEffect(() => {
    if (status !== "ready" || !activeHop) return;
    if (presenceRef.current && !presenceRef.current.nearby) {
      void setPresenceRef.current({ nearby: true });
    }
  }, [status, activeHop]);

  // Re-run discovery when the view centre or radius changes.
  useEffect(() => {
    if (status !== "ready" || centerLat === null || centerLng === null) return;
    const handle = window.setTimeout(() => void fetchNearby(true), 0);
    return () => window.clearTimeout(handle);
  }, [status, centerLat, centerLng, activeRadius, fetchNearby]);

  // Realtime availability updates (RLS only delivers rows the user
  // is allowed to see) + a 30 s safety poll.
  useEffect(() => {
    if (status !== "ready" || !userId || centerLat === null || centerLng === null) {
      return;
    }
    const supabase = getSupabase();
    let debounce: ReturnType<typeof setTimeout> | undefined;

    const scheduleRefresh = () => {
      clearTimeout(debounce);
      debounce = setTimeout(
        () => void fetchNearby(),
        NEARBY_REFRESH_DEBOUNCE_MS
      );
    };

    // Busy mode (free users): no live channel; the timer below still refreshes.
    const channel = !realtimeAllowed ? null : supabase
      .channel(`nearby:${userId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "presence" },
        scheduleRefresh
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "chat_requests",
          filter: `sender_id=eq.${userId}`,
        },
        (payload) => {
          const row = payload.new as ChatRequestRow;
          if (!row) return;
          if (row.status === "pending") {
            setWaiting((current) =>
              current[row.recipient_id]?.id === row.id
                ? current
                : { ...current, [row.recipient_id]: row }
            );
          } else {
            // accepted / declined / expired / cancelled — stop waiting
            setWaiting((current) => {
              const existing = current[row.recipient_id];
              if (!existing || existing.id !== row.id) return current;
              const next = { ...current };
              delete next[row.recipient_id];
              return next;
            });
          }
        }
      )
      .subscribe();

    const poll = setInterval(() => {
      if (document.visibilityState === "visible") void fetchNearby();
    }, NEARBY_POLL_INTERVAL_MS);

    return () => {
      clearTimeout(debounce);
      clearInterval(poll);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [status, userId, centerLat, centerLng, fetchNearby, realtimeAllowed]);

  const sendHi = async (user: NearbyUser) => {
    if (sendingTo) return;
    setSendingTo(user.user_id);
    setRequestError(null);
    try {
      const supabase = getSupabase();
      const { data, error } = await supabase.rpc("send_chat_request", {
        p_recipient_id: user.user_id,
      });
      if (error) throw new Error(friendlyError(error));
      const now = Date.now();
      const ttl = passActive ? PASS_CHAT_REQUEST_TTL_MS : CHAT_REQUEST_TTL_MS;
      setWaiting((current) => ({
        ...current,
        [user.user_id]: {
          id: (data as string | null) ?? "",
          sender_id: userId ?? "",
          recipient_id: user.user_id,
          status: "pending",
          match_id: null,
          created_at: new Date(now).toISOString(),
          expires_at: new Date(now + ttl).toISOString(),
        },
      }));
    } catch (error) {
      setRequestError({
        recipientId: user.user_id,
        message: friendlyError(error),
      });
    } finally {
      setSendingTo(null);
    }
  };

  /** Withdraw a request while still waiting ("Never mind"). */
  const cancelWait = async (user: NearbyUser) => {
    const row = waiting[user.user_id];
    if (!row?.id || cancellingTo) return;
    setCancellingTo(user.user_id);
    const clear = () =>
      setWaiting((current) => {
        const next = { ...current };
        delete next[user.user_id];
        return next;
      });
    try {
      const supabase = getSupabase();
      const { error } = await supabase.rpc("cancel_chat_request", {
        p_request_id: row.id,
      });
      if (error) throw new Error(friendlyError(error));
      clear();
    } catch (error) {
      const message = friendlyError(error);
      if (/no longer pending/i.test(message)) {
        clear();
      } else {
        toast(message, "error");
      }
    } finally {
      setCancellingTo(null);
    }
  };

  const clearSelection = useCallback(() => setSelectedId(null), []);

  // When nobody is in range, show how many are online anywhere as a nudge to Random.
  const isQuiet = listStatus === "ready" && users.length === 0;
  const [onlineElsewhere, setOnlineElsewhere] = useState(0);
  useEffect(() => {
    if (!isQuiet) return;
    let cancelled = false;
    void getSupabase()
      .rpc("online_users")
      .then(({ data, error }) => {
        if (!error && !cancelled) {
          setOnlineElsewhere((data as { total?: number } | null)?.total ?? 0);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isQuiet]);

  // Nobody nearby is free for 10 s: also wait in the Random Chat queue. A match
  // made by the other side is routed to the chat by the app-wide listener in
  // providers. Not while a Say Hi is pending: a random match would expire it.
  // shortcut: the queue entry lasts 10 min (same as /random), upgrade if people idle longer.
  // "Stop" on the status line: no auto random search for the rest of this visit.
  const [randomStopped, setRandomStopped] = useState(false);
  const autoRandom =
    !randomStopped &&
    listStatus === "ready" &&
    !users.some((u) => u.available) &&
    !activeMatch &&
    Object.keys(waiting).length === 0;
  const [randomQueued, setRandomQueued] = useState(false);
  useEffect(() => {
    if (!autoRandom) return;
    let cancelled = false;
    let queued = false;
    const leave = () =>
      void getSupabase()
        .rpc("cancel_random_queue")
        .then(() => undefined, () => undefined);
    const timer = window.setTimeout(async () => {
      const { data, error } = await getSupabase().rpc("join_random_queue");
      if (error) return; // e.g. a chat just started; stay on the map
      const result = data as JoinQueueResult;
      if (result.matched && result.match_id) {
        if (!cancelled) router.push(`/chat/${result.match_id}`);
        return;
      }
      queued = true;
      if (cancelled) leave();
      else setRandomQueued(true);
    }, NEARBY_AUTO_RANDOM_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setRandomQueued(false);
      if (queued) leave();
    };
  }, [autoRandom, router]);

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
          title="Can't load Nearby"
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

  const locationBlocked =
    geo.status === "denied" || geo.status === "unavailable" || geo.status === "error";
  // Show the enable-location card before the first request as well
  // (iOS waits for an explicit tap, so status stays "idle").
  const needsLocationPrompt = locationBlocked || geo.status === "idle";

  const radiusIndex = radii.indexOf(activeRadius);
  const nextRadius =
    radiusIndex >= 0 && radiusIndex < radii.length - 1
      ? radii[radiusIndex + 1]
      : null;
  const showMap =
    centerLat !== null &&
    centerLng !== null &&
    (!needsLocationPrompt || activeHop !== null);

  const busy = listStatus === "loading" || scanning;
  const isUnavailable = geo.status === "unavailable";
  const promptTitle =
    geo.status === "idle"
      ? "See who's nearby"
      : geo.status === "denied"
        ? "Location is off"
        : isUnavailable
          ? "Location isn't available"
          : "Can't find you";
  const promptMessage =
    geo.status === "idle"
      ? "Turn on location to see who's around you. Others only ever see your approximate area."
      : geo.errorMessage ??
        "Turn on location to see who's nearby. Others only ever see your approximate area.";

  return (
    <main className="relative flex flex-1 flex-col overflow-hidden">
      {/* The map (obfuscated markers only) */}
      {showMap && mapCenter && (
        <div className="absolute inset-0">
          <NearbyMap
            center={mapCenter}
            radius={activeRadius}
            users={users}
            selectedId={selected?.user_id ?? null}
            hideMe={activeHop !== null}
            onSelect={(user) => setSelectedId(user.user_id)}
            onDeselect={clearSelection}
            recenterKey={recenterKey}
            onViewChange={setViewCenter}
          />
        </div>
      )}

      {/* Location permission / enable prompt */}
      {needsLocationPrompt && !activeHop && (
        <div className="relative flex flex-1 items-center justify-center px-6 py-10">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 top-6 h-56 w-56 rounded-full bg-butter/60 blur-2xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -left-20 bottom-6 h-56 w-56 rounded-full bg-lilac/45 blur-2xl"
          />
          <div className="relative w-full max-w-sm rounded-3xl border-2 border-ink bg-paper p-6 text-center shadow-pop">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border-2 border-ink bg-sky text-ink shadow-lift">
              <LocateFixed size={24} />
            </span>
            <h1 className="mt-4 font-display text-2xl font-extrabold tracking-tight text-ink">
              {promptTitle}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
              {promptMessage}
            </p>

            {geo.status === "denied" && (
              <p className="mt-3 rounded-xl border-2 border-dashed border-ink/20 bg-cream px-3 py-2 text-left text-xs leading-relaxed text-ink-soft">
                {isIOSDevice() ? (
                  <>
                    On iPhone: tap the{" "}
                    <span className="font-semibold text-ink">aA</span> or menu
                    button in the address bar →{" "}
                    <span className="font-semibold text-ink">
                      Website Settings → Location → Allow
                    </span>
                    , then reload. Also check Settings → Privacy &amp; Security
                    → Location Services → Safari Websites.
                  </>
                ) : (
                  <>
                    Blocked before? Tap the{" "}
                    <span className="font-semibold text-ink">lock icon</span>{" "}
                    next to the address bar, allow{" "}
                    <span className="font-semibold text-ink">Location</span>,
                    then tap Enable location.
                  </>
                )}
              </p>
            )}

            {geo.status === "error" && (
              <p className="mt-3 rounded-xl border-2 border-dashed border-ink/20 bg-cream px-3 py-2 text-left text-xs leading-relaxed text-ink-soft">
                Make sure Location Services are turned on for your device and
                browser, then tap Enable location.
              </p>
            )}

            <div className="mt-5 flex flex-col gap-2.5">
              {!isUnavailable && (
                <Button
                  className="h-13 w-full text-base"
                  onClick={geo.request}
                >
                  <LocateFixed size={18} />
                  Enable location
                </Button>
              )}
              <Button
                variant={isUnavailable ? "primary" : "secondary"}
                className={isUnavailable ? "h-13 w-full text-base" : "w-full"}
                onClick={() => router.push("/random")}
              >
                Use Random Chat instead
              </Button>
              {passActive && (
                <Button
                  variant="secondary"
                  className="w-full"
                  onClick={() => setHopOpen(true)}
                >
                  <Globe2 size={16} />
                  Region hop with Weekly Pass
                </Button>
              )}
              <Button variant="ghost" className="w-full" onClick={() => router.push("/home")}>
                Back to home
              </Button>
            </div>
          </div>
        </div>
      )}

      {geo.status === "requesting" && !activeHop && (
        <div className="flex flex-1 items-center justify-center">
          <Spinner label="Finding your location…" />
        </div>
      )}

      {/* Thin scan line while a search is in flight */}
      {showMap && busy && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-[1300] h-1 overflow-hidden bg-coral/20">
          <div className="animate-scan-line h-full w-1/4 bg-coral" />
        </div>
      )}

      {/* Top bar */}
      {showMap && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-[1200] flex flex-wrap items-start gap-2 p-3">
          <div className="pointer-events-auto flex items-center gap-0.5 rounded-2xl border-2 border-ink bg-paper/95 p-1 shadow-sticker backdrop-blur">
            <button
              onClick={() => router.push("/home")}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-ink-soft transition-all hover:bg-butter/60 hover:text-ink active:scale-90"
              aria-label="Back to home"
            >
              <ArrowLeft size={16} />
            </button>
            <div className="mx-0.5 h-5 w-0.5 rounded-full bg-ink/10" />
            {radii.map((r) => (
              <button
                key={r}
                onClick={() => setRadius(r)}
                aria-pressed={activeRadius === r}
                className={
                  "h-9 whitespace-nowrap rounded-xl px-2 text-[11px] font-bold transition-all active:scale-95 sm:px-2.5 sm:text-xs " +
                  (activeRadius === r
                    ? "bg-ink text-cream"
                    : "text-ink-soft hover:bg-butter/50 hover:text-ink")
                }
              >
                {r / 1000} km
              </button>
            ))}
          </div>

          <div className="pointer-events-auto ml-auto flex items-center gap-0.5 rounded-2xl border-2 border-ink bg-paper/95 p-1 shadow-sticker backdrop-blur">
            {passActive && (
              <button
                type="button"
                onClick={() => setHopOpen(true)}
                className={
                  "flex h-9 items-center gap-1 rounded-xl px-2 text-[11px] font-bold transition-all active:scale-90 " +
                  (activeHop
                    ? "bg-sky text-ink"
                    : "text-ink-soft hover:bg-butter/60 hover:text-ink")
                }
                aria-label={
                  activeHop
                    ? `Viewing ${activeHop.label}. Change region`
                    : "Region hop with Weekly Pass"
                }
                title={
                  activeHop
                    ? `Viewing ${activeHop.label} · change region`
                    : "Region hop (Weekly Pass)"
                }
              >
                <Globe2 size={16} />
                <span className="max-w-[72px] truncate">
                  {activeHop ? activeHop.label : "Hop"}
                </span>
              </button>
            )}
            {activeMatch && (
              <button
                onClick={() => router.push(`/chat/${activeMatch.id}`)}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-coral/25 text-ink transition-all hover:bg-coral/45 active:scale-90"
                aria-label="Return to active chat"
                title={`Return to chat with ${activeMatch.partnerNickname}`}
              >
                <MessageCircle size={16} />
              </button>
            )}
            <button
              onClick={() => void fetchNearby(true)}
              disabled={busy}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-ink-soft transition-all hover:bg-butter/60 hover:text-ink active:scale-90 disabled:opacity-50"
              aria-label="Refresh nearby list"
              title="Refresh"
            >
              <RefreshCw size={16} className={busy ? "animate-spin" : ""} />
            </button>
            <button
              onClick={() => setRecenterKey((k) => k + 1)}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-ink-soft transition-all hover:bg-butter/60 hover:text-ink active:scale-90"
              aria-label="Recenter map"
              title="Recenter on me"
            >
              <Crosshair size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Bottom status / people strip */}
      {showMap && !selected && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1200] p-3">
          <div className={`pointer-events-auto mx-auto max-w-lg overflow-hidden rounded-3xl border-2 border-ink bg-paper/95 shadow-pop backdrop-blur ${isQuiet ? "sm:max-w-md" : ""}`}>
            <div
              aria-hidden="true"
              className="h-1.5 w-full bg-gradient-to-r from-butter via-coral/50 to-lilac"
            />
            {randomQueued && (
              <div className="flex items-center gap-2 border-b-2 border-dashed border-ink/10 px-4 py-2 text-xs font-bold text-ink">
                <Shuffle size={14} className="shrink-0 text-coral" />
                <span role="status" className="flex-1">
                  Nobody free nearby, so we&apos;re also looking for a Random Chat match…
                </span>
                <button
                  type="button"
                  onClick={() => setRandomStopped(true)}
                  className="shrink-0 rounded-lg border-2 border-ink bg-paper px-2 py-1 text-[11px] font-bold text-ink transition-all hover:bg-butter/60 active:scale-95"
                >
                  Stop
                </button>
              </div>
            )}
            {listStatus === "loading" && users.length === 0 ? (
              <div className="flex items-center gap-3 px-4 py-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-butter text-ink shadow-lift">
                  <Radar
                    size={18}
                    className="animate-spin [animation-duration:2.8s]"
                  />
                </span>
                <div>
                  <p className="font-display text-base font-bold text-ink">
                    Scanning within {activeRadius / 1000} km…
                  </p>
                  <p className="mt-0.5 text-xs text-ink-soft">
                    {activeHop
                      ? `Looking for people in ${activeHop.label}`
                      : "Looking for people around you"}
                  </p>
                </div>
              </div>
            ) : listStatus === "error" ? (
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <p className="text-sm font-medium text-red-600">
                  {listError ?? "Could not load nearby people."}
                </p>
                <Button
                  variant="secondary"
                  className="h-9 shrink-0 px-3 text-xs"
                  onClick={() => void fetchNearby(true)}
                >
                  Retry
                </Button>
              </div>
            ) : users.length > 0 ? (
              <div className="px-4 pb-4 pt-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="live-dot" />
                    <p className="text-sm text-ink-soft">
                      <span className="font-bold text-ink">
                        {users.length} {users.length === 1 ? "person" : "people"}
                      </span>{" "}
                      {activeHop ? `in ${activeHop.label}` : "around you"}
                    </p>
                  </div>
                  <span className="rounded-lg border-2 border-ink bg-butter px-2 py-0.5 text-[11px] font-bold text-ink shadow-lift">
                    within {activeRadius / 1000} km
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-ink-soft/80">
                  {activeHop
                    ? `Region hop · viewing ${activeHop.country ? `${activeHop.label}, ${activeHop.country}` : activeHop.label} · positions are approximate`
                    : "Live · positions are approximate"}
                </p>
                <div className="-mx-1 mt-3 flex gap-2.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {users.map((user) => (
                    <button
                      key={user.user_id}
                      onClick={() => setSelectedId(user.user_id)}
                      className={
                        "flex min-w-[148px] max-w-[190px] flex-1 items-center gap-2.5 rounded-2xl border-2 border-ink px-2.5 py-2 text-left shadow-lift transition-all hover:-translate-y-0.5 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none " +
                        (user.has_pass
                          ? "bg-butter/35 hover:bg-butter/55"
                          : "bg-white hover:bg-butter/40")
                      }
                    >
                      <Avatar
                        nickname={user.nickname}
                        seed={user.user_id}
                        frame={user.avatar_frame ?? "none"}
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1">
                          <StatusDot online={user.available} busy={!user.available} />
                          <span className="truncate text-sm font-bold text-ink">
                            {user.nickname}
                          </span>
                          {user.has_pass && <PassBadge />}
                        </span>
                        <span className="block truncate text-xs font-medium text-ink-soft">
                          {waiting[user.user_id]
                            ? "Waiting for reply…"
                            : `${user.available ? "" : "Busy · "}~${formatDistance(user.distance_m)}`}
                          <PersonRegion
                            region={user}
                            coords={user}
                            className="ml-1.5 before:mr-1 before:text-ink-soft/50 before:content-['·']"
                          />
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
                <div className="mt-3 flex items-center gap-2 border-t-2 border-dashed border-ink/10 pt-3">
                  <span className="hidden flex-1 text-[11px] leading-snug text-ink-soft/80 sm:block">
                    No one nearby catches your eye?
                  </span>
                  <Button
                    variant="secondary"
                    className="h-9 flex-1 px-3 text-xs sm:flex-none"
                    onClick={() => router.push("/random")}
                  >
                    <Shuffle size={14} />
                    Start Random Chat
                  </Button>
                </div>
              </div>
            ) : (
              <div className="px-4 pb-3 pt-3.5">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-butter text-ink shadow-lift">
                    <MapPinOff size={16} />
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-base font-bold leading-tight text-ink">
                      Quiet within {activeRadius / 1000} km
                    </p>
                    <p className="mt-0.5 text-pretty text-xs leading-snug text-ink-soft">
                      {onlineElsewhere > 0 ? (
                        <>
                          <span className="font-bold text-ink">
                            {onlineElsewhere} {onlineElsewhere === 1 ? "person is" : "people are"} online
                          </span>{" "}
                          elsewhere. Random Chat can match you now.
                        </>
                      ) : nextRadius ? (
                        "No one is broadcasting nearby yet."
                      ) : (
                        "No one is broadcasting nearby yet. Check back in a bit."
                      )}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex gap-2">
                  {nextRadius && (
                    <Button
                      variant="secondary"
                      className="h-10 min-w-0 flex-1 px-2 text-xs"
                      onClick={() => setRadius(nextRadius)}
                    >
                      Widen to {nextRadius / 1000} km
                    </Button>
                  )}
                  <Button
                    className="h-10 min-w-0 flex-1 px-2 text-xs"
                    onClick={() => router.push("/random")}
                  >
                    <Shuffle size={14} />
                    Random Chat
                  </Button>
                </div>
                <InviteFriends className="mt-2.5" />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Selected user bottom sheet */}
      {selected && (
        <div
          key={selected.user_id}
          className="animate-sheet-up absolute inset-x-0 bottom-0 z-[1200] p-3"
        >
          <div className="mx-auto max-w-lg rounded-3xl border-2 border-ink bg-paper p-4 shadow-pop">
            <div className="flex items-start gap-3">
              <Avatar
                nickname={selected.nickname}
                seed={selected.user_id}
                size="md"
                frame={selected.avatar_frame ?? "none"}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="truncate font-display text-xl font-extrabold tracking-tight text-ink">
                    {selected.nickname}
                  </h2>
                  {selected.has_pass && <PassBadge />}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-soft">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <StatusDot
                      online={
                        selected.available ||
                        selected.user_id === activeMatch?.partnerId
                      }
                      busy={
                        !selected.available &&
                        selected.user_id !== activeMatch?.partnerId
                      }
                    />
                    {selected.user_id === activeMatch?.partnerId
                      ? "In a chat with you"
                      : selected.available
                        ? "Available now"
                        : "In a chat"}
                  </span>
                  <span className="text-ink/20">·</span>
                  <span className="font-medium">
                    ~{formatDistance(selected.distance_m)} away
                  </span>
                  <span className="text-ink/20">·</span>
                  <PersonRegion
                    region={selected}
                    coords={selected}
                    className="font-medium"
                  />
                </div>
              </div>
              <button
                onClick={() => setSelectedId(null)}
                className="rounded-lg p-1.5 text-ink-soft transition-colors hover:bg-ink/5 hover:text-ink"
                aria-label="Close"
              >
                <X size={17} />
              </button>
            </div>

            {!selected.available &&
              !waiting[selected.user_id] &&
              selected.user_id !== activeMatch?.partnerId && (
                <p className="mt-2.5 rounded-xl border-2 border-dashed border-ink/20 bg-butter/30 px-3 py-2 text-xs leading-relaxed text-ink-soft">
                  You can still say hi. It waits{" "}
                  {passActive ? "5 minutes" : "1 minute"} for a reply.
                </p>
              )}
            {selected.user_id === activeMatch?.partnerId && (
              <p className="mt-2.5 rounded-xl border-2 border-dashed border-ink/20 bg-mint/25 px-3 py-2 text-xs leading-relaxed text-ink-soft">
                You&apos;re already in a chat together — jump back in.
              </p>
            )}

            <div className="mt-4">
              {selected.user_id === activeMatch?.partnerId ? (
                <Button
                  className="h-12 w-full text-base"
                  onClick={() => router.push(`/chat/${activeMatch.id}`)}
                >
                  <MessageCircle size={18} />
                  Return to chat
                </Button>
              ) : waiting[selected.user_id] ? (
                <div className="rounded-2xl border-2 border-ink bg-butter/35 px-4 py-3">
                  <div className="flex items-center justify-center gap-2 text-sm font-medium text-ink">
                    <Spinnerless />
                    <span>
                      Waiting for{" "}
                      <span className="font-bold">{selected.nickname}</span>…
                    </span>
                  </div>
                  <div className="mx-auto mt-3 h-1.5 w-44 overflow-hidden rounded-full border border-ink/20 bg-white">
                    <div
                      key={
                        waiting[selected.user_id].id ||
                        waiting[selected.user_id].expires_at
                      }
                      className="animate-timer h-full rounded-full bg-coral"
                      style={{
                        animationDuration: passActive ? "300s" : "60s",
                      }}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-ink-soft">
                    <span>
                      Goes away after {passActive ? "5 minutes" : "1 minute"}
                    </span>
                    <button
                      type="button"
                      className="font-bold text-ink underline-offset-2 transition-colors hover:underline disabled:opacity-50"
                      disabled={cancellingTo === selected.user_id}
                      onClick={() => void cancelWait(selected)}
                    >
                      {cancellingTo === selected.user_id
                        ? "Cancelling…"
                        : "Never mind"}
                    </button>
                  </div>
                </div>
              ) : sendingTo === selected.user_id ? (
                <Button className="h-12 w-full text-base" loading>
                  Sending…
                </Button>
              ) : requestError?.recipientId === selected.user_id ? (
                <div className="flex flex-col gap-2.5">
                  <p className="rounded-xl border-2 border-red-500 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
                    {requestError.message}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      className="flex-1"
                      onClick={() => void sendHi(selected)}
                    >
                      Retry
                    </Button>
                    <Button
                      variant="ghost"
                      className="flex-1"
                      onClick={() => setRequestError(null)}
                    >
                      Dismiss
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  className="h-12 w-full text-base"
                  onClick={() => void sendHi(selected)}
                >
                  <Hand size={18} />
                  Say Hi
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Region hop picker (Weekly Pass) */}
      <Modal
        open={hopOpen && passActive}
        onClose={() => setHopOpen(false)}
        title="Region hop"
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm leading-relaxed text-ink-soft">
            Browse Nearby anywhere in the world with your Weekly Pass. Pan
            the map to any place and hop there, or pick a city. Your real
            location is never changed or shared by a hop.
          </p>
          {showMap && viewCenter && (
            <Button
              className="h-10 w-full text-xs"
              onClick={() => {
                setHop({
                  id: "spot",
                  label: "Map spot",
                  country: "",
                  lat: viewCenter.lat,
                  lng: viewCenter.lng,
                });
                setSelectedId(null);
                setHopOpen(false);
              }}
            >
              <MapPin size={14} />
              Hop to this spot
            </Button>
          )}
          {activeHop && (
            <Button
              variant="secondary"
              className="h-10 w-full text-xs"
              onClick={() => {
                setHop(null);
                setSelectedId(null);
                setHopOpen(false);
              }}
            >
              <Crosshair size={14} />
              Back to my area
            </Button>
          )}
          <div className="grid grid-cols-2 gap-2">
            {HOP_REGIONS.map((region) => {
              const active = activeHop?.id === region.id;
              return (
                <button
                  key={region.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setHop(region);
                    setSelectedId(null);
                    setHopOpen(false);
                  }}
                  className={
                    "rounded-xl border-2 px-3 py-2 text-left transition-all active:scale-[0.98] " +
                    (active
                      ? "border-ink bg-sky shadow-none"
                      : "border-ink/15 bg-white hover:border-ink/50 hover:bg-butter/30")
                  }
                >
                  <span className="block truncate text-xs font-extrabold text-ink">
                    {region.label}
                  </span>
                  <span className="block truncate text-[10px] font-semibold text-ink-soft">
                    {region.country}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </Modal>
    </main>
  );
}

/** Small inline pulsing dots while waiting for a response. */
function Spinnerless() {
  return (
    <span className="flex gap-1">
      <span className="h-1.5 w-1.5 animate-soft-pulse rounded-full bg-coral [animation-delay:0ms]" />
      <span className="h-1.5 w-1.5 animate-soft-pulse rounded-full bg-coral [animation-delay:200ms]" />
      <span className="h-1.5 w-1.5 animate-soft-pulse rounded-full bg-coral [animation-delay:400ms]" />
    </span>
  );
}
