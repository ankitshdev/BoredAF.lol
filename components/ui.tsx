"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

/**
 * Playful design-system primitives: warm paper cards, chunky ink
 * outlines, offset "sticker" shadows and a coral primary accent.
 */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const buttonBase =
  "inline-flex h-11 items-center justify-center gap-2 rounded-xl border-2 px-4 text-sm font-semibold transition-all duration-150 active:translate-x-[3px] active:translate-y-[3px] active:shadow-none disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none disabled:hover:translate-x-0 disabled:hover:translate-y-0";

const buttonStyles: Record<ButtonVariant, string> = {
  primary:
    "border-ink bg-coral text-ink shadow-sticker hover:-translate-y-0.5 hover:bg-coral-dark hover:text-cream hover:shadow-pop",
  secondary:
    "border-ink bg-paper text-ink shadow-sticker hover:-translate-y-0.5 hover:bg-butter/60 hover:shadow-pop",
  ghost: "border-transparent text-ink-soft hover:bg-ink/5 hover:text-ink",
  danger:
    "border-red-500 bg-paper text-red-600 shadow-[4px_4px_0_0_#ef4444] hover:-translate-y-0.5 hover:bg-red-50",
};

export function Button({
  variant = "primary",
  loading = false,
  className = "",
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  loading?: boolean;
}) {
  return (
    <button
      className={buttonBase + " " + buttonStyles[variant] + " " + className}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Loader2 size={16} className="animate-spin" />}
      {children}
    </button>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-ink-soft">
      <span className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-ink bg-butter shadow-sticker">
        <Loader2 size={19} className="animate-spin text-ink" />
      </span>
      {label && (
        <p className="font-display text-sm font-semibold text-ink-soft">
          {label}
        </p>
      )}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={
        "relative h-6 w-11 shrink-0 rounded-full border-2 border-ink transition-colors disabled:opacity-50 " +
        (checked ? "bg-mint" : "bg-white")
      }
    >
      <span
        className={
          // left-0 is required: without it the absolutely-positioned knob
          // takes a static position that the button's centered text-align
          // shoves to the middle of the track (and past its right edge).
          "absolute left-0 top-0.5 h-4 w-4 rounded-full border-2 border-ink bg-paper transition-transform " +
          (checked ? "translate-x-[22px]" : "translate-x-0.5")
        }
      />
    </button>
  );
}

export function StatusDot({ online, busy }: { online: boolean; busy?: boolean }) {
  return (
    <span
      className={
        "inline-block h-2 w-2 shrink-0 rounded-full border border-ink " +
        (online ? "bg-mint" : busy ? "bg-amber-400" : "bg-neutral-300")
      }
    />
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span
      aria-label="BoredAF.lol"
      className={
        "inline-flex items-center gap-2 font-display text-xl font-extrabold tracking-tight text-ink " +
        className
      }
    >
      <Image
        src="/brand/boredaf-icon.svg"
        alt=""
        width={32}
        height={32}
        priority
        className="h-8 w-8 shrink-0"
      />
      <span aria-hidden="true" className="inline-flex items-center">
        BoredAF
        <span className="relative mx-[1.5px] flex h-2.5 w-2.5 translate-y-[0.16em]">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-mint opacity-60 motion-reduce:hidden" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full border border-ink bg-mint" />
        </span>
        <span className="wordmark-lol">lol</span>
      </span>
    </span>
  );
}

export function ErrorState({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-ink bg-paper px-6 py-8 text-center shadow-sticker">
      <span
        aria-hidden="true"
        className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-ink bg-butter text-lg shadow-lift"
      >
        !
      </span>
      <p className="font-display text-lg font-bold text-ink">{title}</p>
      <p className="max-w-sm text-sm leading-relaxed text-ink-soft">{message}</p>
      {action}
    </div>
  );
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Trap focus inside the dialog, close on Escape, and restore focus to
  // the trigger element when the modal closes.
  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const focusables = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter((el) => el.offsetParent !== null);
    const initial = focusables()[0] ?? dialog;
    initial.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  // Portal to body: a transformed/backdrop-filtered ancestor would otherwise clip the fixed overlay.
  return createPortal(
    <div
      className="fixed inset-0 z-[2000] flex items-end justify-center bg-ink/40 backdrop-blur-[2px] sm:items-center"
      onClick={() => onCloseRef.current()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border-2 border-b-0 border-ink bg-paper p-5 outline-none sm:rounded-3xl sm:border-b-2 sm:shadow-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-ink/15 sm:hidden" />
        <div className="mb-4 flex items-center justify-between">
          <h2
            id={titleId}
            className="font-display text-lg font-bold text-ink"
          >
            {title}
          </h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-soft transition-colors hover:bg-ink/5 hover:text-ink"
            aria-label="Close"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

export function Toasts({
  toasts,
}: {
  toasts: { id: number; message: string; type: "info" | "error" | "success" }[];
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-32 z-[2100] flex flex-col items-center gap-2 px-4">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={
            "pointer-events-auto max-w-md rounded-xl border-2 px-4 py-2.5 text-sm font-semibold " +
            (t.type === "error"
              ? "border-red-500 bg-red-50 text-red-700 shadow-[4px_4px_0_0_#ef4444]"
              : t.type === "success"
                ? "border-ink bg-[#c8f7dd] text-ink shadow-sticker"
                : "border-ink bg-butter text-ink shadow-sticker")
          }
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}
