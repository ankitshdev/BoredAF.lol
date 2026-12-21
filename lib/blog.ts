import type { ReactNode } from "react";
import { post as bored } from "@/content/blog/what-to-do-when-bored";
import { post as omegle } from "@/content/blog/omegle-alternatives";
import { post as nearby } from "@/content/blog/chat-nearby-privately";
import { post as india } from "@/content/blog/random-chat-india";

export interface BlogPost {
  slug: string;
  title: string;
  /** Meta description, ~150 characters. */
  description: string;
  /** ISO date, YYYY-MM-DD. */
  date: string;
  /** ISO date of the last real content change, if any. */
  updated?: string;
  takeaways: readonly string[];
  body: () => ReactNode;
}

/** Byline on every post. */
export const AUTHOR = {
  name: "Ankit",
  bio: "Ankit builds and runs BoredAF.lol, including the safety features these guides describe.",
} as const;

/** Newest first. */
export const POSTS: readonly BlogPost[] = [bored, omegle, nearby, india];

export function getPost(slug: string) {
  return POSTS.find((p) => p.slug === slug);
}

export function formatDate(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
