/** Conversation starters for the chat's "Ask a question" chip. */
export const ICEBREAKERS = [
  "Would you rather be able to fly or be invisible?",
  "What's the best thing you ate this week?",
  "Pineapple on pizza: yes or crime?",
  "What's a song you've had on repeat lately?",
  "If you could teleport anywhere right now, where would you go?",
  "Would you rather live without music or without movies?",
  "What's the most useless talent you have?",
  "Morning person or night owl?",
  "What's a show you'd recommend to a stranger?",
  "Would you rather explore space or the deep ocean?",
  "What's the last thing that made you laugh out loud?",
  "Tea or coffee? Defend your answer.",
  "What would you do with a free day and no phone?",
  "Would you rather have a rewind button or a pause button for life?",
  "What's your go-to comfort food?",
  "If you were a pizza topping, what would you be?",
  "What's one thing on your bucket list?",
  "Would you rather always be 10 minutes late or 20 minutes early?",
  "What's the weirdest thing you believed as a kid?",
  "Cats, dogs, or neither?",
  "What's a small thing that makes your day better?",
  "Would you rather speak every language or play every instrument?",
  "What's the best trip you've ever taken?",
  "If your life had a theme song, what would it be?",
  "What's a hobby you'd pick up if you had the time?",
] as const;

export function randomIcebreaker(previous?: string): string {
  const pool = ICEBREAKERS.filter((q) => q !== previous);
  return pool[Math.floor(Math.random() * pool.length)];
}
