/**
 * Shared client-side timing constants.
 *
 * Keep these in sync with the SQL migrations where noted. Centralising
 * them avoids the drift that happens when every screen hard-codes its
 * own magic number.
 */

/** A conversation closes after 30 min without a message (migration 35). */
export const IDLE_TIMEOUT_MS = 1_800_000;

/** Free users can skip a chat once it is this old; pass holders skip instantly. */
export const MIN_CHAT_MS = 10_000;

/** "Say Hi" requests expire 1 minute after being sent (migration 18). */
export const CHAT_REQUEST_TTL_MS = 60_000;

/** Weekly Pass Say Hi requests last 5 minutes (migration 18). */
export const PASS_CHAT_REQUEST_TTL_MS = 300_000;

/** Session heartbeat interval; keeps the user discoverable. */
export const HEARTBEAT_INTERVAL_MS = 20_000;

/** How often the nearby list is re-polled (realtime covers the fast path). */
export const NEARBY_POLL_INTERVAL_MS = 30_000;

/** Realtime nearby updates are debounced before refetching. */
export const NEARBY_REFRESH_DEBOUNCE_MS = 800;

/** How often the home "online now" roster refreshes. */
export const ROSTER_POLL_INTERVAL_MS = 30_000;

/** How often pass status refreshes (admin grants, expiry checks). */
export const PASS_POLL_INTERVAL_MS = 60_000;

/** In random chat, offer nearby/invite after this long; the search keeps going. */
export const RANDOM_NOBODY_TIMEOUT_MS = 60_000;

/** On Nearby, join the random queue once nobody nearby has been free this long. */
export const NEARBY_AUTO_RANDOM_MS = 10_000;

/** Fallback matchmaking poll while waiting in the random queue. */
export const RANDOM_POLL_INTERVAL_MS = 2_500;

/** Typing broadcast throttle per sender. */
export const TYPING_THROTTLE_MS = 1_500;

/** Clear the partner's "is typing" indicator after this long. */
export const TYPING_TIMEOUT_MS = 3_000;
