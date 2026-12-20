/** Row shapes for the tables we read directly (writes go through RPCs). */

export type Gender = "girl" | "boy";

export interface SessionRow {
  user_id: string;
  nickname: string;
  /** True for a pass holder's chosen name; reset to random when the pass ends. */
  nickname_is_custom: boolean;
  age_confirmed: boolean;
  is_active: boolean;
  created_at: string;
  last_seen_at: string;
  country: string | null;
  city: string | null;
  /** Self-declared on the landing page; null = not disclosed. */
  gender: Gender | null;
}

export interface PresenceRow {
  user_id: string;
  status: "online" | "available" | "unavailable";
  nearby_enabled: boolean;
  random_chat_enabled: boolean;
  updated_at: string;
}

export interface MatchRow {
  id: string;
  user_one: string;
  user_two: string;
  match_type: "nearby" | "random";
  status: "active" | "ended";
  created_at: string;
  ended_at: string | null;
  /** "Keep chatting" requests; both true means no idle timeout. */
  keep_one: boolean;
  keep_two: boolean;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  /** Set when the recipient has seen it. */
  read_at: string | null;
  /** Hearted by the recipient. */
  liked: boolean;
}

export interface ChatRequestRow {
  id: string;
  sender_id: string;
  recipient_id: string;
  status: "pending" | "accepted" | "declined" | "expired" | "cancelled";
  match_id: string | null;
  created_at: string;
  expires_at: string;
}

export type AvatarFrame = "none" | "sunburst" | "hearts" | "crown";
export type PinColor = "classic" | "mint" | "lilac" | "sky" | "butter";
export type StickerPack = "classic" | "party" | "chill";

export interface Cosmetics {
  avatar_frame: AvatarFrame;
  pin_color: PinColor;
  sticker_pack: StickerPack;
}

export const FREE_COSMETICS: Cosmetics = {
  avatar_frame: "none",
  pin_color: "classic",
  sticker_pack: "classic",
};

/** Returned by get_my_pass(); cosmetics are already masked by the server. */
export interface PassInfo {
  active: boolean;
  plan: "weekly" | null;
  expires_at: string | null;
  cosmetics: Cosmetics;
  /** True when the server is ready to accept pass purchases. */
  checkout_available: boolean;
  dev_activation_available: boolean;
  server_time?: string;
}

/** Returned by the nearby_users() RPC — positions are OBFUSCATED (~100-200 m). */
export interface NearbyUser {
  user_id: string;
  nickname: string;
  lat: number;
  lng: number;
  distance_m: number;
  /** False while they are in an active conversation (Say Hi still queues). */
  available: boolean;
  country: string | null;
  city: string | null;
  has_pass: boolean;
  avatar_frame: AvatarFrame;
  pin_color: PinColor;
}

/** One item in the recipient's incoming Say Hi notification queue. */
export interface PendingChatRequest {
  id: string;
  sender_id: string;
  nickname: string;
  created_at: string;
  expires_at: string;
  country: string | null;
  city: string | null;
  /** Obfuscated position (~100-200 m) when the sender shares location. */
  lat: number | null;
  lng: number | null;
  has_pass: boolean;
  avatar_frame: AvatarFrame;
  pin_color: PinColor;
}

/** One row of the home "Online now" roster (online_users RPC). */
export interface OnlineUser {
  user_id: string;
  nickname: string;
  in_chat: boolean;
  country: string | null;
  city: string | null;
  /** Obfuscated position (~100-200 m) when they have location on. */
  lat: number | null;
  lng: number | null;
  has_pass: boolean;
  avatar_frame: AvatarFrame;
  pin_color: PinColor;
}

/** The current user's active conversation, for quick "return to chat" shortcuts. */
export interface ActiveMatch {
  id: string;
  partnerId: string;
  partnerNickname: string;
  createdAt: string;
  /** Match creation or newest message time — drives the idle countdown. */
  lastActivityAt: string;
  /** 180 with a Weekly Pass on either side, otherwise 60. */
  idleTimeoutSeconds: number;
}

/** Returned by join_random_queue(). */
export interface JoinQueueResult {
  matched: boolean;
  match_id?: string;
  queued_at?: string;
}

export const FREE_RADII = [3000, 10000, 20000, 50000] as const;
export const PASS_RADIUS = 100000;
export const PASS_RADII = [...FREE_RADII, PASS_RADIUS] as const;
/** Every radius a pass holder can pick; free users use FREE_RADII. */
export const RADII = PASS_RADII;
export type Radius = (typeof PASS_RADII)[number];
