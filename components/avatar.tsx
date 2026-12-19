import type { AvatarFrame } from "@/lib/types";
import { avatarSvg } from "@/lib/avatar";

const SIZES = {
  sm: "h-9 w-9",
  md: "h-12 w-12",
  lg: "h-16 w-16",
} as const;

export function Avatar({
  nickname,
  seed,
  size = "sm",
  frame = "none",
  className = "",
}: {
  nickname: string;
  /** Stable per-person key (user id). Falls back to the nickname. */
  seed?: string;
  size?: keyof typeof SIZES;
  frame?: AvatarFrame;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={
        "flex shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-ink " +
        SIZES[size] +
        " " +
        className
      }
      // The SVG is generated locally from a fixed palette and numbers only;
      // no user-supplied text is ever interpolated into it.
      dangerouslySetInnerHTML={{ __html: avatarSvg(seed ?? nickname, frame) }}
    />
  );
}
