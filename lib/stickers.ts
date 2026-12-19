/** Quick sticker messages, grouped into packs. Sent as emoji-only chat messages. */
import type { StickerPack } from "@/lib/types";

export interface QuickSticker {
  emoji: string;
  label: string;
}

export const STICKER_PACKS: Record<StickerPack, readonly QuickSticker[]> = {
  classic: [
    { emoji: "👋", label: "Wave" },
    { emoji: "😊", label: "Smile" },
    { emoji: "😂", label: "Laugh" },
    { emoji: "🥹", label: "Aww" },
    { emoji: "❤️", label: "Love" },
    { emoji: "🔥", label: "Fire" },
    { emoji: "👍", label: "Thumbs up" },
    { emoji: "🙌", label: "Celebrate" },
    { emoji: "🎉", label: "Party" },
    { emoji: "🤝", label: "Deal" },
    { emoji: "🙏", label: "Thanks" },
    { emoji: "😴", label: "Sleepy" },
  ],
  party: [
    { emoji: "🥳", label: "Party time" },
    { emoji: "🎊", label: "Confetti" },
    { emoji: "🕺", label: "Dance" },
    { emoji: "💃", label: "Dance too" },
    { emoji: "🥂", label: "Cheers" },
    { emoji: "✨", label: "Sparkle" },
    { emoji: "🎂", label: "Cake" },
    { emoji: "🎈", label: "Balloon" },
    { emoji: "🌟", label: "Star" },
    { emoji: "😎", label: "Cool" },
    { emoji: "🎸", label: "Rock on" },
    { emoji: "🍕", label: "Pizza" },
  ],
  chill: [
    { emoji: "😌", label: "Chill" },
    { emoji: "🍵", label: "Tea" },
    { emoji: "🌙", label: "Moon" },
    { emoji: "🌿", label: "Leaf" },
    { emoji: "☕", label: "Coffee" },
    { emoji: "🎧", label: "Music" },
    { emoji: "🛋️", label: "Relax" },
    { emoji: "💤", label: "Sleepy" },
    { emoji: "🌸", label: "Blossom" },
    { emoji: "🍃", label: "Breeze" },
    { emoji: "🤙", label: "Hang loose" },
    { emoji: "🫧", label: "Bubbles" },
  ],
};

export const STICKER_PACK_LABELS: Record<StickerPack, string> = {
  classic: "Classic",
  party: "Party",
  chill: "Chill",
};

const CLASSIC = STICKER_PACKS.classic;
/** Kept for existing imports; the free/default pack. */
export const QUICK_STICKERS = CLASSIC;

export function stickersForPack(
  pack: StickerPack | null | undefined
): readonly QuickSticker[] {
  return (pack && STICKER_PACKS[pack]) || CLASSIC;
}

const STICKER_EMOJI = new Set<string>(
  Object.values(STICKER_PACKS).flatMap((pack) => pack.map((s) => s.emoji))
);

/** True when a message is a sticker from any pack. */
export function isQuickSticker(content: string): boolean {
  return STICKER_EMOJI.has(content.trim());
}
