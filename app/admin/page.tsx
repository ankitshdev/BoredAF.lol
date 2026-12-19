"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { useAppState } from "@/components/providers";
import { Button, Spinner, Toggle } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";

interface ReportRow {
  user_id: string;
  nickname: string | null;
  reports: number;
  reporters: number;
  reasons: string;
  thumbs_down: number;
  latest: string;
  details: string | null;
  banned: boolean;
}

interface Overview {
  online: number;
  active_chats: number;
  active_passes: number;
  payments_7d: number;
  banned: number;
  busy_mode: boolean;
  reports: ReportRow[];
}

/** Admin dashboard. Every admin RPC checks is_admin() on the server. */
export default function AdminPage() {
  const router = useRouter();
  const { status } = useAppState();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await getSupabase().rpc("admin_overview");
    if (error) setError(friendlyError(error));
    else {
      setData(data as Overview);
      setError(null);
    }
  }, []);

  useEffect(() => {
    if (status !== "ready") return;
    const handle = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(handle);
  }, [status, load]);

  const act = async (fn: string, args: Record<string, unknown>) => {
    setBusy(true);
    const { error } = await getSupabase().rpc(fn, args);
    if (error) setError(friendlyError(error));
    await load();
    setBusy(false);
  };

  if (status !== "ready" || (!data && !error)) {
    return <main className="flex-1"><Spinner /></main>;
  }

  if (!data) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-6">
        <p className="text-sm text-ink-soft">{error}</p>
        <Button variant="secondary" onClick={() => router.push("/home")}>
          Back to home
        </Button>
      </main>
    );
  }

  const stats: [string, number][] = [
    ["Online now", data.online],
    ["Active chats", data.active_chats],
    ["Active passes", data.active_passes],
    ["Payments (7 days)", data.payments_7d],
    ["Banned", data.banned],
  ];

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-6">
      <div className="flex items-center gap-2">
        <Button variant="ghost" className="h-9 px-2" onClick={() => router.push("/home")} aria-label="Back">
          <ArrowLeft size={18} />
        </Button>
        <h1 className="font-display text-xl font-extrabold text-ink">Admin</h1>
        <Button variant="secondary" className="ml-auto h-9 text-xs" disabled={busy} onClick={() => void load()}>
          <RefreshCw size={14} />
          Refresh
        </Button>
      </div>

      {error && <p className="rounded-xl border-2 border-red-400 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-2xl border-2 border-ink bg-paper px-3 py-2.5 shadow-sticker">
            <p className="font-display text-2xl font-extrabold text-ink">{value}</p>
            <p className="text-[11px] font-semibold text-ink-soft">{label}</p>
          </div>
        ))}
      </section>

      <section className="flex items-center gap-3 rounded-2xl border-2 border-ink bg-paper px-4 py-3 shadow-sticker">
        <div className="flex-1">
          <p className="text-sm font-bold text-ink">Busy mode</p>
          <p className="text-xs text-ink-soft">
            Only pass holders get live connections; everyone else falls back to polling.
          </p>
        </div>
        <Toggle
          label="Busy mode"
          checked={data.busy_mode}
          disabled={busy}
          onChange={(on) => void act("admin_set_busy_mode", { p_on: on })}
        />
      </section>

      <section className="flex flex-col gap-2.5">
        <h2 className="font-display text-base font-extrabold text-ink">Reports, last 7 days</h2>
        {data.reports.length === 0 && <p className="text-sm text-ink-soft">No reports.</p>}
        {data.reports.map((r) => (
          <div key={r.user_id} className="flex flex-col gap-1.5 rounded-2xl border-2 border-ink/20 bg-paper px-4 py-3">
            <div className="flex items-center gap-2">
              <p className="truncate text-sm font-bold text-ink">{r.nickname ?? "Unknown"}</p>
              {r.banned && <span className="rounded-md bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">BANNED</span>}
              <Button
                variant={r.banned ? "secondary" : "danger"}
                className="ml-auto h-8 px-3 text-xs"
                disabled={busy}
                onClick={() => {
                  const verb = r.banned ? "Unban" : "Ban";
                  if (window.confirm(`${verb} ${r.nickname ?? "this user"}?`)) {
                    void act("admin_set_ban", { p_user_id: r.user_id, p_banned: !r.banned });
                  }
                }}
              >
                {r.banned ? "Unban" : "Ban"}
              </Button>
            </div>
            <p className="text-xs text-ink-soft">
              {r.reports} report{r.reports === 1 ? "" : "s"} from {r.reporters} {r.reporters === 1 ? "person" : "people"}
              {" · "}{r.thumbs_down} thumbs down · last {new Date(r.latest).toLocaleString()}
            </p>
            <p className="text-xs font-semibold text-ink">{r.reasons}</p>
            {r.details && <p className="text-xs italic text-ink-soft">{r.details}</p>}
          </div>
        ))}
      </section>
    </main>
  );
}
