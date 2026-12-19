const ADJECTIVES = [
  "Curious",
  "Brave",
  "Quiet",
  "Witty",
  "Calm",
  "Sunny",
  "Cosmic",
  "Mellow",
  "Swift",
  "Cozy",
  "Sneaky",
  "Happy",
  "Lucky",
  "Bold",
  "Shy",
  "Zesty",
] as const;

const ANIMALS = [
  "Otter",
  "Fox",
  "Panda",
  "Falcon",
  "Lynx",
  "Koala",
  "Heron",
  "Badger",
  "Seal",
  "Hedgehog",
  "Owl",
  "Whale",
  "Marmot",
  "Puffin",
  "Finch",
] as const;

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/** e.g. "CuriousOtter" or "BraveFox42" — always matches the DB nickname rule. */
export function randomNickname(): string {
  const base = `${pick(ADJECTIVES)}${pick(ANIMALS)}`;
  return Math.random() < 0.5 ? base : `${base}${10 + Math.floor(Math.random() * 90)}`;
}
