import { Crown } from "lucide-react";

/** Small Weekly Pass indicator used beside nicknames and on pins. */
export function PassBadge({
  className = "",
  label = "Pass",
}: {
  className?: string;
  label?: string;
}) {
  return (
    <span
      title="Weekly Pass"
      className={
        "inline-flex shrink-0 items-center gap-1 rounded-full border-2 border-ink bg-butter px-1.5 py-0.5 text-[9px] font-extrabold uppercase leading-none tracking-wide text-ink shadow-[2px_2px_0_0_#201a2b] " +
        className
      }
    >
      <Crown size={10} strokeWidth={2.6} aria-hidden="true" />
      {label}
    </span>
  );
}
