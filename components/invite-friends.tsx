"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  MessageCircle,
  Send,
  Share2,
  UserPlus,
} from "lucide-react";
import type { ReactNode } from "react";
import { useAppState } from "@/components/providers";
import { Modal, Spinner } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";

const SHARE_TEXT =
  "I'm on BoredAF.lol: meet strangers nearby or chat with someone random. No signup. Come say hi!";

/**
 * "Invite friends": opens a share dialog with the user's personal referral
 * link (/?ref=<code>, so invites can be attributed) and one-tap buttons
 * for WhatsApp, Telegram, X, Facebook, the phone's share sheet, or copy.
 */
export function InviteFriends({
  variant = "link",
  className = "",
}: {
  variant?: "card" | "link";
  className?: string;
}) {
  const [open, setOpen] = useState(false);

  const trigger =
    variant === "card" ? (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          "group flex items-center gap-3 rounded-2xl border-2 border-dashed border-ink/30 bg-paper/60 px-4 py-3 text-left transition-colors hover:border-ink hover:bg-paper " +
          className
        }
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-ink bg-mint/30 text-ink">
          <UserPlus size={17} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-extrabold text-ink">
            Invite friends
          </span>
          <span className="block text-pretty text-xs leading-snug text-ink-soft">
            More people around you means more people to meet.
          </span>
        </span>
        <ArrowRight
          size={16}
          className="shrink-0 text-ink transition-transform group-hover:translate-x-1"
        />
      </button>
    ) : (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          "mx-auto flex w-fit items-center justify-center gap-1.5 text-xs font-semibold text-ink underline decoration-coral decoration-2 underline-offset-4 " +
          className
        }
      >
        <UserPlus size={14} />
        Invite friends
      </button>
    );

  return (
    <>
      {trigger}
      {open && <InviteDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function InviteDialog({ onClose }: { onClose: () => void }) {
  const { toast } = useAppState();
  const [link, setLink] = useState<string | null>(null);
  const [joined, setJoined] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  // Load the personal referral link when the dialog opens. Falls back to
  // the plain site link so sharing still works if the call fails.
  useEffect(() => {
    let cancelled = false;
    const origin = window.location.origin;
    void getSupabase()
      .rpc("get_my_referral_code")
      .then(({ data, error }) => {
        if (cancelled) return;
        const info = data as { code?: string; joined?: number } | null;
        if (error || !info?.code) {
          setLink(origin);
          return;
        }
        setLink(`${origin}/?ref=${info.code}`);
        setJoined(info.joined ?? 0);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const text = encodeURIComponent(SHARE_TEXT);
  const url = encodeURIComponent(link ?? "");
  const canNativeShare = typeof navigator !== "undefined" && !!navigator.share;

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast("Couldn't copy. Select the link and copy it manually.", "error");
    }
  };

  const nativeShare = async () => {
    if (!link) return;
    try {
      await navigator.share({ title: "BoredAF.lol", text: SHARE_TEXT, url: link });
    } catch {
      // Share sheet closed: nothing to do.
    }
  };

  return (
    <Modal open onClose={onClose} title="Invite friends">
      {!link ? (
        <Spinner label="Getting your link…" />
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm leading-relaxed text-ink-soft">
            Share your personal link. The more people nearby, the more people
            to meet.
            {joined !== null && joined > 0 && (
              <span className="mt-1 block font-semibold text-ink">
                {joined} {joined === 1 ? "friend has" : "friends have"} joined
                from your link.
              </span>
            )}
          </p>

          <div className="flex gap-2">
            <input
              readOnly
              value={link}
              onFocus={(e) => e.currentTarget.select()}
              aria-label="Your invite link"
              className="h-11 min-w-0 flex-1 rounded-xl border-2 border-ink bg-white px-3 text-sm font-medium text-ink outline-none"
            />
            <button
              type="button"
              onClick={() => void copy()}
              className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border-2 border-ink bg-butter px-3 text-sm font-bold text-ink shadow-lift transition-all active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {canNativeShare && (
              <ShareButton onClick={() => void nativeShare()} className="col-span-2 bg-coral text-white">
                <Share2 size={16} />
                More apps (Instagram, Messages…)
              </ShareButton>
            )}
            <ShareButton href={`https://wa.me/?text=${text}%20${url}`} className="bg-[#25d366] text-ink">
              <MessageCircle size={16} />
              WhatsApp
            </ShareButton>
            <ShareButton href={`https://t.me/share/url?url=${url}&text=${text}`} className="bg-[#9bd7ff] text-ink">
              <Send size={16} />
              Telegram
            </ShareButton>
            <ShareButton href={`https://twitter.com/intent/tweet?text=${text}&url=${url}`} className="bg-ink text-white">
              <span aria-hidden="true" className="text-base font-black leading-none">𝕏</span>
              X
            </ShareButton>
            <ShareButton href={`https://www.facebook.com/sharer/sharer.php?u=${url}`} className="bg-[#c9d8ff] text-ink">
              <span aria-hidden="true" className="text-base font-black leading-none">f</span>
              Facebook
            </ShareButton>
          </div>
        </div>
      )}
    </Modal>
  );
}

function ShareButton({
  href,
  onClick,
  className = "",
  children,
}: {
  href?: string;
  onClick?: () => void;
  className?: string;
  children: ReactNode;
}) {
  const classes =
    "flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-ink text-sm font-bold shadow-lift transition-all hover:-translate-y-0.5 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none " +
    className;
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={classes}>
      {children}
    </a>
  ) : (
    <button type="button" onClick={onClick} className={classes}>
      {children}
    </button>
  );
}
