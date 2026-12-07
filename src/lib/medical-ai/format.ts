/**
 * Presentation helpers for the Medical AI workspace.
 *
 * These are pure formatting functions. They replaced the ones that used to live
 * in `mock-data.ts`, which has been deleted: the workspace no longer renders
 * fixtures, so no module in this feature may import sample medical content.
 */
import type { Conversation } from "./types";

export function formatDocDate(value: string | null): string {
  if (!value) return "Date not recorded";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "Date not recorded";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatMessageTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function conversationGroups(conversations: Conversation[]): {
  today: Conversation[];
  week: Conversation[];
  earlier: Conversation[];
} {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfWeek = startOfToday - 6 * 24 * 60 * 60 * 1000;

  const groups = {
    today: [] as Conversation[],
    week: [] as Conversation[],
    earlier: [] as Conversation[],
  };
  for (const conversation of conversations) {
    const time = new Date(conversation.updatedAt).getTime();
    if (Number.isNaN(time)) {
      groups.earlier.push(conversation);
    } else if (time >= startOfToday) {
      groups.today.push(conversation);
    } else if (time >= startOfWeek) {
      groups.week.push(conversation);
    } else {
      groups.earlier.push(conversation);
    }
  }
  for (const key of Object.keys(groups) as (keyof typeof groups)[]) {
    groups[key].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  return groups;
}
