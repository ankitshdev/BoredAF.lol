/**
 * Deterministic, illustrated person avatars.
 *
 * The same seed always produces the same friendly face, so a person keeps
 * their look across the map, nearby list, chat header and request modal.
 * Everything is generated locally as an inline SVG: no network requests,
 * no API keys, and no initials.
 */
import type { AvatarFrame } from "@/lib/types";

const BACKGROUNDS = [
  "#ffd166",
  "#c9b8ff",
  "#9bd7ff",
  "#ffb4a2",
  "#a7f3d0",
  "#f9a8d4",
  "#fde68a",
  "#bfdbfe",
  "#ddd6fe",
  "#bbf7d0",
] as const;

const SKIN_TONES = [
  { base: "#ffd9b8", shade: "#f0b88f" },
  { base: "#f6c19a", shade: "#e3a377" },
  { base: "#e8ac7c", shade: "#cf8f5f" },
  { base: "#cd8a5c", shade: "#b06f45" },
  { base: "#a86a43", shade: "#8b5230" },
  { base: "#7d4b2e", shade: "#643a22" },
  { base: "#ffd0b0", shade: "#f2b291" },
  { base: "#c98e63", shade: "#ae744c" },
] as const;

const HAIR_COLORS = [
  "#201a2b",
  "#4a2f22",
  "#7b4a2b",
  "#b5651d",
  "#f0b429",
  "#e56b9f",
  "#6c63ff",
  "#e8e1d9",
  "#3b82c4",
] as const;

const SHIRT_COLORS = [
  "#ff6a3d",
  "#ffd166",
  "#10b981",
  "#7c5cff",
  "#3b82f6",
  "#f472b6",
  "#14b8a6",
  "#f59e0b",
  "#6366f1",
  "#ef4444",
] as const;

const INK = "#201a2b";
const GOLD = "#ffd166";

/** FNV-1a with an avalanche step, so nearby seeds look unrelated. */
function hash32(value: string, salt: number): number {
  let hash = (2166136261 ^ salt) >>> 0;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 2246822507);
  hash ^= hash >>> 13;
  return hash >>> 0;
}

function pick<T>(values: readonly T[], hash: number): T {
  return values[hash % values.length];
}

function cap(hair: string): string {
  return `<path d="M17.5 31.5C17 21 23 15 32 15s15 6 14.5 16.5C44.5 26.5 39.5 23 32 23s-12.5 3.5-14.5 8.5Z" fill="${hair}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>`;
}

function hairBack(style: number, hair: string): string {
  if (style === 2) {
    // Bob: rounded hair falling to the jaw.
    return `<path d="M16.5 43C14.4 29 19.5 14.5 32 14.5S49.6 29 47.5 43L44 43C45 37 44.8 32 44 28 40 25 36.5 24 32 24S24 25 20 28C19.2 32 19 37 20 43Z" fill="${hair}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>`;
  }
  if (style === 3) {
    // Long hair tucked behind the shoulders.
    return `<path d="M15.5 54C13.2 38 15 21.5 22 16.5 26.5 13.4 37.5 13.4 42 16.5 49 21.5 50.8 38 48.5 54L41.5 54C43 42 43.2 31 41.5 25.5 38 23 26 23 22.5 25.5 20.8 31 21 42 22.5 54Z" fill="${hair}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>`;
  }
  return "";
}

function hairBehindHead(style: number, hair: string): string {
  if (style === 4) {
    // Two buns.
    return `<circle cx="20.5" cy="16" r="6" fill="${hair}" stroke="${INK}" stroke-width="2.2"/><circle cx="43.5" cy="16" r="6" fill="${hair}" stroke="${INK}" stroke-width="2.2"/>`;
  }
  if (style === 5) {
    // Curly crown.
    return [
      `<circle cx="20" cy="24" r="6" fill="${hair}" stroke="${INK}" stroke-width="2"/>`,
      `<circle cx="25" cy="17" r="6" fill="${hair}" stroke="${INK}" stroke-width="2"/>`,
      `<circle cx="33" cy="15.5" r="6" fill="${hair}" stroke="${INK}" stroke-width="2"/>`,
      `<circle cx="41" cy="19" r="6" fill="${hair}" stroke="${INK}" stroke-width="2"/>`,
      `<circle cx="45" cy="26" r="5.5" fill="${hair}" stroke="${INK}" stroke-width="2"/>`,
    ].join("");
  }
  return "";
}

function hairFront(style: number, hair: string): string {
  switch (style) {
    case 0:
      return cap(hair);
    case 1:
      // Side part with a swoop.
      return `<path d="M17.8 31C17.2 20.8 23 15 32 15c9.8 0 15 6.5 14.3 16.5-2.2-6-7.8-7.6-12.6-8.8-4 3.3-10.5 4.4-15.9 8.3Z" fill="${hair}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>`;
    case 2:
      // Bob fringe.
      return `<path d="M18 30.5C18 20.5 24 15 32 15s14 5.5 14 15.5c-2.5-4-6-6-10-6.5-2.5 3.5-8 4.5-12 3-2 1.5-3.4 2.5-6 4Z" fill="${hair}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>`;
    case 3:
      // Long, side-swept fringe.
      return `<path d="M17.8 31.5C17 20.5 23.5 14.5 32 14.5c9 0 15 6 14.2 17-2.8-5.5-8-8-14-8.3-4.2 2.7-9.5 4.3-14.4 8.3Z" fill="${hair}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>`;
    case 4:
      // Smooth hair under the buns.
      return `<path d="M18.5 29.5C19 20.5 24.5 16 32 16s13 4.5 13.5 13.5c-3-4.5-7.5-6-13.5-6s-10.5 1.5-13.5 6Z" fill="${hair}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>`;
    case 5:
      // Scalloped curly fringe.
      return `<path d="M19 28c0-8 5-12.5 13-12.5S45 20 45 28c-2-3-5-4.5-9-4.5-1.5 3-4.5 4-7 2.5-2 2-5.5 2-7.5 1-1.5.5-2 1-2.5 1Z" fill="${hair}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>`;
    case 6:
      // Spiky.
      return `<path d="M17.5 30.5 18 19l4.5 3.5L24.5 14l3.5 5.5L32 12l3.5 7.5L39.5 14l2.5 8 4.5-3.5.5 12c-3-4.5-7.5-7-14.5-7s-11.5 2.5-15 7Z" fill="${hair}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>`;
    default:
      // Short buzz.
      return `<path d="M19 28c.5-7.5 6-10.5 13-10.5s12.5 3 13 10.5c-3-4-7.5-5.5-13-5.5s-10 1.5-13 5.5Z" fill="${hair}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>`;
  }
}

function beard(hair: string): string {
  return `<path d="M20.5 35.5c.6 9 5.4 13 11.5 13s10.9-4 11.5-13c-2.8 5-7 6.8-11.5 6.8S23.3 40.5 20.5 35.5Z" fill="${hair}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>`;
}

function glasses(): string {
  return [
    `<circle cx="26.3" cy="33" r="5.2" fill="#ffffff" fill-opacity=".32" stroke="${INK}" stroke-width="1.9"/>`,
    `<circle cx="37.7" cy="33" r="5.2" fill="#ffffff" fill-opacity=".32" stroke="${INK}" stroke-width="1.9"/>`,
    `<path d="M31.5 33h.9M21.1 33l-2.6-.5M42.9 33l2.6-.5" fill="none" stroke="${INK}" stroke-width="1.9" stroke-linecap="round"/>`,
  ].join("");
}

function sunglasses(): string {
  return [
    `<rect x="20.6" y="29.6" width="10.6" height="7.2" rx="3" fill="${INK}"/>`,
    `<rect x="32.8" y="29.6" width="10.6" height="7.2" rx="3" fill="${INK}"/>`,
    `<path d="M31.2 32.5h1.6M20.6 32.5l-2.2-.5M43.4 32.5l2.2-.5" fill="none" stroke="${INK}" stroke-width="1.9" stroke-linecap="round"/>`,
    `<path d="M23.2 31.6h2.4M35.4 31.6h2.4" fill="none" stroke="#ffffff" stroke-opacity=".5" stroke-width="1.2" stroke-linecap="round"/>`,
  ].join("");
}

function freckles(): string {
  return [
    `<circle cx="23" cy="37" r=".9" fill="${INK}" fill-opacity=".38"/>`,
    `<circle cx="26" cy="38.4" r=".8" fill="${INK}" fill-opacity=".38"/>`,
    `<circle cx="29" cy="36.8" r=".7" fill="${INK}" fill-opacity=".38"/>`,
    `<circle cx="35" cy="36.8" r=".7" fill="${INK}" fill-opacity=".38"/>`,
    `<circle cx="38" cy="38.4" r=".8" fill="${INK}" fill-opacity=".38"/>`,
    `<circle cx="41" cy="37" r=".9" fill="${INK}" fill-opacity=".38"/>`,
  ].join("");
}

function earrings(): string {
  return [
    `<circle cx="17.5" cy="39.5" r="2.8" fill="none" stroke="${INK}" stroke-width="3"/>`,
    `<circle cx="17.5" cy="39.5" r="2.8" fill="none" stroke="${GOLD}" stroke-width="1.8"/>`,
    `<circle cx="46.5" cy="39.5" r="2.8" fill="none" stroke="${INK}" stroke-width="3"/>`,
    `<circle cx="46.5" cy="39.5" r="2.8" fill="none" stroke="${GOLD}" stroke-width="1.8"/>`,
  ].join("");
}

function headband(): string {
  return `<path d="M18.2 25.2c7.4 4.2 20.2 4.2 27.6 0" fill="none" stroke="${INK}" stroke-width="4.4" stroke-linecap="round"/><path d="M18.2 25.2c7.4 4.2 20.2 4.2 27.6 0" fill="none" stroke="#ff6a3d" stroke-width="2.6" stroke-linecap="round"/>`;
}

function avatarFrame(frame: AvatarFrame | string): string {
  if (frame === "sunburst") {
    return [
      `<circle cx="32" cy="32" r="29" fill="none" stroke="${GOLD}" stroke-width="3.4" stroke-dasharray="4 3.5"/>`,
      `<circle cx="32" cy="32" r="26.4" fill="none" stroke="#ff6a3d" stroke-width="1.5" stroke-opacity=".7"/>`,
    ].join("");
  }
  if (frame === "hearts") {
    const heart = (cx: number, cy: number, scale: number) =>
      `<g transform="translate(${cx} ${cy}) scale(${scale})"><path d="M0 3C-5-1-3-5 0-2.2 3-5 5-1 0 3Z" fill="#ff6a8a" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/></g>`;
    return [
      `<circle cx="32" cy="32" r="29" fill="none" stroke="#ff7a9c" stroke-width="2.6"/>`,
      heart(32, 8, 1.25),
      heart(8.5, 29, 0.85),
      heart(55.5, 29, 0.85),
    ].join("");
  }
  if (frame === "crown") {
    return [
      `<circle cx="32" cy="32" r="29" fill="none" stroke="${GOLD}" stroke-width="2.4"/>`,
      `<path d="M21 17.5 19.5 7.5 26 12.2 32 4.5 38 12.2 44.5 7.5 43 17.5Z" fill="${GOLD}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>`,
      `<circle cx="19.5" cy="6.8" r="2" fill="#ff6a3d" stroke="${INK}" stroke-width="1.5"/>`,
      `<circle cx="32" cy="3.8" r="2" fill="#ff6a3d" stroke="${INK}" stroke-width="1.5"/>`,
      `<circle cx="44.5" cy="6.8" r="2" fill="#ff6a3d" stroke="${INK}" stroke-width="1.5"/>`,
    ].join("");
  }
  return "";
}

export function avatarSvg(
  seed: string,
  frame: AvatarFrame | string = "none"
): string {
  const key = seed.trim() || "stranger";
  const background = pick(BACKGROUNDS, hash32(key, 1));
  const skin = pick(SKIN_TONES, hash32(key, 2));
  const hair = pick(HAIR_COLORS, hash32(key, 3));
  const style = hash32(key, 4) % 8;
  const shirt = pick(SHIRT_COLORS, hash32(key, 5));
  const accessory = hash32(key, 6) % 8;
  const mouth = hash32(key, 7) % 3;

  const beardPiece = accessory === 5 ? beard(hair) : "";
  const mouthPiece =
    mouth === 0
      ? `<path d="M27.5 39.5Q32 44.5 36.5 39.5Z" fill="#7a2e2e" stroke="${INK}" stroke-width="1.7" stroke-linejoin="round"/>`
      : mouth === 1
        ? `<path d="M27 39.5q5 4.5 10 0" fill="none" stroke="${INK}" stroke-width="2.1" stroke-linecap="round"/>`
        : `<path d="M28.5 40q3.5 2.8 7 0" fill="none" stroke="${INK}" stroke-width="2.1" stroke-linecap="round"/>`;

  const accessoryAfterFace =
    accessory === 1
      ? glasses()
      : accessory === 2
        ? sunglasses()
        : accessory === 3
          ? freckles()
          : accessory === 4
            ? earrings()
            : accessory === 6
              ? headband()
              : "";

  return `<svg class="avatar-svg" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
    <rect width="64" height="64" fill="${background}"/>
    <circle cx="32" cy="34" r="23" fill="#ffffff" opacity=".2"/>
    <circle cx="12" cy="13" r="2.4" fill="#ffffff" opacity=".45"/>
    <circle cx="52" cy="51" r="2" fill="#ffffff" opacity=".4"/>
    ${hairBack(style, hair)}
    <rect x="27.5" y="39" width="9" height="11" rx="4" fill="${skin.shade}"/>
    <path d="M5 64c.6-10.5 9-16.8 20-18.5h14c11 1.7 19.4 8 20 18.5Z" fill="${shirt}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M26.5 45.8 32 51l5.5-5.2" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    ${hairBehindHead(style, hair)}
    <circle cx="17.5" cy="34" r="4.2" fill="${skin.base}" stroke="${INK}" stroke-width="2"/>
    <circle cx="46.5" cy="34" r="4.2" fill="${skin.base}" stroke="${INK}" stroke-width="2"/>
    <ellipse cx="32" cy="31.5" rx="14" ry="15" fill="${skin.base}" stroke="${INK}" stroke-width="2.4"/>
    ${hairFront(style, hair)}
    <circle cx="22.4" cy="37.6" r="2.6" fill="#ff8f8f" opacity=".45"/>
    <circle cx="41.6" cy="37.6" r="2.6" fill="#ff8f8f" opacity=".45"/>
    <circle cx="26.3" cy="33" r="1.9" fill="${INK}"/>
    <circle cx="37.7" cy="33" r="1.9" fill="${INK}"/>
    <circle cx="25.7" cy="32.4" r=".55" fill="#ffffff"/>
    <circle cx="37.1" cy="32.4" r=".55" fill="#ffffff"/>
    ${accessoryAfterFace}
    ${beardPiece}
    ${mouthPiece}
    ${avatarFrame(frame)}
  </svg>`;
}
